// Co-op networking. The host's phone is the game server: every guest keeps one direct WebRTC connection to it, and
// the host passes each player's movements on to the others. The two phones find each other through the free public
// PeerJS signalling server (only the room code and the connection set-up go through it), spoken here directly.
import { PROTO, MAX_PLAYERS, makeCode, cleanCode, cleanName, cleanState, candidateKind, linkReport } from './netState.js';
import { TURN, TURN_API } from './netConfig.js';

export const SIGNAL_URL = 'wss://0.peerjs.com/peerjs';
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
const random = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join('');
const fail = reason => Object.assign(new Error(reason), { reason });

// one connection to the signalling server under the name `id`; reconnects by itself until close().
// Every few seconds it sends a message to itself: when that comes back, the server really is passing messages on.
// status(): 'connecting' -> 'online' (own message came back)
function signalling(url, id, onMessage, onStatus = () => {}) {
  const token = random(12);
  let ws = null, closed = false, retry = null, opened, refused, echoed = 0, state = 'connecting';
  const ready = new Promise((res, rej) => { opened = res; refused = rej; });
  const status = s => { if (s !== state && !closed) { state = s; onStatus(s); } };
  const check = () => { send({ type: 'HEARTBEAT' }); send({ type: 'CANDIDATE', dst: id, payload: { echo: 1 } }); };
  const beat = setInterval(() => {
    // it used to answer and has stopped: the connection died without telling us (app in the background, network change)
    if (echoed && ws && ws.readyState === 1 && Date.now() - echoed > 16000) revive(); else check();
  }, 5000);
  const giveUp = setTimeout(() => refused(fail('offline')), 12000);
  function connect() {
    if (closed) return;
    clearTimeout(retry); retry = null;
    try { ws = new WebSocket(`${url}?key=peerjs&id=${id}&token=${token}&version=1.5.4`); }
    catch (e) { refused(fail('offline')); return; }
    const mine = ws;
    ws.onopen = () => { if (ws === mine) check(); };
    ws.onmessage = e => {
      if (ws !== mine) return;
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.type === 'OPEN') { clearTimeout(giveUp); opened(); check(); }
      else if (m.type === 'ID-TAKEN') { clearTimeout(giveUp); refused(fail('taken')); }
      else if (m.type === 'ERROR') { clearTimeout(giveUp); refused(fail('offline')); }
      else if (m.src === id) { if (m.payload?.echo) { echoed = Date.now(); status('online'); } }
      else onMessage(m);
    };
    ws.onclose = () => { if (!closed && ws === mine && !retry) { status('connecting'); retry = setTimeout(connect, 2500); } };
    ws.onerror = () => {};
  }
  // drop the current socket, dead or not, and open a fresh one under the same name
  function revive() {
    if (closed) return;
    const old = ws; ws = null; echoed = 0; status('connecting');
    if (old) try { old.close(); } catch (e) { /* already gone */ }
    connect();
  }
  function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
  connect();
  return {
    ready, send, revive,
    get state() { return state; },
    close() { closed = true; clearInterval(beat); clearTimeout(giveUp); clearTimeout(retry); if (ws) ws.close(); }
  };
}

// one WebRTC connection: 'ctl' is reliable (names, joining, leaving), 'pos' may drop old movement messages
function link(signal, dst, onMessage, onOpen, onDead) {
  const pc = new RTCPeerConnection({ iceServers: [...ICE, ...relays] });
  const L = { dst, pc, ctl: null, pos: null, seen: Date.now(), dead: false, answered: false };
  const mine = new Set(), theirs = new Set();       // kinds of network address each side found, for the error report
  L.report = () => linkReport(mine, theirs, pc.iceConnectionState);
  const early = [], sent = [];
  const post1 = m => { sent.push(m); signal.send(m); };
  // everything this side has told the other one, once more (a message may have gone to a phone that was asleep)
  L.resend = () => { if (!L.dead) for (const m of sent) signal.send(m); };
  pc.onicecandidate = e => {
    if (!e.candidate) return;
    mine.add(candidateKind(e.candidate.candidate));
    post1({ type: 'CANDIDATE', dst, payload: { candidate: e.candidate.toJSON() } });
  };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') L.close(); };
  const wire = ch => {
    L[ch.label === 'pos' ? 'pos' : 'ctl'] = ch;
    ch.onmessage = e => {
      if (typeof e.data !== 'string' || e.data.length > MAX_MSG) return;
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (!m || typeof m !== 'object') return;
      L.seen = Date.now(); onMessage(L, m);
    };
    ch.onclose = () => L.close();
    if (ch.label === 'ctl') ch.onopen = () => onOpen(L);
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
  L.send = m => post(L.ctl, m);
  L.move = m => { if (L.pos && L.pos.bufferedAmount < 16000) post(L.pos, m); };
  L.close = () => {
    if (L.dead) return;
    L.dead = true;
    setTimeout(() => pc.close(), 150);       // let a last message (full / bye) get out
    onDead(L);
  };
  return L;
}

// on: { players(), state(id, state), closed(reason), joining(), refused(report), server(), stage(name) }. Player 0 is the host.
export function createNet(on, url = SIGNAL_URL) {
  let signal = null, links = new Map(), timer = null, nextId = 1, epoch = 0;
  const N = { role: null, code: '', me: 0, players: new Map() };      // players: the others, id -> { id, name }
  const roster = () => [{ id: N.me, name: N.name }, ...N.players.values()];
  function reset() {
    epoch++;
    clearInterval(timer);
    const old = [...links.values()]; links = new Map();
    for (const L of old) { L.send({ t: 'bye' }); L.close(); }
    if (signal) signal.close();
    signal = null; N.role = null; N.code = ''; N.me = 0; N.players.clear();
  }
  function watch() {
    timer = setInterval(() => {
      for (const L of links.values()) {
        if (Date.now() - L.seen > (L.id === undefined && N.role === 'host' ? PENDING : SILENT)) L.close(); else L.send({ t: 'ping' });
      }
    }, 3000);
  }

  // ---- host ----
  const broadcast = (m, except) => { for (const L of links.values()) if (L !== except && L.id !== undefined) L.send(m); };
  function hostGets(L, m) {
    if (m.t === 'hello' && L.id === undefined) {
      if (m.v !== PROTO) { L.send({ t: 'no', why: 'version' }); L.close(); return; }
      if (N.players.size >= MAX_PLAYERS - 1) { L.send({ t: 'no', why: 'full' }); L.close(); return; }
      L.id = nextId++;
      const p = { id: L.id, name: cleanName(m.name) };
      L.send({ t: 'welcome', id: L.id, players: roster() });
      N.players.set(p.id, p);
      broadcast({ t: 'join', id: p.id, name: p.name }, L);
      on.players();
    } else if (m.t === 'bye') L.close();
    else if (m.t === 's' && L.id !== undefined) {
      const s = cleanState(m.s); if (!s) return;
      on.state(L.id, s);
      for (const o of links.values()) if (o !== L && o.id !== undefined) o.move({ t: 's', id: L.id, s });
    }
  }
  function hostDrops(L) {
    if (links.get(L.dst) === L) links.delete(L.dst);
    if (L.id === undefined) { if (N.role === 'host' && !L.replaced) on.refused?.(L.report()); }
    else if (N.players.delete(L.id)) { broadcast({ t: 'leave', id: L.id }); on.players(); }
  }
  N.host = async name => {
    reset();
    const my = epoch;
    N.name = cleanName(name); nextId = 1;
    await fetchRelays();
    if (my !== epoch) throw fail('cancelled');
    for (let attempt = 0; ; attempt++) {
      const code = makeCode();
      const s = signalling(url, ROOM + code, m => {
        const src = m.src, p = m.payload;
        if (typeof src !== 'string' || !p) return;
        if (m.type === 'OFFER') {
          const old = links.get(src);
          if (old && old.offered === p.sdp?.sdp) { old.resend(); return; }       // the same request again: answer again
          if (old) { old.replaced = true; old.close(); }
          if (links.size >= 8) return;
          const L = link(s, src, hostGets, () => {}, hostDrops);
          links.set(src, L); on.joining?.(); L.answer(p.sdp).catch(() => L.close());
        } else if (m.type === 'CANDIDATE') links.get(src)?.candidate(p.candidate);
      }, () => { if (signal === s) on.server?.(); });
      signal = s;
      try { await s.ready; }
      catch (e) {
        s.close();
        if (my !== epoch) throw fail('cancelled');
        if (e.reason === 'taken' && attempt < 3) continue;
        reset(); throw e;
      }
      if (my !== epoch) { s.close(); throw fail('cancelled'); }
      N.role = 'host'; N.code = code; watch(); on.players();
      return code;
    }
  };

  // ---- guest ----
  N.join = async (code, name) => {
    reset();
    const my = epoch;
    code = cleanCode(code); N.name = cleanName(name);
    await fetchRelays();
    if (my !== epoch) throw fail('cancelled');
    const dst = ROOM + code;
    let L = null, done, failed, joined = false, again = null;
    const welcome = new Promise((res, rej) => { done = res; failed = rej; });
    const lost = reason => {
      if (my !== epoch) return;
      if (!joined) {
        // say how far it got: no reply from the host at all, or a reply but no direct path between the phones
        if (reason === 'failed' && L) reason = L.answered ? 'blocked' : 'noanswer';
        const server = signal?.state === 'online' ? 'SERVER OK' : 'SERVER ?';
        failed(Object.assign(fail(reason), { report: L ? L.report() + '  /  ' + server : '' })); return;
      }
      reset(); on.closed(reason);
    };
    const s = signalling(url, 'owg-guest-' + random(14), m => {
      if (!L || m.src !== dst) return;
      if (m.type === 'EXPIRE' && !joined) lost('noroom');
      else if (m.type === 'ANSWER' && m.payload) { on.stage?.('linking'); L.accept(m.payload.sdp).catch(() => lost('failed')); }
      else if (m.type === 'CANDIDATE' && m.payload) L.candidate(m.payload.candidate);
    });
    signal = s;
    const clock = setTimeout(() => lost('failed'), JOIN_TIMEOUT);
    const add = p => { if (p && Number.isInteger(p.id) && p.id !== N.me && N.players.size < MAX_PLAYERS - 1) N.players.set(p.id, { id: p.id, name: cleanName(p.name) }); };
    try {
      await Promise.race([s.ready, welcome]);
      if (my !== epoch) throw fail('cancelled');
      L = link(s, dst, (l, m) => {
        if (m.t === 'welcome' && !joined) {
          joined = true; N.role = 'guest'; N.code = code; N.me = m.id | 0;
          for (const p of Array.isArray(m.players) ? m.players : []) add(p);
          done();
        } else if (m.t === 'no') lost(m.why === 'full' || m.why === 'version' ? m.why : 'failed');
        else if (m.t === 'bye') lost('hostleft');
        else if (!joined) return;
        else if (m.t === 'join') { add(m); on.players(); }
        else if (m.t === 'leave') { if (N.players.delete(m.id)) on.players(); }
        else if (m.t === 's' && N.players.has(m.id)) { const st = cleanState(m.s); if (st) on.state(m.id, st); }
      }, l => l.send({ t: 'hello', v: PROTO, name: N.name }), () => lost(joined ? 'lost' : 'failed'));
      links.set(dst, L);
      on.stage?.('asking');
      await L.offer();
      again = setInterval(() => { if (!L.answered) L.resend(); }, RESEND);
      await welcome;
    } catch (e) {
      clearTimeout(clock); clearInterval(again);
      if (my !== epoch) throw fail('cancelled');
      reset(); throw e.reason ? e : fail('failed');
    }
    clearTimeout(clock); clearInterval(again);
    signal.close(); signal = null;      // the direct connection is up: the signalling server is no longer needed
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
  N.leave = reset;
  return N;
}
