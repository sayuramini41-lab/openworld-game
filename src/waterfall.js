// One waterfall: a wide stream of animated water running down the steepest slope of a hill in Heartland,
// with foamy edges, rocks, a splash zone, ripples and a big pool with drifting mist at the bottom.
// Everything is built from the rendered ground height.
import * as THREE from 'three';

export const WATERFALL_START = { x: -96, z: -120 };   // top of the fall (a hill about 27 m high)

const COLS = 7;                  // vertices across the ribbon (so it hugs the ground sideways too)
const W_TOP = 7, W_BOT = 15;    // stream width in metres, at the top and at the bottom
const POOL_R = 11;

function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

// Water texture: u across the stream (soft transparent edges), v along it (tiles).
function streakTexture(seed, { base, streaks, bright }) {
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

// Where the stream runs and where the pool sits. Planned from the smooth world height so the terrain can be
// carved into a real basin (carvePool) before the terrain mesh is built.
export function planWaterfall(heightFn, start = WATERFALL_START) {
  const grad = (x, z) => {
    const e = 1.2;
    return [(heightFn(x + e, z) - heightFn(x - e, z)) / (2 * e), (heightFn(x, z + e) - heightFn(x, z - e)) / (2 * e)];
  };
  let px = start.x, pz = start.z;
  const raw = [[px, pz]];
  for (let i = 0; i < 90; i++) {                        // follow the steepest descent
    const [gx, gz] = grad(px, pz), m = Math.hypot(gx, gz);
    if ((m < 0.3 && i > 12) || heightFn(px, pz) < 0.8) break;
    const d = m > 0.01 ? m : 1;
    px -= (gx / d) * 0.8; pz -= (gz / d) * 0.8;
    raw.push([px, pz]);
  }
  const pts = raw.map((p, i) => {                       // moving average keeps the stream from zig-zagging
    let sx = 0, sz = 0, n = 0;
    for (let k = -4; k <= 4; k++) { const q = raw[Math.min(raw.length - 1, Math.max(0, i + k))]; sx += q[0]; sz += q[1]; n++; }
    return [sx / n, sz / n];
  });
  const end = pts[pts.length - 1], prev = pts[Math.max(0, pts.length - 5)];
  let dx = end[0] - prev[0], dz = end[1] - prev[1]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  const x = end[0] + dx * 3.5, z = end[1] + dz * 3.5;
  return { pts, pool: { x, z, y: heightFn(x, z) + 0.2, dx, dz } };   // y = water surface
}

// Dig the pool into the hill (and bank up the downhill side) so the water sits in a real basin.
const BED = 0.7, INNER = POOL_R * 0.85, OUTER = POOL_R + 7;
export function carvePool(plan, x, z, h) {
  const d = Math.hypot(x - plan.pool.x, z - plan.pool.z);
  if (d >= OUTER) return h;
  let w = d <= INNER ? 1 : 1 - (d - INNER) / (OUTER - INNER);
  w = w * w * (3 - 2 * w);
  const bed = plan.pool.y - BED + (d <= INNER ? 0.45 * (d / INNER) * (d / INNER) : 0.45);   // shelving bed
  return h + (bed - h) * w;
}

export function addWaterfall(scene, groundAt, plan) {
  const pts = plan.pts;
  const N = pts.length;

  // ---- ribbon: COLS vertices across, each sitting on the ground (+ a lift) ----
  const LIFT = 0.35;
  const pos = new Float32Array(N * COLS * 3), uv = new Float32Array(N * COLS * 2), idx = [];
  const halfW = i => (W_TOP + (W_BOT - W_TOP) * Math.pow(i / Math.max(1, N - 1), 0.8)) / 2;
  const frames = [];                                   // per-row centre + side vector (for rocks / foam edges)
  let dist = 0;
  for (let i = 0; i < N; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const w = halfW(i), sx = -tz, sz = tx;
    if (i > 0) dist += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    frames.push({ x: pts[i][0], z: pts[i][1], sx, sz, w });
    // the centre of the channel sits a bit lower than the banks, and the edges are lifted a touch more
    for (let c = 0; c < COLS; c++) {
      const f = c / (COLS - 1) * 2 - 1;                // -1 .. 1
      const x = pts[i][0] + sx * w * f, z = pts[i][1] + sz * w * f;
      const o = (i * COLS + c);
      pos.set([x, groundAt(x, z) + LIFT + Math.abs(f) * 0.08, z], o * 3);
      uv.set([c / (COLS - 1), dist / 9], o * 2);
    }
    if (i < N - 1) for (let c = 0; c < COLS - 1; c++) {
      const o = i * COLS + c, n = o + COLS;
      idx.push(o, o + 1, n, o + 1, n + 1, n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);

  // three stacked layers moving at different speeds: deep blue water, white streaks, fast spray
  const LAYERS = [
    { seed: 3,  speed: 0.9, color: 0xbfe4ff, opacity: 0.9,  up: 0,    tex: { base: 'rgba(60,150,225,0.9)', streaks: 60, bright: 0.7 } },
    { seed: 7,  speed: 1.7, color: 0xffffff, opacity: 0.6,  up: 0.06, tex: { base: null, streaks: 70, bright: 0.95 } },
    { seed: 13, speed: 3.0, color: 0xffffff, opacity: 0.35, up: 0.12, tex: { base: null, streaks: 40, bright: 1 } },
  ];
  const layers = LAYERS.map(L => {
    const tex = streakTexture(L.seed * 1311, L.tex);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: L.color, transparent: true, opacity: L.opacity, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = L.up; mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { tex, speed: L.speed };
  });

  // ---- pool: flat water surface sitting in the carved basin ----
  const end = pts[N - 1];
  const { x: poolX, z: poolZ, y: poolY, dx, dz } = plan.pool;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(POOL_R + 1.5, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: poolTexture(), transparent: true, depthWrite: false }));
  pool.position.set(poolX, poolY, poolZ); pool.renderOrder = 1;
  scene.add(pool);

  // foam where the fall hits the water + expanding ripples
  const foamMat = () => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
  const foam = new THREE.Mesh(new THREE.RingGeometry(0.5, 1.6, 32).rotateX(-Math.PI / 2), foamMat());
  foam.position.set(end[0], poolY + 0.05, end[1]); foam.renderOrder = 3;
  scene.add(foam);
  const ripples = [0, 1, 2].map(i => {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 40).rotateX(-Math.PI / 2), foamMat());
    m.position.set(end[0], poolY + 0.07, end[1]); m.renderOrder = 3;
    scene.add(m);
    return { m, t: i / 3 };
  });

  // ---- rocks: small clusters along the banks and a few round the pool ----
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMats = [0x9a9c9e, 0x85878a, 0xa89f8f, 0x74777a].map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
  const rr = rng(2024), rocks = new THREE.Group();
  const addRock = (x, z, s) => {
    const m = new THREE.Mesh(rockGeo, rockMats[Math.floor(rr() * rockMats.length)]);
    m.position.set(x, groundAt(x, z) + s * 0.2, z);
    m.scale.set(s * (0.9 + rr() * 0.6), s * (0.55 + rr() * 0.4), s * (0.9 + rr() * 0.6));
    m.rotation.set(rr() * 3, rr() * 6, rr() * 3);
    rocks.add(m);
  };
  for (let i = 4; i < N - 3; i += 4) {                  // bank rocks, each with a smaller neighbour
    const f = frames[i];
    for (const side of [-1, 1]) {
      if (rr() < 0.4) continue;
      const off = (f.w + 0.6 + rr() * 1.5) * side, s = 0.3 + rr() * 0.55;
      const x = f.x + f.sx * off, z = f.z + f.sz * off;
      addRock(x, z, s);
      if (rr() < 0.6) addRock(x + (rr() - 0.5) * 1.2, z + (rr() - 0.5) * 1.2, s * 0.5);
    }
  }
  const upstream = Math.atan2(-dz, -dx);
  for (let k = 0; k < 9; k++) {                          // pool shore (not where the stream comes in)
    const ang = rr() * Math.PI * 2;
    if (Math.cos(ang - upstream) > 0.75) continue;
    const rad = POOL_R * (0.95 + rr() * 0.25);
    const x = poolX + Math.cos(ang) * rad, z = poolZ + Math.sin(ang) * rad, s = 0.35 + rr() * 0.7;
    addRock(x, z, s);
    if (rr() < 0.5) addRock(x + (rr() - 0.5) * 1.5, z + (rr() - 0.5) * 1.5, s * 0.55);
  }
  scene.add(rocks);

  // ---- mist ----
  const mistTex = softTexture();
  const mist = [];
  const addMist = (cx, cz, y0, spread, n, rise, scale, alpha) => {
    for (let i = 0; i < n; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0, depthWrite: false }));
      sp.renderOrder = 4; scene.add(sp);
      mist.push({ sp, t: i / n, cx, cz, y0, rise, scale, alpha, ox: (Math.random() - 0.5) * spread, oz: (Math.random() - 0.5) * spread });
    }
  };
  const baseY = poolY;
  addMist(end[0], end[1], baseY + 0.8, 9, 16, 9, 11, 0.34);   // big cloud of spray at the foot of the fall
  const top = pts[0];
  addMist(top[0], top[1], groundAt(top[0], top[1]) + 0.6, 3, 4, 3, 4, 0.2);   // a little at the lip

  // ---- splash droplets thrown up where the water lands ----
  const SPL = 70;
  const sPos = new Float32Array(SPL * 3), sVel = new Float32Array(SPL * 3), sLife = new Float32Array(SPL);
  const respawn = i => {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 2.2;
    sPos.set([end[0] + Math.cos(a) * r, poolY + 0.2, end[1] + Math.sin(a) * r], i * 3);
    const sp = 1.5 + Math.random() * 2.2;
    sVel.set([Math.cos(a) * sp * 0.5, 4 + Math.random() * 4.5, Math.sin(a) * sp * 0.5], i * 3);
    sLife[i] = 0.6 + Math.random() * 0.9;
  };
  for (let i = 0; i < SPL; i++) { respawn(i); sLife[i] = Math.random(); }
  const splGeo = new THREE.BufferGeometry();
  splGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  const splash = new THREE.Points(splGeo, new THREE.PointsMaterial({ map: mistTex, size: 1.2, color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
  splash.frustumCulled = false; splash.renderOrder = 5;
  scene.add(splash);

  let time = 0;
  const allStatic = [pool, foam, rocks, splash, ...ripples.map(r => r.m)];
  function update(dt, player) {
    const d = Math.hypot(end[0] - player.x, end[1] - player.z);
    const on = d < 230;
    for (const o of allStatic) o.visible = on;
    for (const m of mist) m.sp.visible = on;
    layers.forEach(l => { l.tex.offset.y -= dt * l.speed; });
    if (!on) return;
    time += dt;
    foam.scale.setScalar(1 + 0.4 * Math.sin(time * 3.2)); foam.material.opacity = 0.5 + 0.2 * Math.sin(time * 3.2);
    for (const r of ripples) {
      r.t = (r.t + dt * 0.28) % 1;
      r.m.scale.setScalar(2 + r.t * (POOL_R - 2.5));
      r.m.material.opacity = (1 - r.t) * 0.45;
    }
    for (const m of mist) {
      m.t = (m.t + dt * 0.22) % 1;
      m.sp.position.set(m.cx + m.ox, m.y0 + m.t * m.rise, m.cz + m.oz);
      m.sp.scale.setScalar(m.scale * (0.5 + m.t * 0.8));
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
  // true when (x,z) is within r metres of the stream or the pool (used to keep trees and rocks off it)
  function near(x, z, r) {
    if (Math.hypot(x - poolX, z - poolZ) < POOL_R + r + 1.5) return true;
    for (const f of frames) if (Math.abs(f.x - x) < r + f.w + 4 && Math.abs(f.z - z) < r + f.w + 4 && Math.hypot(f.x - x, f.z - z) < r + f.w + 3) return true;
    return false;
  }
  return { update, near, top: { x: top[0], z: top[1] }, base: { x: poolX, z: poolZ } };
}
