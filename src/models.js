// Loads the optimized GLB models (coconut palm + pine forest clump) and
// swaps them into the scene. Falls back silently to the low-poly shapes if loading fails.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { REGIONS, heightAt, biomeAt } from './world.js';

const loader = new GLTFLoader();
const load = f => new Promise((res, rej) => loader.load('./models/' + f, g => res(g.scene), undefined, rej));

// cheap Lambert material (mobile friendly) from the GLB's PBR material
function lambert(m) {
  return new THREE.MeshLambertMaterial({
    map: m.map || null,
    color: m.map ? 0xffffff : m.color,
    alphaTest: m.alphaTest || 0,
    side: m.side
  });
}

// flatten a loaded scene into [{geo, mat}] with world transforms baked in
function parts(root) {
  root.updateMatrixWorld(true);
  const out = [];
  root.traverse(o => {
    if (o.isMesh) out.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), mat: lambert(o.material) });
  });
  return out;
}

const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();

// Replace procedural palms with real coconut palm model (instanced)
export async function useRealPalms(scene, palmList, oldMeshes) {
  const root = await load('coconut_palm.glb');
  oldMeshes.forEach(m => { scene.remove(m); m.dispose?.(); });
  const n = palmList.length;
  parts(root).forEach(p => {
    const im = new THREE.InstancedMesh(p.geo, p.mat, Math.max(1, n));
    palmList.forEach((t, i) => {
      const lean = Math.sin(i * 12.9898) * 0.12;
      E.set(lean, t.rot, lean * 0.7, 'YXZ'); Q.setFromEuler(E);
      P.set(t.x, t.y - 0.1, t.z);
      S.setScalar(t.s * 0.75); // model is 8m tall -> ~6m * scale
      Mx.compose(P, Q, S);
      im.setMatrixAt(i, Mx);
    });
    im.count = n; im.instanceMatrix.needsUpdate = true;
    scene.add(im);
  });
}

// Add a few pine-forest clumps inside the forest region (Greenvale)
export async function addPineClumps(scene, count = 10, avoid = []) {
  const root = await load('pine_forest.glb');
  const forest = REGIONS.findIndex(r => r.id === 'forest');
  const ps = parts(root);
  let seed = 4242;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const placed = [];
  const SC = 0.55; // clump ~28m wide, ~5.5m tall
  for (let tries = 0; tries < 4000 && placed.length < count; tries++) {
    const r = REGIONS[forest];
    const x = r.cx + (rnd() * 2 - 1) * r.R, z = r.cz + (rnd() * 2 - 1) * r.R;
    if (biomeAt(x, z) !== forest) continue;
    if (avoid.some(s => Math.hypot(s.x - x, s.z - z) < 40)) continue;
    const h = heightAt(x, z);
    if (h < 3) continue;
    // reject steep spots so the clump doesn't float
    const hs = [heightAt(x + 12, z), heightAt(x - 12, z), heightAt(x, z + 12), heightAt(x, z - 12)];
    if (Math.max(...hs) - Math.min(...hs) > 5) continue;
    if (placed.some(p => Math.hypot(p.x - x, p.z - z) < 45)) continue;
    placed.push({ x, z, y: Math.min(h, ...hs) - 0.8 });
  }
  placed.forEach((p, i) => {
    const g = new THREE.Group();
    ps.forEach(pt => g.add(new THREE.Mesh(pt.geo, pt.mat)));
    g.position.set(p.x, p.y, p.z);
    g.rotation.y = i * 2.1;
    g.scale.setScalar(SC);
    scene.add(g);
  });
}

// ---------- Real tree (mango/jasmine, ~1k tris) replacing the cone "pine" trees ----------
// LOD: trees near the player use the real model, far ones keep the cheap cone shape.
// This keeps the triangle count low enough for phones.
const treeMat = m => new THREE.MeshLambertMaterial({
  map: m.map || null,
  color: m.map ? 0xffffff : m.color,
  alphaTest: m.map && (m.transparent || m.alphaTest) ? 0.45 : 0,
  side: THREE.DoubleSide,
  emissive: 0x1d2b1d // lifts the shaded undersides of the leaves
});

export async function useRealTrees(scene, list, coneMeshes, opts = {}) {
  const NEAR = opts.near ?? 120, HEIGHT = opts.height ?? 4.2, MAXN = opts.max ?? 300;
  const root = await load('mango_tree.glb');
  root.updateMatrixWorld(true);
  const ps = [];
  root.traverse(o => { if (o.isMesh) ps.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), mat: treeMat(o.material) }); });
  const real = ps.map(p => {
    const im = new THREE.InstancedMesh(p.geo, p.mat, MAXN);
    im.count = 0; im.frustumCulled = false;
    scene.add(im);
    return im;
  });
  // trees that have just been chopped: a few extra instances that topple over, then vanish
  const FALL_MAX = 12, FALL_T = 0.9, LIE_T = 0.6;
  const fallIM = ps.map(p => {
    const im = new THREE.InstancedMesh(p.geo, p.mat, FALL_MAX);
    im.count = 0; im.frustumCulled = false;
    scene.add(im);
    return im;
  });
  const falling = [];
  const tint = new THREE.Color(), tgt = new THREE.Color(), white = new THREE.Color(0xffffff);
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const cm = new THREE.Matrix4(), rq = new THREE.Quaternion(), re = new THREE.Euler(), rp = new THREE.Vector3(), rs = new THREE.Vector3();
  let lx = 1e9, lz = 1e9;

  function update(px, pz, force = false) {
    if (!force && Math.hypot(px - lx, pz - lz) < 3) return;
    lx = px; lz = pz;
    // pick the nearest trees (up to MAXN)
    const near = [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i], d = Math.hypot(t.x - px, t.z - pz);
      if (d < NEAR && !t.cut) near.push([d, i]);
    }
    near.sort((a, b) => a[0] - b[0]);
    if (near.length > MAXN) near.length = MAXN;
    const isNear = new Uint8Array(list.length);
    near.forEach(([, i], k) => {
      isNear[i] = 1;
      const t = list[i];
      re.set(0, t.rot, 0); rq.setFromEuler(re);
      rp.set(t.x, t.y - 0.15 * t.s, t.z);
      rs.setScalar(HEIGHT * t.s);
      cm.compose(rp, rq, rs);
      tint.copy(white).lerp(tgt.setHex(t.col), 0.3);
      real.forEach(im => { im.setMatrixAt(k, cm); im.setColorAt(k, tint); });
    });
    real.forEach(im => {
      im.count = near.length;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
    // hide cones that are replaced by a real tree, restore the rest
    const T0 = new THREE.Matrix4();
    for (let i = 0; i < list.length; i++) {
      if (isNear[i] || list[i].cut) {
        coneMeshes.forEach(m => m.setMatrixAt(i, ZERO));
      } else {
        const t = list[i];
        re.set(0, t.rot, 0); rq.setFromEuler(re);
        rp.set(t.x, t.y, t.z); rs.setScalar(t.s);
        T0.compose(rp, rq, rs);
        coneMeshes.forEach(m => m.setMatrixAt(i, T0));
      }
    }
    coneMeshes.forEach(m => { m.instanceMatrix.needsUpdate = true; });
  }


  // Warm-up: the first time a real tree is drawn the phone has to compile the shader, upload the textures and the
  // mesh buffers, which froze the screen for a moment right when the player walked up to a tree. Do all of that once,
  // up front (while the home screen is showing), by drawing one invisible instance, then switch to the real LOD.
  update.warm = (renderer, camera, done) => {
    real.forEach(im => { im.setMatrixAt(0, ZERO); im.count = 1; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; });
    fallIM.forEach(im => { im.setMatrixAt(0, ZERO); im.count = 1; im.instanceMatrix.needsUpdate = true; });
    ps.forEach(p => { if (p.mat.map) renderer.initTexture(p.mat.map); });
    renderer.compile(scene, camera);
    let n = 0;
    const step = () => { if (++n < 3) requestAnimationFrame(step); else { fallIM.forEach(im => { im.count = 0; }); done && done(); } };
    requestAnimationFrame(step);
  };

  // chop a tree: it topples away from (fx, fz) (unit vector, the way the blade is swinging)
  update.fell = (t, fx, fz) => {
    if (t.cut) return;
    t.cut = true;
    if (falling.length >= FALL_MAX) falling.shift();
    falling.push({ t, fx, fz, k: 0 });
    update(lx, lz, true);
  };
  const fq = new THREE.Quaternion(), fq2 = new THREE.Quaternion(), ax = new THREE.Vector3();
  update.tick = dt => {
    for (let n = falling.length - 1; n >= 0; n--) {
      falling[n].k += dt;
      if (falling[n].k > FALL_T + LIE_T) falling.splice(n, 1);
    }
    falling.forEach(({ t, fx, fz, k }, n) => {
      const u = Math.min(1, k / FALL_T), ang = (Math.PI / 2) * u * u; // slow start, then it drops
      ax.set(fz, 0, -fx);                                  // horizontal axis: tips the crown towards (fx, fz)
      fq.setFromAxisAngle(ax, ang);
      fq2.setFromEuler(re.set(0, t.rot, 0));
      fq.multiply(fq2);
      rp.set(t.x, t.y - 0.15 * t.s, t.z);
      rs.setScalar(HEIGHT * t.s);
      cm.compose(rp, fq, rs);
      tint.copy(white).lerp(tgt.setHex(t.col), 0.3);
      fallIM.forEach(im => { im.setMatrixAt(n, cm); im.setColorAt(n, tint); });
    });
    fallIM.forEach(im => {
      im.count = falling.length;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
  };
  return update;
}