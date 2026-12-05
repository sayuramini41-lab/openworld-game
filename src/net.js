// Co-op networking. The host's phone is the game server: every guest keeps one direct WebRTC connection to it, and
// the host passes each player's movements on to the others. The two phones find each other through the free public
// PeerJS signalling server (only the room code and the connection set-up go through it), spoken here directly.
import { PROTO, MAX_PLAYERS, makeCode, cleanCode, cleanName, cleanState } from './netState.js';

export const SIGNAL_URL = 'wss://0.peerjs.com/peerjs';
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
const ROOM = 'owg-room-';
const JOIN_TIMEOUT = 20000, SILENT = 30000, MAX_MSG = 4000;
const random = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join('');
const fail = reason => Object.assign(new Error(reason), { reason });

// one connection to the signalling server under the name `id`; reconnects by itself until close()
function signalling(url, id, onMessage) {
  const token = random(12);
  let ws = null, closed = false, retry = null, opened, refused;
  const ready = new Promise((res, rej) => { opened = res; refused = rej; });
  const beat = setInterval(() => send({ type: 'HEARTBEAT' }), 5000);
  const giveUp = setTimeout(() => refused(fail('offline')), 12000);
  function connect() {
    if (closed) return;
    clearTimeout(retry); retry = null;
    try { ws = new WebSocket(`${url}?key=peerjs&id=${id}&token=${token}&version=1.5.4`); }
    catch (e) { refused(fail('offline')); return; }
    const mine = ws;
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.type === 'OPEN') { clearTimeout(giveUp); opened(); }
      else if (m.type === 'ID-TAKEN') { clearTimeout(giveUp); refused(fail('taken')); }
      else if (m.type === 'ERROR') { clearTimeout(giveUp); refused(fail('offline')); }
      else onMessage(m);
    };
    ws.onclose = () => { if (!closed && ws === mine && !retry) retry = setTimeout(connect, 2500); };
    ws.onerror = () => {};
  }
  function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
  connect();
  return {
    ready, send,
    poke() { if (!closed && (!ws || ws.readyState > 1)) connect(); },       // after the app was in the background
    close() { closed = true; clearInterval(beat); clearTimeout(giveUp); clearTimeout(retry); if (ws) ws.close(); }
  };
}

// one WebRTC connection: 'ctl' is reliable (names, joining, leaving), 'pos' may drop old movement messages
function link(signal, dst, onMessage, onOpen, onDead) {
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const L = { dst, pc, ctl: null, pos: null, seen: Date.now(), dead: false };
  const early = [];
  pc.onicecandidate = e => { if (e.candidate) signal.send({ type: 'CANDIDATE', dst, payload: { candidate: e.candidate.toJSON() } }); };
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
    signal.send({ type: 'OFFER', dst, payload: { sdp: pc.localDescription.toJSON() } });
  };
  L.answer = async sdp => {
    pc.ondatachannel = e => wire(e.channel);
    await remote(sdp);
    await pc.setLocalDescription(await pc.createAnswer());
    signal.send({ type: 'ANSWER', dst, payload: { sdp: pc.localDescription.toJSON() } });
  };
  L.accept = remote;
  L.candidate = c => { if (pc.remoteDescription) pc.addIceCandidate(c).catch(() => {}); else early.push(c); };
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

// on: { players(), state(id, state), closed(reason) }. Player 0 is the host.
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
        if (Date.now() - L.seen > SILENT) L.close(); else L.send({ t: 'ping' });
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
    if (L.id !== undefined && N.players.delete(L.id)) { broadcast({ t: 'leave', id: L.id }); on.players(); }
  }
  N.host = async name => {
    reset();
    const my = epoch;
    N.name = cleanName(name); nextId = 1;
    for (let attempt = 0; ; attempt++) {
      const code = makeCode();
      const s = signalling(url, ROOM + code, m => {
        const src = m.src, p = m.payload;
        if (typeof src !== 'string' || !p) return;
        if (m.type === 'OFFER') {
          links.get(src)?.close();
          if (links.size >= 8) return;
          const L = link(s, src, hostGets, () => {}, hostDrops);
          links.set(src, L); L.answer(p.sdp).catch(() => L.close());
        } else if (m.type === 'CANDIDATE') links.get(src)?.candidate(p.candidate);
      });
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
    const dst = ROOM + code;
    let L = null, done, failed, joined = false;
    const welcome = new Promise((res, rej) => { done = res; failed = rej; });
    const lost = reason => {
      if (my !== epoch) return;
      if (!joined) { failed(fail(reason)); return; }
      reset(); on.closed(reason);
    };
    const s = signalling(url, 'owg-guest-' + random(14), m => {
      if (!L || m.src !== dst) return;
      if (m.type === 'EXPIRE' && !joined) lost('noroom');
      else if (m.type === 'ANSWER' && m.payload) L.accept(m.payload.sdp).catch(() => lost('failed'));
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
      await L.offer();
      await welcome;
    } catch (e) {
      clearTimeout(clock);
      if (my !== epoch) throw fail('cancelled');
      reset(); throw e.reason ? e : fail('failed');
    }
    clearTimeout(clock);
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
  N.poke = () => signal?.poke();
  N.leave = reset;
  return N;
}
