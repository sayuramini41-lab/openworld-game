// World generator: pure JS (no three.js) so it can be tested in node.
export const WORLD = 800;
export const HALF = WORLD / 2;
export const SEA = 0;

function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += vnoise(x * freq, y * freq) * amp;
    norm += amp; amp *= 0.5; freq *= 2;
  }
  return sum / norm;
}
function smooth(a, b, x) {
  let t = (x - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
}

// u,v in -1..1 (v>0 = south). r = radius (normalized)
export const REGIONS = [
  { id: 'plains',  name: 'Heartland', u:  0.00, v: -0.05, r: 0.40 },
  { id: 'snow',    name: 'Frostpeak', u: -0.48, v: -0.52, r: 0.42 },
  { id: 'volcano', name: 'Emberpeak', u:  0.40, v: -0.52, r: 0.36 },
  { id: 'forest',  name: 'Greenvale', u: -0.40, v:  0.06, r: 0.36 },
  { id: 'jungle',  name: 'Jadewood',  u:  0.50, v:  0.30, r: 0.33 },
  { id: 'desert',  name: 'Sunscar',   u:  0.00, v:  0.60, r: 0.36 },
  { id: 'swamp',   name: 'Murkfen',   u: -0.52, v:  0.58, r: 0.30 },
  { id: 'isle',    name: 'Palm Isle', u:  0.80, v:  0.82, r: 0.15 }
].map(r => ({ ...r, cx: r.u * HALF, cz: r.v * HALF, R: r.r * HALF }));
const NR = REGIONS.length;
const VOLC = REGIONS.find(r => r.id === 'volcano');

// ---------- Dark Island: the zombie island, out in the southern sea ----------
// Not a REGION on purpose (no temple, no normal wildlife / trees). A narrow causeway joins it to the mainland.
export const DARK = { name: 'Dark Island', cx: 196, cz: 320, R: 58 };
const CAUSE_W = 5, CAUSE_Y = 1.6;
export const isDark = (x, z) => Math.hypot(x - DARK.cx, z - DARK.cz) < DARK.R + 14;

// ---------- colors ----------
const H = c => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const K = {
  plA: H(0x72b74c), plB: H(0x5fa23f),
  foA: H(0x2e7d32), foB: H(0x256b2a),
  juA: H(0x1c8c3c), juB: H(0x147a30),
  swA: H(0x55663a), swB: H(0x46542e),
  deA: H(0xe3c277), deB: H(0xd4ae64),
  coldA: H(0x6f8f5e), coldB: H(0x7f9a68), rock: H(0x8b8b90), snow: H(0xf2f6ff),
  ashA: H(0x3d3838), ashB: H(0x4a403c), vrock: H(0x5b4a44), lava: H(0xff5a1a),
  sand: H(0xe6d28f), mud: H(0x4b5a35), seaMid: H(0x2b7fa8), seaDeep: H(0x14456b)
};
const _c = [0, 0, 0], T1 = [0, 0, 0];
function mix3(a, b, t, o) {
  o[0] = a[0] + (b[0] - a[0]) * t;
  o[1] = a[1] + (b[1] - a[1]) * t;
  o[2] = a[2] + (b[2] - a[2]) * t;
  return o;
}

// ---------- height per biome ----------
function biomeH(id, x, z) {
  switch (id) {
    case 'plains': return 3 + fbm(x * 0.010 + 1.3, z * 0.010 + 2.1) * 7;
    case 'forest': return 6 + fbm(x * 0.014 + 9, z * 0.014 + 4) * 14;
    case 'snow': {
      const n = fbm(x * 0.016 + 30, z * 0.016 + 30);
      const ridge = 1 - Math.abs(2 * n - 1);
      return 8 + ridge * ridge * ridge * 52 + fbm(x * 0.05, z * 0.05, 2) * 4;
    }
    case 'volcano': {
      const d = Math.hypot(x - VOLC.cx, z - VOLC.cz);
      const cone = Math.max(0, 1 - d / 80);
      let h = 6 + 52 * Math.pow(cone, 1.3) + fbm(x * 0.04, z * 0.04, 2) * 5;
      h -= 26 * (1 - smooth(0, 17, d));
      return h;
    }
    case 'desert':
      return 3.5 + fbm(x * 0.02 + 5, z * 0.02 + 8) * 5 +
        Math.sin(x * 0.06 + z * 0.035 + fbm(x * 0.01, z * 0.01, 2) * 6) * 1.6;
    case 'jungle': return 6 + fbm(x * 0.018 + 70, z * 0.018 + 3) * 13;
    case 'swamp': return 0.5 + fbm(x * 0.03 + 2, z * 0.03 + 60) * 2.4;
    case 'isle': return 3 + fbm(x * 0.03 + 40, z * 0.03 + 9) * 5;
  }
  return 3;
}

function biomeColor(id, h, x, z, v) {
  switch (id) {
    case 'plains': mix3(K.plA, K.plB, v, _c); break;
    case 'forest': mix3(K.foA, K.foB, v, _c); break;
    case 'jungle': mix3(K.juA, K.juB, v, _c); break;
    case 'swamp': mix3(K.swA, K.swB, v, _c); break;
    case 'desert': mix3(K.deA, K.deB, v, _c); break;
    case 'snow':
      mix3(K.coldA, K.coldB, v, T1);
      mix3(T1, K.rock, smooth(14, 22, h), T1);
      mix3(T1, K.snow, smooth(27, 36, h), _c);
      break;
    case 'volcano': {
      mix3(K.ashA, K.ashB, v, T1);
      mix3(T1, K.vrock, smooth(22, 34, h), T1);
      const d = Math.hypot(x - VOLC.cx, z - VOLC.cz);
      mix3(T1, K.lava, 1 - smooth(7, 14, d), _c);
      break;
    }
    case 'isle':
      mix3(K.plA, K.sand, 1 - smooth(2, 3.4, h), _c);
      break;
  }
}

// ---------- field (land mask + region weights) ----------
const W = new Float32Array(NR);
let fieldS = 0, fieldTotal = 0;
function field(x, z) {
  const wx = x + (fbm(x * 0.008 + 11.3, z * 0.008 + 7.1, 3) - 0.5) * 70;
  const wz = z + (fbm(x * 0.008 + 3.7, z * 0.008 + 19.9, 3) - 0.5) * 70;
  let s = -9, total = 0;
  for (let i = 0; i < NR; i++) {
    const r = REGIONS[i];
    const k = 1 - Math.hypot(wx - r.cx, wz - r.cz) / r.R;
    if (k > s) s = k;
    const kk = k + 0.16;
    const w = kk > 0 ? kk * kk : 0;
    W[i] = w; total += w;
  }
  s += (fbm(x * 0.013 + 50, z * 0.013 + 50, 4) - 0.5) * 0.7;
  s -= smooth(0.9, 1.06, Math.max(Math.abs(x), Math.abs(z)) / HALF) * 1.5;
  fieldS = s; fieldTotal = total;
}

// out: {h, biome, r, g, b}
export function sample(x, z, out, wantColor) {
  baseSample(x, z, out, wantColor);
  darkSample(x, z, out, wantColor);
  return out;
}

// where the causeway meets the mainland: the closest dry land north / west of the island
let causeEnd = null;
function findCauseEnd() {
  const o = { h: 0, biome: 0 };
  for (let r = DARK.R + 10; r < 260; r += 2) {
    for (let a = Math.PI; a <= Math.PI * 2; a += 0.05) {
      const x = DARK.cx + Math.cos(a) * r, z = DARK.cz + Math.sin(a) * r;
      if (baseSample(x, z, o, false).h > 2.5) return { x: x + Math.cos(a) * 6, z: z + Math.sin(a) * 6 };
    }
  }
  return { x: DARK.cx, z: DARK.cz };
}
export function causeway() { return causeEnd || (causeEnd = findCauseEnd()); }

function darkSample(x, z, out, wantColor) {
  const end = causeway();
  const d = Math.hypot(x - DARK.cx, z - DARK.cz);
  const ax = end.x - DARK.cx, az = end.z - DARK.cz;
  const t = Math.max(0, Math.min(1, ((x - DARK.cx) * ax + (z - DARK.cz) * az) / (ax * ax + az * az || 1)));
  const cd = Math.hypot(x - DARK.cx - ax * t, z - DARK.cz - az * t);
  let h = -99;
  if (d < DARK.R + 14) h = -9 + (12.2 + fbm(x * 0.035 + 90, z * 0.035 + 17) * 3) * smooth(DARK.R + 14, DARK.R - 8, d);
  if (cd < CAUSE_W + 8) h = Math.max(h, -9 + (CAUSE_Y + 9) * smooth(CAUSE_W + 8, CAUSE_W, cd));
  if (h <= out.h || h <= -8.9) return;
  out.h = h;
  if (!wantColor || h < -1) return;
  const v = fbm(x * 0.09 + 5, z * 0.09 + 5, 2);
  out.r = 0.13 + v * 0.10; out.g = 0.12 + v * 0.09; out.b = 0.15 + v * 0.08;
}

function baseSample(x, z, out, wantColor) {
  field(x, z);
  let tk = 0, best = -1, bi = 0;
  for (let i = 0; i < NR; i++) {
    if (W[i] > fieldTotal * 0.02) { tk += W[i]; if (W[i] > best) { best = W[i]; bi = i; } }
    else W[i] = 0;
  }
  let hb = 0;
  if (tk > 0) {
    for (let i = 0; i < NR; i++) if (W[i] > 0) hb += W[i] * biomeH(REGIONS[i].id, x, z);
    hb /= tk;
  }
  const c = smooth(-0.12, 0.2, fieldS);
  const h = hb * c + (c - 1) * 9;
  out.h = h; out.biome = bi;
  if (!wantColor) return out;

  const v = fbm(x * 0.07 + 200, z * 0.07 + 200, 2);
  let r = 0, g = 0, b = 0;
  if (tk > 0) {
    for (let i = 0; i < NR; i++) {
      if (W[i] <= 0) continue;
      biomeColor(REGIONS[i].id, h, x, z, v);
      r += W[i] * _c[0]; g += W[i] * _c[1]; b += W[i] * _c[2];
    }
    r /= tk; g /= tk; b /= tk;
  } else { r = K.sand[0]; g = K.sand[1]; b = K.sand[2]; }

  const swamp = REGIONS[bi].id === 'swamp';
  const shallow = swamp ? K.mud : K.sand;
  if (h < 2.4) {
    const st = (1 - smooth(0.9, 2.4, h)) * (swamp ? 0.3 : 1);
    T1[0] = r; T1[1] = g; T1[2] = b;
    mix3(T1, shallow, st, T1);
    r = T1[0]; g = T1[1]; b = T1[2];
  }
  if (h < 0.4) {
    mix3(shallow, K.seaMid, smooth(0.2, -6, h), T1);
    mix3(T1, K.seaDeep, smooth(-5, -10, h), T1);
    r = T1[0]; g = T1[1]; b = T1[2];
  }
  out.r = r; out.g = g; out.b = b;
  return out;
}

const _o = { h: 0, biome: 0 };
export function heightAt(x, z) { return sample(x, z, _o, false).h; }
export function biomeAt(x, z) { sample(x, z, _o, false); return _o.biome; }

export function findSpawn() {
  const o = { h: 0, biome: 0 };
  for (let r = 0; r < 220; r += 4) {
    for (let a = 0; a < 6.28; a += 0.4) {
      const x = Math.cos(a) * r, z = -20 + Math.sin(a) * r;
      sample(x, z, o, false);
      if (o.h > 2 && o.h < 9 && REGIONS[o.biome].id === 'plains') return { x, z };
    }
  }
  return { x: 0, z: 0 };
}

// ---------- vegetation / rocks ----------
export function scatter() {
  const out = { pine: [], palm: [], cactus: [], dead: [], rock: [] };
  const cap = { pine: 2600, palm: 500, cactus: 200, dead: 350, rock: 400 };
  let seed = 1337;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const o = { h: 0, biome: 0 };
  const add = (k, x, z, h, s, col) => {
    if (out[k].length < cap[k]) out[k].push({ x, z, y: h, s, rot: rnd() * 6.283, col });
  };
  for (let n = 0; n < 140000; n++) {
    const x = (rnd() - 0.5) * (WORLD - 16), z = (rnd() - 0.5) * (WORLD - 16);
    if (Math.hypot(x, z + 20) < 16) continue; // keep spawn area clear
    baseSample(x, z, o, false);
    const h = o.h;
    if (h < 1.5 || isDark(x, z)) continue;
    const id = REGIONS[o.biome].id, q = rnd(), s = 0.8 + rnd() * 0.8;
    switch (id) {
      case 'plains':
        if (q < 0.02) add('pine', x, z, h, s, 0x3f8f3a);
        else if (q < 0.03) add('rock', x, z, h, 0.6 + rnd() * 1.4, 0x7a7a7a);
        break;
      case 'forest':
        if (q < 0.22) add('pine', x, z, h, s + 0.2, rnd() < 0.5 ? 0x1f6b2a : 0x2a7a30);
        else if (q < 0.235) add('rock', x, z, h, 0.6 + rnd() * 1.4, 0x777777);
        break;
      case 'snow':
        if (h < 22 && q < 0.08) add('pine', x, z, h, s, 0xcfe0d8);
        else if (h > 18 && h < 46 && q < 0.05) add('rock', x, z, h, 0.8 + rnd() * 2.2, 0x9a9aa0);
        break;
      case 'volcano':
        if (q < 0.06) add('rock', x, z, h, 0.8 + rnd() * 2.2, 0x3a3330);
        else if (h < 12 && q < 0.08) add('dead', x, z, h, s, 0x2a2420);
        break;
      case 'desert':
        if (q < 0.05) add('cactus', x, z, h, s, 0x3d8f45);
        else if (q < 0.07) add('rock', x, z, h, 0.7 + rnd() * 1.6, 0x9a8460);
        break;
      case 'jungle':
        if (q < 0.30) add('palm', x, z, h, s + 0.2, 0x2f9e44);
        break;
      case 'swamp':
        if (q < 0.20) add('dead', x, z, h, s, 0x4a3b2a);
        break;
      case 'isle':
        if (q < 0.25) add('palm', x, z, h, s, 0x2f9e44);
        break;
    }
  }
  // dead trees and black rocks on Dark Island (own loop, so the rest of the world stays exactly as before)
  for (let n = 0, trees = 0, rocks = 0; n < 4000 && (trees < 90 || rocks < 40); n++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * (DARK.R - 4);
    const x = DARK.cx + Math.cos(a) * d, z = DARK.cz + Math.sin(a) * d, h = heightAt(x, z);
    if (h < 1.8) continue;
    if (trees < 90) { out.dead.push({ x, z, y: h, s: 0.9 + rnd() * 0.9, rot: rnd() * 6.283, col: 0x1b1716 }); trees++; }
    else { out.rock.push({ x, z, y: h, s: 0.6 + rnd() * 1.2, rot: rnd() * 6.283, col: 0x2b2830 }); rocks++; }
  }
  return out;
}
