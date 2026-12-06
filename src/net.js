// Co-op networking. The host's phone is the game server: every guest has one connection to it, and the host passes
// each player's movements on to the others. The connection is direct (WebRTC) when the two networks allow it;
// otherwise the same messages travel, encrypted, through the public message servers that introduced the phones.
import { PROTO, MAX_PLAYERS, makeCode, cleanCode, cleanName, cleanState, candidateKind, linkReport } from './netState.js';
import { TURN, TURN_API } from './netConfig.js';
import { signalling, SERVERS } from './signal.js';

const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }, ...TURN];
let relays = [];      // fetched from TURN_API before the first connection
async function fetchRelays() {
  if (!TURN_API || relays.length) return;
  try {
    const r = await fetch(TURN_API, { signal: AbortSignal.timeout(6000) });
    const list = r.ok ? await r.json() : null;
    if (Array.isArray(list)) relays = list.filter(s => s && s.urls);
  } catch (e) { console.warn('relay list failed', e); }       // direct connections still work without it
}
const ROOM = 'owg-room-';
const JOIN_TIMEOUT = 45000, RESEND = 4000, SILENT = 30000, PENDING = 60000, MAX_MSG = 4000;
const ASK_WAIT = 60000;                           // how long a join request waits for the host's ACCEPT
const DIRECT_WAIT = 8000, RELAY_EVERY = 180;      // how long to try directly; time between movements when relayed
const random = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join('');
const fail = reason => Object.assign(new Error(reason), { reason });

// one player's connection: 'ctl' is reliable (names, joining, leaving), 'pos' may drop old movement messages.
// After useRelay() both go through the message servers instead.
function link(signal, dst, onMessage, onOpen, onDead, onBlocked = () => {}) {
  const pc = new RTCPeerConnection({ iceServers: [...ICE, ...relays] });
  const L = { dst, pc, ctl: null, pos: null, seen: Date.now(), dead: false, answered: false, opened: false, relay: false };
  const lastMove = new Map();
  const mine = new Set(), theirs = new Set();       // kinds of network address each side found, for the error report
  let ice = '';
  L.report = () => linkReport(mine, theirs, ice || pc.iceConnectionState);
  const early = [], sent = [];
  const post1 = m => { sent.push(m); signal.send(m); };
  // everything this side has told the other one, once more (a message may have gone to a phone that was asleep)
  L.resend = () => { if (!L.dead) for (const m of sent) signal.send(m); };
  pc.onicecandidate = e => {
    if (!e.candidate) return;
    mine.add(candidateKind(e.candidate.candidate));
    post1({ type: 'CANDIDATE', dst, payload: { candidate: e.candidate.toJSON() } });
  };
  const broke = () => { if (!L.relay) { if (L.opened) L.close(); else onBlocked(L); } };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') broke(); };
  const wire = ch => {
    L[ch.label === 'pos' ? 'pos' : 'ctl'] = ch;
    ch.onmessage = e => {
      if (L.relay || typeof e.data !== 'string' || e.data.length > MAX_MSG) return;
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      L.receive(m);
    };
    ch.onclose = () => broke();
    if (ch.label === 'ctl') ch.onopen = () => { if (!L.relay) { L.opened = true; onOpen(L); } };
  };
  const remote = async sdp => { await pc.setRemoteDescription(sdp); for (const c of early.splice(0)) pc.addIceCandidate(c).catch(() => {}); };
  L.offer = async () => {
    wire(pc.createDataChannel('ctl'));
    wire(pc.createDataChannel('pos', { ordered: false, maxRetransmits: 0 }));
    await pc.setLocalDescription(await pc.createOffer());
    post1({ type: 'OFFER', dst, payload: { sdp: pc.localDescription.toJSON() } });
  };
  L.answer = async sdp => {
    L.offered = sdp?.sdp;
    pc.ondatachannel = e => wire(e.channel);
    await remote(sdp);
    await pc.setLocalDescription(await pc.createAnswer());
    post1({ type: 'ANSWER', dst, payload: { sdp: pc.localDescription.toJSON() } });
  };
  L.accept = sdp => { if (L.answered) return Promise.resolve(); L.answered = true; return remote(sdp); };
  L.candidate = c => { theirs.add(candidateKind(c?.candidate)); if (pc.remoteDescription) pc.addIceCandidate(c).catch(() => {}); else early.push(c); };
  const post = (ch, m) => { if (ch && ch.readyState === 'open') try { ch.send(JSON.stringify(m)); } catch (e) { /* closing */ } };
  const relayed = m => signal.send({ type: 'DATA', dst, payload: m });
  L.receive = m => { if (!L.dead && m && typeof m === 'object') { L.seen = Date.now(); onMessage(L, m); } };
  L.send = m => { if (L.relay) relayed(m); else post(L.ctl, m); };
  L.move = m => {
    if (!L.relay) { if (L.pos && L.pos.bufferedAmount < 16000) post(L.pos, m); return; }
    const now = Date.now(), who = m.id ?? -1;
    if (now - (lastMove.get(who) || 0) >= RELAY_EVERY) { lastMove.set(who, now); relayed(m); }
  };
  L.useRelay = () => {
    if (L.relay || L.dead) return false;
    ice = pc.iceConnectionState; L.relay = true; L.seen = Date.now();
    pc.close();
    return true;
  };
  L.close = () => {
    if (L.dead) return;
    L.dead = true;
    if (!L.relay) setTimeout(() => pc.close(), 150);       // let a last message (full / bye) get out
    onDead(L);
  };
  return L;
}

// on: { players(), state(id, state), closed(reason), requests(), joining(), server(), stage(name) }. Player 0 is the host.
// Nobody gets into a room until the host accepts them.
export function createNet(on, servers = SERVERS) {
  let signal = null, links = new Map(), timer = null, nextId = 1, epoch = 0;
  const banned = new Set();                       // phones the host turned away or removed
  const N = { role: null, code: '', me: 0, relay: false, players: new Map() };      // players: the others, id -> { id, name }
  const roster = () => [{ id: N.me, name: N.name }, ...N.players.values()];
  const waiting = () => [...links.values()].filter(L => L.asked && L.id === undefined);
  Object.defineProperty(N, 'requests', { get: () => waiting().map(L => ({ key: L.dst, name: L.name })) });
  function reset() {
    epoch++;
    clearInterval(timer);
    const old = [...links.values()]; links = new Map();
    for (const L of old) { L.send({ t: 'bye' }); L.close(); }
    if (signal) signal.close();
    signal = null; N.role = null; N.code = ''; N.me = 0; N.relay = false; N.players.clear(); banned.clear();
    on.requests?.();
  }
  function watch() {
    timer = setInterval(() => {
      for (const L of links.values()) {
        if (N.role === 'host' && L.asked && L.id === undefined) {      // the host has not decided yet
          if (Date.now() - L.asked > ASK_WAIT) turnAway(L, 'ignored'); else L.send({ t: 'ping' });
          continue;
        }
        if (Date.now() - L.seen > (L.id === undefined && N.role === 'host' ? PENDING : SILENT)) L.close(); else L.send({ t: 'ping' });
      }
    }, 3000);
  }

  // ---- host ----
  const broadcast = (m, except) => { for (const L of links.values()) if (L !== except && L.id !== undefined) L.send(m); };
  function turnAway(L, why) {
    banned.add(L.dst);            // whatever it still has on the way is ignored
    L.send({ t: 'no', why });
    L.close();
  }
  function hostGets(L, m) {
    if (m.t === 'hello') {
      if (L.id !== undefined) L.send(L.welcome);           // asked again: the answer got lost
      else if (L.asked) L.send({ t: 'wait' });
      else if (m.v !== PROTO) turnAway(L, 'version');
      else if (N.players.size + waiting().length >= MAX_PLAYERS - 1) turnAway(L, 'full');
      else {
        L.asked = Date.now(); L.name = cleanName(m.name);
        L.send({ t: 'wait' });
        on.requests?.();
      }
    } else if (m.t === 'bye') L.close();
    else if (m.t === 's' && L.id !== undefined) {
      const s = cleanState(m.s); if (!s) return;
      on.state(L.id, s);
      for (const o of links.values()) if (o !== L && o.id !== undefined) o.move({ t: 's', id: L.id, s });
    }
  }
  function hostDrops(L) {
    if (links.get(L.dst) === L) links.delete(L.dst);
    if (L.id !== undefined) { if (N.players.delete(L.id)) { broadcast({ t: 'leave', id: L.id }); on.players(); } }
    else if (L.asked) on.requests?.();
  }
  // the host's decisions: key from N.requests, id from N.players
  N.accept = key => {
    const L = links.get(key);
    if (N.role !== 'host' || !L || !L.asked || L.id !== undefined) return;
    L.id = nextId++; L.seen = Date.now();
    const p = { id: L.id, name: L.name };
    L.welcome = { t: 'welcome', id: L.id, players: roster() };
    L.send(L.welcome);
    N.players.set(p.id, p);
    broadcast({ t: 'join', id: p.id, name: p.name }, L);
    on.requests?.(); on.players();
  };
  N.reject = key => { const L = links.get(key); if (N.role === 'host' && L && L.id === undefined) turnAway(L, 'rejected'); };
  N.kick = id => { if (N.role !== 'host') return; for (const L of links.values()) if (L.id === id) { turnAway(L, 'kicked'); return; } };

  N.host = async name => {
    reset();
    const my = epoch;
    N.name = cleanName(name); nextId = 1;
    await fetchRelays();
    if (my !== epoch) throw fail('cancelled');
    const code = makeCode();
    const open = src => {
      const L = link(s, src, hostGets, () => {}, hostDrops);
      links.set(src, L);
      return L;
    };
    const s = signalling(servers, ROOM + code, code, m => {
      const src = m.src, p = m.payload;
      if (banned.has(src)) return;
      let L = links.get(src);
      if (m.type === 'OFFER' && p) {
        if (L && L.offered === p.sdp?.sdp) { L.resend(); return; }       // the same request again: answer again
        if (L) L.close();
        if (links.size >= 8) return;
        on.joining?.();
        const fresh = open(src); fresh.answer(p.sdp).catch(e => console.warn('answer failed', e));
      } else if (m.type === 'CANDIDATE' && p) L?.candidate(p.candidate);
      else if (m.type === 'RELAY' || m.type === 'DATA') {     // no direct path: carry on through the servers
        if (!L) { if (links.size >= 8) return; L = open(src); }
        L.useRelay();
        if (m.type === 'DATA') L.receive(p);
      }
    }, () => { if (signal === s) on.server?.(); });
    signal = s;
    try { await s.ready; }
    catch (e) { s.close(); if (my !== epoch) throw fail('cancelled'); reset(); throw e; }
    if (my !== epoch) { s.close(); throw fail('cancelled'); }
    N.role = 'host'; N.code = code; watch(); on.players();
    return code;
  };

  // ---- guest ----
  N.join = async (code, name) => {
    reset();
    const my = epoch;
    code = cleanCode(code); N.name = cleanName(name);
    await fetchRelays();
    if (my !== epoch) throw fail('cancelled');
    const dst = ROOM + code;
    let L = null, done, failed, joined = false, asked = false, again = null, fallback = null, clock = null;
    const welcome = new Promise((res, rej) => { done = res; failed = rej; });
    const lost = reason => {
      if (my !== epoch) return;
      if (!joined) {
        // say how far it got: no reply from the host at all, or a reply but no direct path between the phones
        if (reason === 'failed' && L) reason = asked ? 'lost' : L.answered ? 'blocked' : 'noanswer';
        const server = (signal?.servers || []).map(x => x.name + (x.online ? ' OK' : ' -')).join(' ');
        const told = ['full', 'version', 'rejected', 'ignored', 'kicked', 'hostleft'].includes(reason);      // the host said so: nothing to diagnose
        failed(Object.assign(fail(reason), { report: L && !told ? L.report() + '  /  ' + server : '' })); return;
      }
      reset(); on.closed(reason);
    };
    // no direct path between the two networks: send everything through the message servers
    const relay = () => {
      if (my !== epoch || joined || !L || !L.useRelay()) return;
      on.stage?.('relay');
      s.send({ type: 'RELAY', dst, payload: {} });
      const hello = () => { if (!joined) L.send({ t: 'hello', v: PROTO, name: N.name }); };
      hello(); clearInterval(again); again = setInterval(hello, 2000);
    };
    const s = signalling(servers, 'owg-guest-' + random(14), code, m => {
      if (!L || m.src !== dst) return;
      if (m.type === 'ANSWER' && m.payload) {
        if (L.relay || L.answered) return;
        on.stage?.('linking'); fallback = setTimeout(relay, DIRECT_WAIT);
        L.accept(m.payload.sdp).catch(relay);
      } else if (m.type === 'CANDIDATE' && m.payload) L.candidate(m.payload.candidate);
      else if (m.type === 'DATA' && L.relay) L.receive(m.payload);
    });
    signal = s;
    clock = setTimeout(() => lost('failed'), JOIN_TIMEOUT);
    const add = p => { if (p && Number.isInteger(p.id) && p.id !== N.me && N.players.size < MAX_PLAYERS - 1) N.players.set(p.id, { id: p.id, name: cleanName(p.name) }); };
    try {
      await Promise.race([s.ready, welcome]);
      if (my !== epoch) throw fail('cancelled');
      L = link(s, dst, (l, m) => {
        if (m.t === 'welcome' && !joined) {
          joined = true; N.role = 'guest'; N.code = code; N.me = m.id | 0; N.relay = l.relay;
          for (const p of Array.isArray(m.players) ? m.players : []) add(p);
          done();
        } else if (m.t === 'wait' && !joined && !asked) {       // connected: now the host decides
          asked = true; clearTimeout(fallback); clearTimeout(clock);
          clock = setTimeout(() => lost('ignored'), ASK_WAIT + 10000);
          on.stage?.('waiting');
        } else if (m.t === 'no') lost(['full', 'version', 'rejected', 'ignored', 'kicked'].includes(m.why) ? m.why : 'failed');
        else if (m.t === 'bye') lost('hostleft');
        else if (!joined) return;
        else if (m.t === 'join') { add(m); on.players(); }
        else if (m.t === 'leave') { if (N.players.delete(m.id)) on.players(); }
        else if (m.t === 's' && N.players.has(m.id)) { const st = cleanState(m.s); if (st) on.state(m.id, st); }
      }, l => l.send({ t: 'hello', v: PROTO, name: N.name }), () => lost(joined ? 'lost' : 'failed'), relay);
      links.set(dst, L);
      on.stage?.('asking');
      await L.offer();
      again = setInterval(() => { if (!L.answered && !L.relay) L.resend(); }, RESEND);
      await welcome;
    } catch (e) {
      clearTimeout(clock); clearInterval(again); clearTimeout(fallback);
      if (my !== epoch) throw fail('cancelled');
      reset(); throw e.reason ? e : fail('failed');
    }
    clearTimeout(clock); clearInterval(again); clearTimeout(fallback);
    if (!N.relay) { signal.close(); signal = null; }      // a direct connection no longer needs the servers
    watch(); on.players();
    return code;
  };

  N.sendState = state => {
    if (!N.role) return;
    for (const L of links.values()) {
      if (N.role === 'host') { if (L.id !== undefined) L.move({ t: 's', id: 0, s: state }); }
      else L.move({ t: 's', s: state });
    }
  };
  N.poke = () => signal?.revive();                      // after the app was in the background
  Object.defineProperty(N, 'server', { get: () => signal?.state || '' });
  Object.defineProperty(N, 'servers', { get: () => signal?.servers || [] });
  Object.defineProperty(N, 'relayed', { get: () => [...links.values()].some(L => L.relay) });
  N.leave = reset;
  return N;
}
