// Multiplayer: one player hosts, others join. The host forwards everyone's messages.
//   WiFi / hotspot : native WebSocket server on the host phone (no internet needed)
//   Online         : WebRTC through the free PeerJS broker, joined with a room code
// Bullets travel flat and are hit-checked by the shooter; the victim applies the damage.
import * as THREE from 'three';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Peer } from 'peerjs';
import { loadHero } from './character.js';
import { WEAPONS, makeWeapon, holdWeapon } from './weapons.js';

const PORT = 8765, MAX_PLAYERS = 8, SEND_EVERY = 1 / 15, MAX_DAMAGE = 60;
const PREFIX = 'owg-sayura-';
const LanServer = window.__LanServer || registerPlugin('LanServer'); // __LanServer: browser tests
const $ = id => document.getElementById(id);
const num = v => (Number.isFinite(v) ? v : 0);

export function initMultiplayer({ scene, player, spawn, groundAt }) {
  const myId = Math.random().toString(36).slice(2, 8);
  const peers = new Map(); // player id -> remote avatar
  let net = null;          // { send(msg), close() }
  let session = 0;         // bumps on leave, so late callbacks from an old session are ignored
  let hp = 100, sendT = 0;

  const status = t => { $('mp-status').textContent = t; };
  const myName = () => $('mp-name').value.trim().slice(0, 12) || 'Player';
  const setHp = v => { hp = v; $('hp-fill').style.width = v + '%'; };

  // ---------- remote avatars ----------
  function label(text) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const g = c.getContext('2d');
    g.font = 'bold 34px sans-serif'; g.textAlign = 'center';
    g.lineWidth = 6; g.strokeStyle = '#000'; g.strokeText(text, 128, 44);
    g.fillStyle = '#fff'; g.fillText(text, 128, 44);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) }));
    s.scale.set(2, 0.5, 1); s.position.y = 2.4;
    return s;
  }
  function addPeer(id, m) {
    const group = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.8, 0.4), new THREE.MeshLambertMaterial({ color: 0xd9483b }));
    box.position.y = 0.9;
    group.add(box, label(String(m.name || 'Player').slice(0, 12)));
    group.position.set(num(m.x), num(m.y), num(m.z));
    scene.add(group);
    const p = { group, rig: null, state: m, seen: performance.now() };
    loadHero(group).then(r => { p.rig = r; box.visible = false; }).catch(e => console.warn('remote model failed', e));
    peers.set(id, p);
    return p;
  }
  function removePeer(id) {
    const p = peers.get(id);
    if (p) { scene.remove(p.group); peers.delete(id); }
  }
  function clearPeers() { [...peers.keys()].forEach(removePeer); }

  // ---------- messages ----------
  function receive(m) {
    if (!m || typeof m.id !== 'string' || m.id === myId) return;
    if (m.t === 's') {
      const p = peers.get(m.id) || (peers.size < MAX_PLAYERS - 1 ? addPeer(m.id, m) : null);
      if (p) { p.state = m; p.seen = performance.now(); }
    } else if (m.t === 'bye') {
      removePeer(m.id);
    } else if (m.t === 'hit' && m.to === myId) {
      setHp(Math.max(0, hp - Math.min(MAX_DAMAGE, Math.max(0, num(m.dmg)))));
      if (hp === 0) {
        player.x = spawn.x; player.z = spawn.z; player.y = groundAt(spawn.x, spawn.z); player.vy = 0;
        setHp(100);
      }
    }
  }
  const parse = d => { try { return JSON.parse(d); } catch { return null; } };

  // ---------- host: forward between clients ----------
  function makeHost(sendTo, shutdown) {
    const links = new Map(); // link -> player id
    const forward = (data, except) => links.forEach((_, l) => { if (l !== except) sendTo(l, data); });
    return {
      open(link) {
        if (links.size >= MAX_PLAYERS - 1) return;
        links.set(link, null);
        status(`${net?.title || 'Host'} - players: ${links.size + 1}`);
      },
      data(link, d) {
        const m = parse(d);
        if (!links.has(link) || !m) return;
        if (m.t === 's') links.set(link, m.id);
        forward(d, link);
        receive(m);
      },
      closed(link) {
        const id = links.get(link);
        if (!links.delete(link)) return;
        if (id) { removePeer(id); forward(JSON.stringify({ t: 'bye', id })); }
        status(`${net?.title || 'Host'} - players: ${links.size + 1}`);
      },
      net: title => ({ title, send: m => forward(JSON.stringify(m)), close: shutdown })
    };
  }

  function leave(message = 'Offline (single player)') {
    session++;
    if (net) net.close();
    net = null;
    clearPeers();
    setHp(100);
    status(message);
  }

  // ---------- WiFi / hotspot ----------
  async function lanHost() {
    if (!window.__LanServer && !Capacitor.isNativePlatform()) return status('LAN host eka wada karanne APK eke witharai');
    leave('Server eka start wenawa...');
    const my = session;
    const host = makeHost(
      (id, data) => LanServer.send({ id, data }),
      () => { subs.forEach(s => s.then(h => h.remove())); LanServer.stop(); });
    const subs = [
      LanServer.addListener('open', e => host.open(e.id)),
      LanServer.addListener('message', e => host.data(e.id, e.data)),
      LanServer.addListener('close', e => host.closed(e.id))
    ].map(s => Promise.resolve(s));
    net = host.net('Host');
    try {
      const { ips } = await LanServer.start({ port: PORT });
      if (my !== session) return;
      net.title = ips.length ? 'Host IP: ' + ips.join(' / ') : 'WiFi/hotspot eka on karanna';
      status(net.title);
    } catch (e) {
      if (my === session) leave('Host karanna bari una: ' + e.message);
    }
  }

  function lanJoin() {
    const ip = $('lan-ip').value.trim();
    if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) return status('Host IP eka hariyata gahanna');
    leave('Connect wenawa...');
    const my = session;
    const ws = new WebSocket(`ws://${ip}:${PORT}`);
    const timer = setTimeout(() => { if (my === session && ws.readyState !== 1) leave('Host eka hambune na'); }, 6000);
    net = {
      send: m => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); },
      close: () => { clearTimeout(timer); ws.close(); }
    };
    ws.onopen = () => { clearTimeout(timer); if (my === session) status('Connected: ' + ip); };
    ws.onmessage = e => { if (my === session) receive(parse(e.data)); };
    ws.onclose = () => { if (my === session) leave('Connection eka cut una'); };
  }

  // ---------- Online ----------
  function netHost() {
    leave('Room eka hadanawa...');
    const my = session;
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 6 }, () => abc[Math.floor(Math.random() * abc.length)]).join('');
    const peer = new Peer(PREFIX + code);
    const host = makeHost((c, data) => { if (c.open) c.send(data); }, () => peer.destroy());
    net = host.net('Room code: ' + code);
    peer.on('open', () => { if (my === session) status(net.title); });
    peer.on('connection', c => {
      c.on('open', () => { if (my === session) host.open(c); });
      c.on('data', d => { if (my === session) host.data(c, d); });
      c.on('close', () => { if (my === session) host.closed(c); });
    });
    peer.on('error', e => { if (my === session) leave('Online error: ' + e.type); });
  }

  function netJoin() {
    const code = $('net-code').value.trim().toUpperCase();
    if (code.length !== 6) return status('Akuru 6 room code eka gahanna');
    leave('Connect wenawa...');
    const my = session;
    const peer = new Peer();
    let conn = null;
    const timer = setTimeout(() => { if (my === session && !conn?.open) leave('Connect wenna bari una'); }, 15000);
    net = {
      send: m => { if (conn?.open) conn.send(JSON.stringify(m)); },
      close: () => { clearTimeout(timer); peer.destroy(); }
    };
    peer.on('open', () => {
      if (my !== session) return;
      conn = peer.connect(PREFIX + code);
      conn.on('open', () => { clearTimeout(timer); if (my === session) status('Connected: room ' + code); });
      conn.on('data', d => { if (my === session) receive(parse(d)); });
      conn.on('close', () => { if (my === session) leave('Host eka giya'); });
    });
    peer.on('error', e => { if (my === session) leave('Online error: ' + e.type); });
  }

  // ---------- menu ----------
  $('btn-mp').addEventListener('click', () => { $('mp').style.display = 'block'; });
  $('mp-close').addEventListener('click', () => { $('mp').style.display = 'none'; });
  $('lan-host').addEventListener('click', lanHost);
  $('lan-join').addEventListener('click', lanJoin);
  $('net-host').addEventListener('click', netHost);
  $('net-join').addEventListener('click', netJoin);
  $('mp-leave').addEventListener('click', () => leave());

  return {
    positions: () => [...peers.values()].map(p => p.group.position),
    // true if a bullet at `pos` hits someone
    hitTest(pos, dmg) {
      for (const [id, p] of peers) {
        const g = p.group.position;
        if (Math.hypot(pos.x - g.x, pos.z - g.z) < 0.7 && pos.y > g.y && pos.y < g.y + 2) {
          net?.send({ t: 'hit', id: myId, to: id, dmg });
          return true;
        }
      }
      return false;
    },
    // hit everyone within `range` in front of the player
    melee(dx, dz, range, dmg) {
      for (const [id, p] of peers) {
        const ox = p.group.position.x - player.x, oz = p.group.position.z - player.z, d = Math.hypot(ox, oz);
        if (d > range || Math.abs(p.group.position.y - player.y) > 2) continue;
        if (d > 0.3 && (ox * dx + oz * dz) / d < 0.4) continue;
        net?.send({ t: 'hit', id: myId, to: id, dmg });
      }
    },
    update(dt, anim) {
      if (!net) return;
      sendT += dt;
      if (sendT >= SEND_EVERY) {
        sendT = 0;
        net.send({ t: 's', id: myId, name: myName(), x: player.x, y: player.y, z: player.z, f: player.face, ...anim });
      }
      const k = Math.min(1, dt * 12), now = performance.now();
      for (const [id, p] of peers) {
        if (now - p.seen > 8000) { removePeer(id); continue; }
        const s = p.state, g = p.group;
        g.position.x += (num(s.x) - g.position.x) * k;
        g.position.y += (num(s.y) - g.position.y) * k;
        g.position.z += (num(s.z) - g.position.z) * k;
        const d = Math.atan2(Math.sin(num(s.f) - g.rotation.y), Math.cos(num(s.f) - g.rotation.y));
        g.rotation.y += d * k;
        p.rig?.update(dt, { ...s, swing: Number.isFinite(s.swing) ? s.swing : -1 });
        const w = typeof s.w === 'string' && Object.hasOwn(WEAPONS, s.w) ? s.w : null;
        if (w !== p.weaponId) {
          if (p.weapon) g.remove(p.weapon);
          p.weapon = w ? makeWeapon(w) : null;
          if (p.weapon) g.add(p.weapon);
          p.weaponId = w;
        }
        if (p.weapon) holdWeapon(p.weapon, g, p.rig, w, Number.isFinite(s.swing) ? s.swing : -1);
      }
    }
  };
}
