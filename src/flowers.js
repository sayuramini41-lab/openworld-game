// Draws the flora planned in flowerPlan.js. Only what is near the player is drawn, so it stays cheap on phones.
// Flowers: crossed cards using a 94 KB sprite atlas baked from the downloaded models (scripts/flowers/bake.py).
// Magnolia trees: a small tree built here in code (no model file at all).
import * as THREE from 'three';
import { planFlora } from './flowerPlan.js';

const KINDS = 4;
const SIZE = [1.2, 1.0, 1.0, 1.0];       // card width and height in metres for each kind

function cardGeometry(kind) {
  const w = SIZE[kind] / 2, h = SIZE[kind], u0 = kind / KINDS, u1 = (kind + 1) / KINDS;
  const pos = [], uv = [], nor = [], idx = [];
  for (const a of [0, Math.PI / 2]) {
    const c = Math.cos(a) * w, s = Math.sin(a) * w, b = pos.length / 3;
    pos.push(-c, 0, -s, c, 0, s, c, h, s, -c, h, -s);
    uv.push(u0, 0, u1, 0, u1, 1, u0, 1);
    for (let i = 0; i < 4; i++) nor.push(0, 1, 0);                       // lit like the ground, from both sides
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b, b + 2, b + 1, b, b + 3, b + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

// saucer magnolia: short trunk, spreading branches, large cup-shaped pink and white blossoms on thin leaves
function magnoliaGeometry() {
  let seed = 77;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pos = [], col = [], c = new THREE.Color();
  const tri = (a, b, d, hex) => { c.setHex(hex); for (const p of [a, b, d]) { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); } };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  function limb(a, b, r0, r1) {
    const dir = b.clone().sub(a).normalize(), u = new THREE.Vector3(1, 0, 0).cross(dir).normalize(), v = dir.clone().cross(u);
    const ring = (p, r) => [0, 1, 2, 3, 4].map(i => { const t = i / 5 * Math.PI * 2; return p.clone().addScaledVector(u, Math.cos(t) * r).addScaledVector(v, Math.sin(t) * r); });
    const A = ring(a, r0), B = ring(b, r1);
    for (let i = 0; i < 5; i++) { const j = (i + 1) % 5; tri(A[i], A[j], B[j], 0x6b5444); tri(A[i], B[j], B[i], 0x6b5444); }
  }
  function blossom(p, r, hex) {              // a cup of five petals
    const base = p.clone().add(V(0, -r * 0.4, 0));
    for (let i = 0; i < 5; i++) {
      const t = i / 5 * Math.PI * 2 + p.x * 7, u = t + 1.35;
      tri(base, p.clone().add(V(Math.cos(t) * r, r * 0.55, Math.sin(t) * r)), p.clone().add(V(Math.cos(u) * r, r * 0.45, Math.sin(u) * r)), hex);
    }
  }
  const top = V(0, 1.3, 0);
  limb(V(0, -0.3, 0), top, 0.24, 0.17);
  for (let i = 0; i < 6; i++) {
    const t = i / 6 * Math.PI * 2 + rnd() * 0.5, r = i % 2 ? 0.9 : 1.5;
    const mid = V(Math.cos(t) * r * 0.55, 2.1 + rnd() * 0.5, Math.sin(t) * r * 0.55);
    const end = V(Math.cos(t) * r, 2.8 + rnd() * 1.1 + (i % 2), Math.sin(t) * r);
    limb(top, mid, 0.12, 0.08); limb(mid, end, 0.08, 0.03);
    for (let k = 0; k < 30; k++) {
      const p = (k % 3 ? end : mid).clone().add(V((rnd() - 0.5) * 1.5, (rnd() - 0.35) * 1.0, (rnd() - 0.5) * 1.5));
      if (k % 5 === 4) tri(p, p.clone().add(V(0.35, 0.08, 0.05)), p.clone().add(V(0.12, 0.16, 0.22)), 0x6f9f45);   // leaf
      else blossom(p, 0.22 + rnd() * 0.1, [0xf7b6d2, 0xfbd3e4, 0xe985b4, 0xfff0f5][Math.floor(rnd() * 4)]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));   // all lit from above: blossoms stay bright
  return g;
}

// instances of one geometry: only the `max` items nearest the player, within `range`, are placed
function layer(scene, geo, mat, items, range, max) {
  const im = new THREE.InstancedMesh(geo, mat, max);
  im.count = 0; im.frustumCulled = false;
  scene.add(im);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
  return (px, pz) => {
    const near = [];
    for (const t of items) { const d = (t.x - px) ** 2 + (t.z - pz) ** 2; if (d < range * range) near.push([d, t]); }
    near.sort((a, b) => a[0] - b[0]);
    const n = Math.min(max, near.length);
    for (let i = 0; i < n; i++) {
      const t = near[i][1];
      m.compose(p.set(t.x, t.y - 0.05, t.z), q.setFromAxisAngle(up, t.rot), s.setScalar(t.s));
      im.setMatrixAt(i, m);
    }
    im.count = n; im.instanceMatrix.needsUpdate = true;
  };
}

// returns update(x, z): call every frame with the player position
export function addFlora(scene, groundAt, clear) {
  const plan = planFlora(groundAt, clear);
  const map = new THREE.TextureLoader().load('./textures/flowers.webp');
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const card = new THREE.MeshLambertMaterial({ map, alphaTest: 0.4, emissive: 0x333333, emissiveMap: map });
  const layers = [];
  for (let k = 0; k < KINDS; k++) layers.push(layer(scene, cardGeometry(k), card, plan.flowers.filter(f => f.kind === k), 75, 350));
  const bark = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, emissive: 0x241820 });
  layers.push(layer(scene, magnoliaGeometry(), bark, plan.trees, 220, 90));
  let lx = 1e9, lz = 1e9;
  const update = (x, z) => {
    if (Math.hypot(x - lx, z - lz) < 4) return;
    lx = x; lz = z;
    for (const f of layers) f(x, z);
  };
  update.plan = plan;
  return update;
}
