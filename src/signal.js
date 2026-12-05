// How two phones reach each other before (or without) a direct connection: free public MQTT message servers.
// Several are used at once, so one being down does not matter. Each player listens on a topic made from their id, and
// everything is encrypted with a key made from the room code, because anyone can listen on a public server.
import { connectPacket, subscribePacket, publishPacket, createParser, PING } from './mqtt.js';

export const SERVERS = [
  { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },
  { name: 'HIVEMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { name: 'MOSQUITTO', url: 'wss://test.mosquitto.org:8081/mqtt' }
];
const PREFIX = 'openworld-coop-v1/';
const te = new TextEncoder(), td = new TextDecoder();
const random = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => (b % 36).toString(36)).join('');
const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(s)));
const topicOf = async id => PREFIX + Array.from((await sha('topic:' + id)).slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
const fail = reason => Object.assign(new Error(reason), { reason });

// id: my name, secret: the room code. onMessage({ type, src, dst, payload }), onStatus() when a server comes or goes.
// state: 'online' once a message I sent to myself has come back through at least one server.
export function signalling(servers, id, secret, onMessage, onStatus = () => {}) {
  let closed = false, ready, refused, last = '';
  const opened = new Promise((res, rej) => { ready = res; refused = rej; });
  const key = sha('key:' + secret).then(k => crypto.subtle.importKey('raw', k, 'AES-GCM', false, ['encrypt', 'decrypt']));
  const mine = topicOf(id), topics = new Map(), seen = new Set(), via = new Map();
  let out = Promise.resolve(), inbox = Promise.resolve();     // encryption is asynchronous: keep messages in order

  const links = servers.map(server => {
    const S = { name: server.name, ws: null, up: false, echoed: 0, heard: 0, retry: null };
    S.online = () => S.up && Date.now() - S.echoed < 16000;
    S.post = bytes => { if (S.ws && S.ws.readyState === 1) S.ws.send(bytes); };
    S.connect = () => {
      if (closed) return;
      clearTimeout(S.retry); S.retry = null; S.up = false; S.echoed = 0; S.heard = Date.now();
      let ws;
      try { ws = new WebSocket(server.url, 'mqtt'); } catch (e) { S.retry = setTimeout(S.connect, 5000); return; }
      S.ws = ws; ws.binaryType = 'arraybuffer';
      const parse = createParser(p => {
        S.heard = Date.now();
        if (p.type === 'connack') { if (p.ok) mine.then(t => { if (S.ws === ws) S.post(subscribePacket(t)); }); else ws.close(); }
        else if (p.type === 'suback' && p.ok) { S.up = true; ready(); echo(S); }
        else if (p.type === 'publish') receive(S, p.payload);
      });
      ws.onopen = () => S.post(connectPacket('owg' + random(18)));
      ws.onmessage = e => { if (S.ws === ws) try { parse(new Uint8Array(e.data)); } catch (err) { ws.close(); } };
      ws.onclose = () => { if (!closed && S.ws === ws) { S.up = false; S.echoed = 0; tell(); if (!S.retry) S.retry = setTimeout(S.connect, 3000); } };
      ws.onerror = () => {};
    };
    S.drop = () => { const ws = S.ws; S.ws = null; S.up = false; if (ws) try { ws.close(); } catch (e) { /* gone */ } };
    return S;
  });

  function tell() {
    const now = links.map(S => (S.online() ? 1 : 0)).join('');
    if (now !== last && !closed) { last = now; onStatus(); }
  }
  async function seal(message) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key, te.encode(JSON.stringify(message))));
    const box = new Uint8Array(12 + data.length); box.set(iv); box.set(data, 12);
    return box;
  }
  // pick(): the servers to publish on, chosen at the moment of sending
  function publish(dst, message, pick) {
    out = out.then(async () => {
      let t = topics.get(dst); if (!t) topics.set(dst, t = await topicOf(dst));
      const bytes = publishPacket(t, await seal({ ...message, src: id, n: random(10) }));
      for (const S of pick()) if (S.up) S.post(bytes);
    }).catch(e => console.warn('send failed', e));
  }
  const echo = S => publish(id, { type: 'ECHO', server: S.name }, () => [S]);
  function receive(S, box) {
    inbox = inbox.then(async () => {
      let m;
      try { m = JSON.parse(td.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(0, 12) }, await key, box.slice(12)))); }
      catch (e) { return; }                         // not ours: wrong key or rubbish
      if (closed || !m || typeof m.src !== 'string') return;
      if (m.src === id) { if (m.type === 'ECHO' && m.server === S.name) { S.echoed = Date.now(); tell(); } return; }
      if (seen.has(m.n)) return;                    // the same message through another server
      seen.add(m.n); if (seen.size > 800) seen.delete(seen.values().next().value);
      via.set(m.src, S);
      onMessage(m);
    }).catch(e => console.warn('receive failed', e));
  }

  let tick = 0;
  const beat = setInterval(() => {
    tick++;
    for (const S of links) {
      if (!S.ws || S.retry) continue;
      // silent for too long (a connection can die without telling): start again
      if (Date.now() - S.heard > 25000) { S.drop(); S.connect(); continue; }
      if (S.up) { echo(S); if (tick % 2) S.post(PING); }
    }
    tell();
  }, 5000);
  const giveUp = setTimeout(() => refused(fail('offline')), 15000);
  opened.then(() => clearTimeout(giveUp), () => {});
  for (const S of links) S.connect();

  return {
    ready: opened,
    // important messages go through every server; game data only through the one the other player was last heard on
    send(m) {
      publish(m.dst, m, () => {
        if (m.type !== 'DATA') return links;
        const best = via.get(m.dst);
        return best?.up ? [best] : links.filter(S => S.up).slice(0, 1);
      });
    },
    revive() { if (!closed) for (const S of links) { S.drop(); S.connect(); } tell(); },
    get state() { return links.some(S => S.online()) ? 'online' : 'connecting'; },
    get servers() { return links.map(S => ({ name: S.name, online: S.online() })); },
    close() {
      if (closed) return;
      closed = true; clearInterval(beat); clearTimeout(giveUp);
      // let queued goodbyes leave first
      out.then(() => { for (const S of links) { clearTimeout(S.retry); S.drop(); } });
    }
  };
}
