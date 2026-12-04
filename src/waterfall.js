// One waterfall: a wide stream of animated water running down the steepest slope of a hill in Heartland,
// with foamy edges, rocks, a splash zone, ripples and a big pool with drifting mist at the bottom.
// Everything is built from the rendered ground height.
import * as THREE from 'three';

export const WATERFALL_START = { x: -96, z: -120 };   // top of the fall (a hill about 27 m high)

const COLS = 7;                  // vertices across the ribbon (so it hugs the ground sideways too)
const W_TOP = 7, W_BOT = 15;    // stream width in metres, at the top and at the bottom


function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// Water texture: u across the stream (soft transparent edges), v along it (tiles).
export function streakTexture(seed, { base, streaks, bright }) {
  const W = 128, H = 512;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const r = rng(seed);
  if (base) { g.fillStyle = base; g.fillRect(0, 0, W, H); }
  for (let i = 0; i < streaks; i++) {          // long streaks = falling water
    const x = r() * W, w = 1.5 + r() * 6, y = r() * H, h = 50 + r() * 220;
    g.fillStyle = `rgba(255,255,255,${bright * (0.25 + r() * 0.6)})`;
    g.fillRect(x, y, w, h);
    if (y + h > H) g.fillRect(x, y - H, w, h);  // wrap so the texture tiles
  }
  for (let i = 0; i < streaks / 3; i++) {       // short bright foam knots
    const x = r() * W, y = r() * H, rad = 3 + r() * 7;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(255,255,255,${bright})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // soft edges: fade alpha to 0 at both sides of the stream
  g.globalCompositeOperation = 'destination-in';
  const e = g.createLinearGradient(0, 0, W, 0);
  e.addColorStop(0, 'rgba(0,0,0,0)'); e.addColorStop(0.2, 'rgba(0,0,0,1)');
  e.addColorStop(0.8, 'rgba(0,0,0,1)'); e.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = e; g.fillRect(0, 0, W, H);
  const t = new THREE.CanvasTexture(c);
  t.wrapT = THREE.RepeatWrapping; t.wrapS = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function softTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function poolTexture() {                         // turquoise shallows -> deep blue centre, soft rim
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  gr.addColorStop(0, 'rgba(24,110,190,0.92)');
  gr.addColorStop(0.55, 'rgba(40,150,215,0.88)');
  gr.addColorStop(0.86, 'rgba(120,225,230,0.78)');
  gr.addColorStop(1, 'rgba(180,245,250,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}


// ---------- layout (all in metres) ----------
// The fall is a sheer cliff with a wide white curtain of water, a gravel floor, a plunge pool and a big cloud of spray.
// u = distance downstream from the lip, lat = sideways distance from the middle of the stream.
const DROP = 17;                 // height of the fall
const CURT_W = 13;               // width of the curtain at the lip (a bit wider at the bottom)
const POOL_U = 12, POOL_R = 9;   // plunge pool: distance from the lip, radius
const ALC = 12;                  // half-width of the gravel floor / alcove
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Planned from the smooth world height so the terrain can be cut into a cliff + basin before the terrain mesh is built.
export function planWaterfall(heightFn, start = WATERFALL_START) {
  // downhill direction at the start
  const e = 1.5;
  let gx = (heightFn(start.x + e, start.z) - heightFn(start.x - e, start.z)) / (2 * e);
  let gz = (heightFn(start.x, start.z + e) - heightFn(start.x, start.z - e)) / (2 * e);
  let gl = Math.hypot(gx, gz) || 1;
  const ax = -gx / gl, az = -gz / gl;                  // unit vector pointing downstream
  const sx = -az, sz = ax;                              // unit vector across the stream
  const lip = { x: start.x, z: start.z };
  const Htop = heightFn(lip.x, lip.z), Hw = Htop - DROP;
  // the stream arriving at the lip: climb the slope uphill for ~16 m, listed in flow order (top first)
  const up = [[lip.x, lip.z]];
  let px = lip.x, pz = lip.z;
  for (let i = 0; i < 16; i++) {
    const g1 = (heightFn(px + e, pz) - heightFn(px - e, pz)) / (2 * e), g2 = (heightFn(px, pz + e) - heightFn(px, pz - e)) / (2 * e);
    const m = Math.hypot(g1, g2) || 1;
    // prefer going straight back from the lip so the stream comes in square to the cliff
    const dx = (g1 / m) * 0.35 - ax * 0.65, dz = (g2 / m) * 0.35 - az * 0.65, dl = Math.hypot(dx, dz) || 1;
    px += (dx / dl) * 1.2; pz += (dz / dl) * 1.2;
    up.push([px, pz]);
  }
  up.reverse();
  return {
    lip, ax, az, sx, sz, Htop, Hw, up,
    pool: { x: lip.x + ax * POOL_U, z: lip.z + az * POOL_U, y: Hw },
  };
}
const frame = (plan, x, z) => { const dx = x - plan.lip.x, dz = z - plan.lip.z; return [dx * plan.ax + dz * plan.az, dx * plan.sx + dz * plan.sz]; };

// Cut the cliff and the plunge pool into the hill (and put a rock wall on the low side) so it all sits in real terrain.
export function carvePool(plan, x, z, h) {
  const [u, lat] = frame(plan, x, z);
  if (u < -8 || u > 44 || Math.abs(lat) > 28) return h;
  const Hf = plan.Hw + 0.4;
  // 1. cliff + gravel floor: everything above the floor level inside the alcove is cut away downstream of the lip
  const wl = 1 - smooth(ALC - 1, ALC + 5, Math.abs(lat));
  const cut = wl * smooth(0, 4.5, u) * (1 - smooth(28, 42, u));
  if (h > Hf) h += (Hf - h) * cut;
  // 2. rock wall on the low side (the high side is already a hill)
  const wr = smooth(ALC, ALC + 4, lat) * (1 - smooth(ALC + 8, ALC + 14, lat));
  const wu = smooth(-6, 0, u) * (1 - smooth(8, 26, u));
  h = Math.max(h, plan.Hw + (plan.Htop - plan.Hw + 1) * wr * wu);
  // 3. plunge pool basin
  const d = Math.hypot(x - plan.pool.x, z - plan.pool.z);
  if (d < POOL_R + 3) {
    const bed = plan.Hw - 0.8 + 0.6 * Math.min(1, d / (POOL_R - 1)) ** 2;
    const w = 1 - smooth(POOL_R - 1, POOL_R + 3, d);
    if (h > bed) h += (bed - h) * w;
  }
  return h;
}

// Colour of the cut terrain: dark gravel on the floor, mossy basalt on the cliff and walls. Returns [r, g, b, weight] or null.
export function fallTint(plan, x, z, hFinal) {
  const [u, lat] = frame(plan, x, z);
  if (u < -6 || u > 46 || Math.abs(lat) > 26) return null;
  const k = (1 - smooth(ALC + 2, ALC + 9, Math.abs(lat))) * smooth(-6, 0, u) * (1 - smooth(28, 40, u));
  if (k <= 0) return null;
  const t = smooth(plan.Hw + 0.8, plan.Hw + 4, hFinal);   // 0 = floor, 1 = cliff
  const band = t * (0.035 * Math.sin(hFinal * 1.7) + 0.03 * Math.sin(hFinal * 4.1 + lat * 0.3));   // rock strata
  return [0.15 + (0.24 - 0.15) * t + band, 0.15 + (0.29 - 0.15) * t + band, 0.16 + (0.19 - 0.16) * t + band, k];
}

export function addWaterfall(scene, groundAt, plan) {
  const { lip, ax, az, sx, sz, Htop, Hw } = plan;
  const P = (u, lat) => [lip.x + ax * u + sx * lat, lip.z + az * u + sz * lat];

  // water layers: stacked copies of one mesh, scrolling at different speeds
  const makeLayers = (geo, defs) => defs.map(L => {
    const tex = streakTexture(L.seed * 1311, L.tex);
    tex.repeat.set(1, 1);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: L.color, transparent: true, opacity: L.opacity, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2 + (L.up ? 1 : 0); mesh.frustumCulled = false;
    scene.add(mesh);
    return { tex, speed: L.speed };
  });

  // ---- 1. the stream arriving at the lip (a ribbon on the ground, width 12 -> 13) ----
  const U = plan.up, NU = U.length, COLS = 7;
  const rpos = new Float32Array(NU * COLS * 3), ruv = new Float32Array(NU * COLS * 2), ridx = [];
  let dist = 0;
  for (let i = 0; i < NU; i++) {
    const a = U[Math.max(0, i - 1)], b = U[Math.min(NU - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const w = (CURT_W - 1 + i / NU) / 2, qx = -tz, qz = tx;
    if (i > 0) dist += Math.hypot(U[i][0] - U[i - 1][0], U[i][1] - U[i - 1][1]);
    for (let c = 0; c < COLS; c++) {
      const f = c / (COLS - 1) * 2 - 1, x = U[i][0] + qx * w * f, z = U[i][1] + qz * w * f;
      const o = i * COLS + c;
      rpos.set([x, groundAt(x, z) + 0.35 + Math.abs(f) * 0.08, z], o * 3);
      ruv.set([c / (COLS - 1), dist / 9], o * 2);
    }
    if (i < NU - 1) for (let c = 0; c < COLS - 1; c++) { const o = i * COLS + c, n = o + COLS; ridx.push(o, o + 1, n, o + 1, n + 1, n); }
  }
  const rgeo = new THREE.BufferGeometry();
  rgeo.setAttribute('position', new THREE.BufferAttribute(rpos, 3));
  rgeo.setAttribute('uv', new THREE.BufferAttribute(ruv, 2));
  rgeo.setIndex(ridx);
  const rLayers = makeLayers(rgeo, [
    { seed: 3, speed: 0.9, color: 0xdceaf8, opacity: 0.88, tex: { base: 'rgba(150,195,235,0.9)', streaks: 50, bright: 0.7 } },
    { seed: 7, speed: 1.8, color: 0xffffff, opacity: 0.55, up: 1, tex: { base: null, streaks: 60, bright: 0.95 } },
  ]);

  // ---- 2. the curtain: a near-vertical sheet that leaves the lip, curves out and plunges into the pool ----
  const lipY = groundAt(lip.x, lip.z) + 0.35;
  const baseY = Hw + 0.3;
  const ROWS = 22, CC = 11;
  const cpos = new Float32Array((ROWS + 1) * CC * 3), cuv = new Float32Array((ROWS + 1) * CC * 2), cidx = [];
  const curtainU = [];                                    // how far out the curtain is at each row (for the foam / mist position)
  for (let j = 0; j <= ROWS; j++) {
    const t = j / ROWS, y = lipY + (baseY - lipY) * t;
    const w = (CURT_W + 3 * t) / 2;
    let rowU = 0;
    for (let c = 0; c < CC; c++) {
      const f = c / (CC - 1) * 2 - 1;
      // flare: the sides of the curtain bend slightly back at the edges
      let u = 0.5 + 2.4 * Math.pow(t, 1.4) + 0.5 * f * f * t;
      let [x, z] = P(u, f * w);
      for (let k = 0; k < 40 && groundAt(x, z) > y - 0.25; k++) { u += 0.25; [x, z] = P(u, f * w); }   // never inside the cliff
      cpos.set([x, y, z], (j * CC + c) * 3);
      cuv.set([c / (CC - 1), (1 - t) * DROP / 9], (j * CC + c) * 2);
      if (Math.abs(f) < 0.2) rowU = Math.max(rowU, u);
    }
    curtainU.push(rowU);
    if (j < ROWS) for (let c = 0; c < CC - 1; c++) { const o = j * CC + c, n = o + CC; cidx.push(o, o + 1, n, o + 1, n + 1, n); }
  }
  const cgeo = new THREE.BufferGeometry();
  cgeo.setAttribute('position', new THREE.BufferAttribute(cpos, 3));
  cgeo.setAttribute('uv', new THREE.BufferAttribute(cuv, 2));
  cgeo.setIndex(cidx);
  const cLayers = makeLayers(cgeo, [
    { seed: 5, speed: 1.1, color: 0xdceaf8, opacity: 0.85, tex: { base: 'rgba(170,200,232,0.85)', streaks: 80, bright: 0.85 } },
    { seed: 9, speed: 2.2, color: 0xffffff, opacity: 0.45, up: 1, tex: { base: null, streaks: 90, bright: 1 } },
    { seed: 17, speed: 3.4, color: 0xffffff, opacity: 0.25, up: 1, tex: { base: null, streaks: 50, bright: 1 } },
  ]);
  const baseU = curtainU[ROWS];                           // where the curtain lands
  const [bx, bz] = P(baseU, 0);

  // ---- 3. plunge pool ----
  const poolY = Hw;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(POOL_R + 1.5, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: poolTexture(), transparent: true, depthWrite: false }));
  pool.position.set(plan.pool.x, poolY, plan.pool.z); pool.renderOrder = 1;
  scene.add(pool);

  const foamMat = () => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
  const foam = new THREE.Mesh(new THREE.RingGeometry(0.2, 1.0, 36).rotateX(-Math.PI / 2), foamMat());
  foam.position.set(bx, poolY + 0.06, bz); foam.renderOrder = 4;
  foam.rotation.y = Math.atan2(-az, ax);                  // long side across the stream
  scene.add(foam);
  const ripples = [0, 1, 2, 3].map(i => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), foamMat());
    m.position.set(bx, poolY + 0.07, bz); m.renderOrder = 3;
    scene.add(m);
    return { m, t: i / 4 };
  });

  // ---- 4. rocks: dark boulders and gravel on the floor and along the pool edge ----
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMats = [0x3b3c3f, 0x4b4b4e, 0x2f3032, 0x585650].map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
  const rr = rng(2024), rocks = new THREE.Group();
  const addRock = (x, z, s) => {
    const m = new THREE.Mesh(rockGeo, rockMats[Math.floor(rr() * rockMats.length)]);
    m.position.set(x, groundAt(x, z) + s * 0.2, z);
    m.scale.set(s * (0.9 + rr() * 0.6), s * (0.5 + rr() * 0.4), s * (0.9 + rr() * 0.6));
    m.rotation.set(rr() * 3, rr() * 6, rr() * 3);
    rocks.add(m);
  };
  for (let k = 0; k < 34; k++) {                          // scattered on the floor around the pool
    const u = 4 + rr() * 30, lat = (rr() * 2 - 1) * (ALC + 2);
    const [x, z] = P(u, lat);
    if (Math.hypot(x - plan.pool.x, z - plan.pool.z) < POOL_R - 1) continue;       // not in the water
    if (groundAt(x, z) > Hw + 1.2) continue;                                       // only on the flat floor
    const s = 0.25 + Math.pow(rr(), 2) * 1.0;
    addRock(x, z, s);
    if (rr() < 0.5) addRock(x + (rr() - 0.5) * 1.2, z + (rr() - 0.5) * 1.2, s * 0.5);
  }
  scene.add(rocks);

  // ---- 5. spray: a huge cloud at the foot of the fall, plus mist along the curtain ----
  const mistTex = softTexture();
  const mist = [];
  const addMist = (cx, cz, y0, spread, n, rise, scale, alpha, speed) => {
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0, depthWrite: false }));
      sp.renderOrder = 5; scene.add(sp);
      mist.push({ sp, t: i / n, cx, cz, y0, rise, scale, alpha, speed, ox: (Math.random() - 0.5) * spread, oz: (Math.random() - 0.5) * spread });
    }
  };
  addMist(bx + ax * 3, bz + az * 3, poolY + 0.5, 14, 22, 9, 13, 0.2, 0.18);                 // big spray cloud at the base
  addMist(bx + ax * 1.5, bz + az * 1.5, poolY + 3, CURT_W, 8, 8, 8, 0.1, 0.3);             // lower on the curtain
  addMist(lip.x - ax * 0.5, lip.z - az * 0.5, lipY + 0.5, 5, 5, 3, 5, 0.18, 0.2);          // at the lip

  // ---- 6. droplets thrown out where the water lands ----
  const SPL = 110;
  const sPos = new Float32Array(SPL * 3), sVel = new Float32Array(SPL * 3), sLife = new Float32Array(SPL);
  const respawn = i => {
    const lat = (Math.random() * 2 - 1) * CURT_W * 0.5, [x, z] = P(baseU + Math.random() * 1.5, lat);
    sPos.set([x, poolY + 0.2, z], i * 3);
    const sp = 2 + Math.random() * 3;
    sVel.set([ax * sp + sx * (Math.random() - 0.5) * 3, 4 + Math.random() * 6, az * sp + sz * (Math.random() - 0.5) * 3], i * 3);
    sLife[i] = 0.6 + Math.random() * 1.0;
  };
  for (let i = 0; i < SPL; i++) { respawn(i); sLife[i] = Math.random(); }
  const splGeo = new THREE.BufferGeometry();
  splGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  const splash = new THREE.Points(splGeo, new THREE.PointsMaterial({ map: mistTex, size: 1.4, color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
  splash.frustumCulled = false; splash.renderOrder = 6;
  scene.add(splash);

  const allLayers = [...rLayers, ...cLayers];
  const statics = [pool, foam, rocks, splash, ...ripples.map(r => r.m)];
  let time = 0;
  function update(dt, player) {
    const d = Math.hypot(bx - player.x, bz - player.z);
    const on = d < 260;
    for (const o of statics) o.visible = on;
    for (const m of mist) m.sp.visible = on;
    allLayers.forEach(l => { l.tex.offset.y -= dt * l.speed; });
    if (!on) return;
    time += dt;
    foam.scale.set(7 + 0.8 * Math.sin(time * 3), 1, 1.8 + 0.4 * Math.sin(time * 3.7)); foam.material.opacity = 0.55 + 0.2 * Math.sin(time * 3.2);
    for (const r of ripples) {
      r.t = (r.t + dt * 0.22) % 1;
      r.m.scale.setScalar(3 + r.t * (POOL_R - 2));
      r.m.material.opacity = (1 - r.t) * 0.4;
    }
    for (const m of mist) {
      m.t = (m.t + dt * m.speed) % 1;
      m.sp.position.set(m.cx + m.ox, m.y0 + m.t * m.rise, m.cz + m.oz);
      m.sp.scale.setScalar(m.scale * (0.55 + m.t * 0.8));
      m.sp.material.opacity = Math.sin(m.t * Math.PI) * m.alpha;
    }
    for (let i = 0; i < SPL; i++) {
      sLife[i] -= dt;
      if (sLife[i] <= 0 || sPos[i * 3 + 1] < poolY) { respawn(i); continue; }
      sVel[i * 3 + 1] -= 11 * dt;
      sPos[i * 3] += sVel[i * 3] * dt; sPos[i * 3 + 1] += sVel[i * 3 + 1] * dt; sPos[i * 3 + 2] += sVel[i * 3 + 2] * dt;
    }
    splGeo.attributes.position.needsUpdate = true;
  }
  // true when (x,z) is within r metres of the fall, its stream, floor or pool (keeps trees and rocks away)
  function near(x, z, r) {
    const [u, lat] = frame(plan, x, z);
    return u > -20 - r && u < 46 + r && Math.abs(lat) < ALC + 14 + r;
  }
  return { update, near, top: { x: lip.x, z: lip.z }, base: { x: plan.pool.x, z: plan.pool.z } };
}
