// Wardrobe: lets the player change the hero's clothes (DEFAULT / AKATSUKI / JAPANESE / MILITARY).
//
// The outfit GLBs are plain static meshes (no skeleton). To make them move with the hero (walk, run, punch, kick...)
// every outfit vertex copies the bone weights of the nearest vertex of the hero's own body / clothes and the outfit
// becomes a SkinnedMesh on the hero's skeleton:
//   1. put the hero skeleton in the pose the outfit was modelled in (arms down / A-pose / T-pose),
//   2. fit the outfit to the hero (scale + offset),
//   3. nearest-vertex skin weights, smoothed over the outfit's surface so the cloth does not tear,
//   4. bind to a skeleton whose inverse matrices are taken from that pose, then put the hero back as it was.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

// s = scale (the files are in cm or m), d = offset in hero space, arm = angle of the arms from straight down in the
// outfit's pose (null = same as the hero), hide = hero parts that the outfit replaces, skip = outfit meshes not used.
export const OUTFITS = [
  { id: 'default', name: 'DEFAULT', icon: '\u{1F9CD}' },
  { id: 'akatsuki', name: 'AKATSUKI COAT', icon: '\u2601\uFE0F', file: 'akatsuki.glb', s: 1.515, d: [0, -0.03, 0], arm: 20, hide: ['Outfit_Top', 'Outfit_Bottom', 'Outfit_Footwear'] },
  { id: 'japanese', name: 'JAPANESE', icon: '\u{1F38C}', file: 'japanese.glb', s: 0.0106, d: [0, 0, 0], arm: null, hide: ['Outfit_Top', 'Outfit_Bottom'] },
  { id: 'military', name: 'MILITARY', icon: '\u{1FA96}', file: 'military.glb', s: 0.0106, d: [0.489, 0, -0.098], arm: 90, hide: ['Outfit_Top', 'Outfit_Bottom', 'Outfit_Footwear', 'Hair', 'Glasses'], skip: /^(Eyes|Eyelashes)/ },
];
const SOURCE_PARTS = new Set(['Skin', 'Body', 'Outfit_Top', 'Outfit_Bottom', 'Outfit_Footwear']);   // where the weights come from
const SMOOTH_PASSES = 3;

const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

// rotate `bone` so that the direction to `child` points along dirWorld
function aim(bone, child, dirWorld) {
  bone.updateWorldMatrix(true, false); child.updateWorldMatrix(true, false);
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _b.sub(_a).normalize();
  _q.setFromUnitVectors(_b, dirWorld);
  bone.getWorldQuaternion(_q2); _q.multiply(_q2);
  bone.parent.getWorldQuaternion(_q2).invert(); _q.premultiply(_q2);
  bone.quaternion.copy(_q);
  bone.updateMatrixWorld(true);
}

const GET = ['getX', 'getY', 'getZ', 'getW'];
const comp = (attr, i, k) => attr[GET[k]](i);
// copy of an attribute as plain floats (the optimised GLBs use quantised / normalised attributes)
function floats(attr, n) {
  const out = new Float32Array(attr.count * n);
  for (let i = 0; i < attr.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = comp(attr, i, k);
  return new THREE.BufferAttribute(out, n);
}

export function createWardrobe(rig, { remember = true } = {}) {   // remember: false for friends in co-op
  const hero = rig.model.parent, model = rig.model, bones = rig.bones;
  const heroMeshes = []; model.traverse(o => { if (o.isSkinnedMesh) heroMeshes.push(o); });
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const cache = {};            // id -> { group, meshes }
  let current = 'default', token = 0;

  // Run fn with the hero in the pose of the outfit (bind pose + arm angle), then restore whatever the hero was doing.
  function inOutfitPose(armDeg, fn) {
    const saved = rig.bindPose.map(e => ({ e, p: e.bone.position.clone(), q: e.bone.quaternion.clone(), s: e.bone.scale.clone() }));
    const mp = model.position.clone(), mq = model.quaternion.clone();
    model.position.set(0, 0, 0); model.quaternion.identity();
    for (const { bone, p, q, s } of rig.bindPose) { bone.position.copy(p); bone.quaternion.copy(q); bone.scale.copy(s); }
    hero.updateWorldMatrix(true, true);
    if (armDeg != null) {
      const phi = armDeg * Math.PI / 180;
      for (const side of ['Left', 'Right']) {
        const A = bones[side + 'Arm'], F = bones[side + 'ForeArm'], H = bones[side + 'Hand'];
        if (!A || !F || !H) continue;
        hero.updateWorldMatrix(true, true);
        const sx = Math.sign(hero.worldToLocal(F.getWorldPosition(_v)).x - hero.worldToLocal(A.getWorldPosition(_a)).x) || (side === 'Left' ? 1 : -1);
        const dir = new THREE.Vector3(sx * Math.sin(phi), -Math.cos(phi), 0).transformDirection(hero.matrixWorld);
        aim(A, F, dir); aim(F, H, dir);
      }
    }
    hero.updateWorldMatrix(true, true);
    try { return fn(); }
    finally {
      for (const { e, p, q, s } of saved) { e.bone.position.copy(p); e.bone.quaternion.copy(q); e.bone.scale.copy(s); }
      model.position.copy(mp); model.quaternion.copy(mq);
      hero.updateWorldMatrix(true, true);
    }
  }

  // hero vertices (in hero space, current pose) with their bone indices / weights, in a spatial hash
  function heroSources() {
    const inv = new THREE.Matrix4().copy(hero.matrixWorld).invert(), m = new THREE.Matrix4();
    const pos = [], idx = [], wt = [];
    for (const mesh of heroMeshes) {
      if (!SOURCE_PARTS.has(mesh.userData.part)) continue;
      const g = mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
      m.multiplyMatrices(inv, mesh.matrixWorld);
      for (let i = 0; i < g.attributes.position.count; i++) {
        _v.fromBufferAttribute(g.attributes.position, i);
        mesh.applyBoneTransform(i, _v); _v.applyMatrix4(m);
        pos.push(_v.x, _v.y, _v.z);
        for (let k = 0; k < 4; k++) { idx.push(comp(si, i, k)); wt.push(comp(sw, i, k)); }
      }
    }
    const CELL = 0.06, grid = new Map(), key = (x, y, z) => (x + 1024) * 4194304 + (y + 1024) * 2048 + (z + 1024);   // unique per cell (|cell| < 1024)
    for (let i = 0; i < pos.length / 3; i++) {
      const k = key(Math.floor(pos[i * 3] / CELL), Math.floor(pos[i * 3 + 1] / CELL), Math.floor(pos[i * 3 + 2] / CELL));
      (grid.get(k) || grid.set(k, []).get(k)).push(i);
    }
    return { pos, idx, wt, nearest(x, y, z) {
      const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
      let best = -1, bd = Infinity, found = -1;
      for (let r = 0; r <= 10; r++) {
        if (found >= 0 && r > found + 1) break;                     // one more ring after the first hit makes the answer exact
        for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
          if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;   // only the new shell
          const list = grid.get(key(cx + dx, cy + dy, cz + dz)); if (!list) continue;
          for (const i of list) { const d = (pos[i * 3] - x) ** 2 + (pos[i * 3 + 1] - y) ** 2 + (pos[i * 3 + 2] - z) ** 2; if (d < bd) { bd = d; best = i; if (found < 0) found = r; } }
        }
      }
      return best;
    } };
  }

  // nearest-vertex weights -> smoothed over the surface -> top 4 (written into skinIndex / skinWeight)
  function skinGeometry(geo, src) {
    const P = geo.attributes.position, n = P.count, index = geo.index.array;
    const weld = new Map(), wid = new Int32Array(n);      // vertices on a UV seam share one weight set
    let nw = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.round(P.getX(i) * 4000) + ',' + Math.round(P.getY(i) * 4000) + ',' + Math.round(P.getZ(i) * 4000);
      let id = weld.get(k); if (id === undefined) { id = nw++; weld.set(k, id); }
      wid[i] = id;
    }
    let W = new Array(nw);
    for (let i = 0; i < n; i++) {
      if (W[wid[i]]) continue;
      const j = src.nearest(P.getX(i), P.getY(i), P.getZ(i)), m = new Map();
      if (j >= 0) for (let k = 0; k < 4; k++) if (src.wt[j * 4 + k] > 0) m.set(src.idx[j * 4 + k], src.wt[j * 4 + k]);
      W[wid[i]] = m;
    }
    const nb = Array.from({ length: nw }, () => new Set());
    for (let t = 0; t < index.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = wid[index[t + k]], b = wid[index[t + (k + 1) % 3]];
      if (a !== b) { nb[a].add(b); nb[b].add(a); }
    }
    for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
      const N = new Array(nw);
      for (let v = 0; v < nw; v++) {
        const acc = new Map(), ns = nb[v];
        for (const [b, w] of W[v]) acc.set(b, w * 0.5);
        if (ns.size) { const f = 0.5 / ns.size; for (const u of ns) for (const [b, w] of W[u]) acc.set(b, (acc.get(b) || 0) + w * f); }
        N[v] = acc;
      }
      W = N;
    }
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const top = [...W[wid[i]]].sort((p, q) => q[1] - p[1]).slice(0, 4);
      let sum = 0; for (const [, w] of top) sum += w;
      top.forEach(([b, w], k) => { si[i * 4 + k] = b; sw[i * 4 + k] = sum > 0 ? w / sum : (k === 0 ? 1 : 0); });
    }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  }

  async function build(o) {
    const gltf = await loader.loadAsync('./models/clothes/' + o.file);
    const root = gltf.scene; root.updateMatrixWorld(true);
    const fit = new THREE.Matrix4().compose(new THREE.Vector3(...o.d), new THREE.Quaternion(), new THREE.Vector3(o.s, o.s, o.s));
    const group = new THREE.Group(), meshes = [];
    const parts = [];
    root.traverse(m => { if (m.isMesh && !(o.skip && o.skip.test(m.name))) parts.push(m); });
    inOutfitPose(o.arm, () => {
      const src = heroSources(), skeleton = new THREE.Skeleton(rig.skeleton.bones);
      hero.add(group); group.updateMatrixWorld(true);
      for (const m of parts) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', floats(m.geometry.attributes.position, 3));
        if (m.geometry.attributes.normal) g.setAttribute('normal', floats(m.geometry.attributes.normal, 3));
        if (m.geometry.attributes.uv) g.setAttribute('uv', floats(m.geometry.attributes.uv, 2));
        g.setIndex(new THREE.BufferAttribute(Uint32Array.from(m.geometry.index.array), 1));
        g.applyMatrix4(m.matrixWorld).applyMatrix4(fit);
        skinGeometry(g, src);
        const om = m.material;
        const mat = new THREE.MeshLambertMaterial({ map: om.map || null, color: om.map ? 0xffffff : om.color, emissive: 0x181818, side: THREE.DoubleSide, transparent: om.transparent, opacity: om.opacity, alphaTest: om.alphaTest || 0 });
        const sm = new THREE.SkinnedMesh(g, mat);
        sm.name = m.name; sm.frustumCulled = false;
        group.add(sm); sm.updateMatrixWorld(true);
        sm.bind(skeleton, sm.matrixWorld.clone());
        meshes.push(sm);
      }
    });
    group.visible = false;
    return { group, meshes };
  }

  function show(id) {
    const o = OUTFITS.find(x => x.id === id) || OUTFITS[0];
    for (const k in cache) cache[k].group.visible = k === o.id;
    const hidden = new Set(o.hide || []);
    for (const m of heroMeshes) m.visible = !hidden.has(m.userData.part);
    current = o.id;
    if (remember) try { localStorage.setItem('owg_outfit', o.id); } catch (e) { /* private mode */ }
  }

  async function wear(id) {
    const my = ++token, o = OUTFITS.find(x => x.id === id) || OUTFITS[0];
    if (o.file && !cache[o.id]) {
      const built = await build(o);
      if (my !== token) { hero.remove(built.group); return current; }   // the player picked something else meanwhile
      cache[o.id] = built;
    }
    show(o.id);
    return current;
  }

  return { outfits: OUTFITS, wear, get current() { return current; } };
}
