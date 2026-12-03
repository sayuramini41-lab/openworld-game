// One waterfall: a stream of animated water running down the steepest slope of a hill in Heartland,
// ending in a small pool with foam and drifting mist. Everything is built from the rendered ground height.
import * as THREE from 'three';

export const WATERFALL_START = { x: -96, z: -120 };   // top of the fall (a hill about 27 m high)

function streakTexture(seed) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(70,160,225,0.85)'; g.fillRect(0, 0, 64, 256);
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) {                     // long white streaks = falling water
    const x = r() * 64, w = 1 + r() * 4, y = r() * 256, h = 30 + r() * 120;
    g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.5})`;
    g.fillRect(x, y, w, h);
    if (y + h > 256) g.fillRect(x, y - 256, w, h);   // wrap so the texture tiles
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function addWaterfall(scene, groundAt, start = WATERFALL_START) {
  // ---- path: follow the steepest descent from the start, then smooth it ----
  const grad = (x, z) => {
    const e = 1.2;
    return [(groundAt(x + e, z) - groundAt(x - e, z)) / (2 * e), (groundAt(x, z + e) - groundAt(x, z - e)) / (2 * e)];
  };
  let px = start.x, pz = start.z;
  const raw = [[px, pz]];
  for (let i = 0; i < 90; i++) {
    const [gx, gz] = grad(px, pz), m = Math.hypot(gx, gz);
    if ((m < 0.3 && i > 12) || groundAt(px, pz) < 0.8) break;
    const d = m > 0.01 ? m : 1;
    px -= (gx / d) * 0.8; pz -= (gz / d) * 0.8;
    raw.push([px, pz]);
  }
  const pts = raw.map((p, i) => {                       // moving average keeps the stream from zig-zagging
    let sx = 0, sz = 0, n = 0;
    for (let k = -3; k <= 3; k++) { const q = raw[Math.min(raw.length - 1, Math.max(0, i + k))]; sx += q[0]; sz += q[1]; n++; }
    return [sx / n, sz / n];
  });
  const N = pts.length;

  // ---- ribbon ----
  const LIFT = 0.28;
  const pos = new Float32Array(N * 2 * 3), uv = new Float32Array(N * 2 * 2), idx = [];
  let dist = 0;
  for (let i = 0; i < N; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const w = (2.0 + 1.2 * (i / N)) / 2;                // a little wider toward the bottom
    const sx = -tz, sz = tx;
    if (i > 0) dist += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const L = [pts[i][0] - sx * w, pts[i][1] - sz * w], R = [pts[i][0] + sx * w, pts[i][1] + sz * w];
    pos.set([L[0], groundAt(L[0], L[1]) + LIFT, L[1], R[0], groundAt(R[0], R[1]) + LIFT, R[1]], i * 6);
    uv.set([0, dist / 5, 1, dist / 5], i * 4);
    if (i < N - 1) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const layers = [[3, 1.1, 0xcfeaff, 0.88, 0], [7, 1.9, 0xffffff, 0.45, 0.08]].map(([seed, speed, color, opacity, up]) => {
    const tex = streakTexture(seed * 1311);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = up; mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { tex, speed };
  });

  // ---- pool at the bottom (fills the lowest ground around it) ----
  const end = pts[N - 1], prev = pts[Math.max(0, N - 4)];
  let dx = end[0] - prev[0], dz = end[1] - prev[1]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
  const poolX = end[0] + dx * 2.5, poolZ = end[1] + dz * 2.5, POOL_R = 4.2;
  let low = Infinity;
  for (let k = 0; k < 12; k++) low = Math.min(low, groundAt(poolX + Math.cos(k * 0.5236) * POOL_R * 0.85, poolZ + Math.sin(k * 0.5236) * POOL_R * 0.85));
  const poolY = Math.min(low, groundAt(poolX, poolZ)) + 0.18;
  const pool = new THREE.Mesh(new THREE.CircleGeometry(POOL_R, 28).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x3aa8e8, transparent: true, opacity: 0.82, depthWrite: false }));
  pool.position.set(poolX, poolY, poolZ); pool.renderOrder = 1;
  const foam = new THREE.Mesh(new THREE.RingGeometry(0.4, 1.0, 24).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
  foam.position.set(end[0], poolY + 0.05, end[1]); foam.renderOrder = 3;
  scene.add(pool, foam);

  // ---- mist ----
  const mistTex = softTexture();
  const mist = [];
  for (let i = 0; i < 7; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, transparent: true, opacity: 0, depthWrite: false }));
    sp.renderOrder = 4; scene.add(sp);
    mist.push({ sp, t: i / 7, ox: (Math.random() - 0.5) * 3, oz: (Math.random() - 0.5) * 3 });
  }

  const top = pts[0], baseY = groundAt(end[0], end[1]);
  let time = 0;
  function update(dt, player) {
    const d = Math.hypot(end[0] - player.x, end[1] - player.z);
    const on = d < 230;
    pool.visible = foam.visible = on;
    for (const m of mist) m.sp.visible = on;
    layers.forEach(l => { l.tex.offset.y -= dt * l.speed; });
    if (!on) return;
    time += dt;
    foam.scale.setScalar(1 + 0.5 * Math.sin(time * 3.2)); foam.material.opacity = 0.5 + 0.2 * Math.sin(time * 3.2);
    for (const m of mist) {
      m.t = (m.t + dt * 0.25) % 1;
      m.sp.position.set(end[0] + m.ox, baseY + 0.8 + m.t * 4.5, end[1] + m.oz);
      m.sp.scale.setScalar(3 + m.t * 4);
      m.sp.material.opacity = Math.sin(m.t * Math.PI) * 0.32;
    }
  }
  // true when (x,z) is within r metres of the stream or the pool (used to keep trees and rocks off it)
  function near(x, z, r) {
    if (Math.hypot(x - poolX, z - poolZ) < POOL_R + r) return true;
    for (const p of pts) if (Math.abs(p[0] - x) < r + 2 && Math.abs(p[1] - z) < r + 2 && Math.hypot(p[0] - x, p[1] - z) < r + 1.5) return true;
    return false;
  }
  return { update, near, top: { x: top[0], z: top[1] }, base: { x: poolX, z: poolZ } };
}
