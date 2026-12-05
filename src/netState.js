// Pure JS (testable in node): what co-op players send each other, how it is checked, and how a friend's movement
// is smoothed between two messages. Everything that arrives from another phone goes through the clean* functions.
export const PROTO = 1, MAX_PLAYERS = 4, CODE_LEN = 5;
export const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O or 1/I/L: the code is read out or typed by hand
export const FLAG = { move: 1, run: 2, ground: 4, eagle: 8, lion: 16, fire: 32, playing: 64 };
export const DELAY = 140;          // ms: friends are drawn slightly in the past, so there is a next message to glide to

export function makeCode(random = Math.random) {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += CODE_CHARS[Math.floor(random() * CODE_CHARS.length)];
  return s;
}
export const cleanCode = s => String(s ?? '').toUpperCase().split('').filter(c => CODE_CHARS.includes(c)).join('').slice(0, CODE_LEN);
export function cleanName(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  return Array.from(t).slice(0, 12).join('') || 'PLAYER';
}

const num = (v, lo, hi, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
const word = v => (typeof v === 'string' && /^[a-z0-9_-]{1,24}$/i.test(v) ? v : null);
const r2 = v => Math.round(v * 100) / 100;

// s: { x, y, z, face, speed, vy, flags, zone, level, outfit, weapon, swing, strike: [id, p, hitP] | null, bites }
export function cleanState(s) {
  if (!s || typeof s !== 'object' || ![s.x, s.y, s.z].every(v => typeof v === 'number' && Number.isFinite(v))) return null;
  const k = Array.isArray(s.strike) && word(s.strike[0]) ? [s.strike[0], r2(num(s.strike[1], 0, 1)), r2(num(s.strike[2], 0.05, 1, 0.5))] : null;
  return {
    x: r2(num(s.x, -1e5, 1e5)), y: r2(num(s.y, -1e4, 1e4)), z: r2(num(s.z, -1e5, 1e5)), face: r2(num(s.face, -1e4, 1e4)),
    speed: r2(num(s.speed, 0, 80)), vy: r2(num(s.vy, -100, 100)), flags: num(s.flags, 0, 127) | 0, zone: num(s.zone, 0, 2) | 0,
    level: num(s.level, 1, 100, 1) | 0, outfit: word(s.outfit) || 'default', weapon: word(s.weapon),
    swing: r2(num(s.swing, -1, 1, -1)), strike: k, bites: num(s.bites, 0, 1e9) | 0
  };
}

const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
const mix = (a, b, k) => a + (b - a) * k;

// the last few messages of one friend. sample(now) -> the state to draw now (or null before the first message)
export function createTrack() {
  const q = [];
  return {
    push(state, now) {
      q.push({ t: now, s: state });
      while (q.length > 20) q.shift();
    },
    get latest() { return q.length ? q[q.length - 1].s : null; },
    sample(now) {
      if (!q.length) return null;
      // further behind when messages come further apart (through a relay)
      const gap = q.length > 4 ? (q[q.length - 1].t - q[0].t) / (q.length - 1) : 0;
      const at = now - Math.max(DELAY, Math.min(600, gap * 1.6));
      let i = q.length - 1;
      while (i > 0 && q[i].t > at) i--;
      const a = q[i], b = q[i + 1];
      if (!b || at <= a.t) return { ...a.s };
      const k = Math.min(1, (at - a.t) / Math.max(1, b.t - a.t));
      // a jump across the map (teleport, entering a cave) is not glided over
      if (a.s.zone !== b.s.zone || Math.hypot(b.s.x - a.s.x, b.s.y - a.s.y, b.s.z - a.s.z) > 25) return { ...b.s };
      const out = { ...(k < 0.5 ? a.s : b.s), x: mix(a.s.x, b.s.x, k), y: mix(a.s.y, b.s.y, k), z: mix(a.s.z, b.s.z, k), face: turn(a.s.face, b.s.face, k) };
      if (a.s.strike && b.s.strike && a.s.strike[0] === b.s.strike[0] && b.s.strike[1] >= a.s.strike[1]) out.strike = [a.s.strike[0], mix(a.s.strike[1], b.s.strike[1], k), a.s.strike[2]];
      if (a.s.swing >= 0 && b.s.swing >= a.s.swing) out.swing = mix(a.s.swing, b.s.swing, k);
      return out;
    }
  };
}

// ---- what went wrong when two phones cannot connect ----
// L = address on the local network, H = local address hidden by the phone, P = public address, R = relay
export function candidateKind(c) {
  const f = String(c ?? '').split(' '), type = f[f.indexOf('typ') + 1];
  return type === 'relay' ? 'R' : type === 'srflx' || type === 'prflx' ? 'P' : type === 'host' ? (String(f[4]).endsWith('.local') ? 'H' : 'L') : '';
}
export function linkReport(mine, theirs, ice) {
  const show = set => ['L', 'H', 'P', 'R'].filter(k => set.has(k)).join('') || '-';
  return 'ME ' + show(mine) + '  /  OTHER ' + show(theirs) + '  /  ' + String(ice || '?').toUpperCase();
}
