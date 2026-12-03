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
export async function addPineClumps(scene, count = 10) {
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
