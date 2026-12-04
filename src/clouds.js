// Drifting clouds. Uses the 3D model public/models/cloud.glb (simplified for mobile); if it can't be
// loaded, falls back to soft sprite puffs. Clouds drift with the wind and wrap around the player, so
// there is always cloud overhead and near the horizon, and they fade in/out at the edges.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const R = 260;                       // half-size of the cloud field around the player
const WIND = new THREE.Vector2(3.2, 1.1);   // metres per second

function puffTexture(seed) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  let s = seed;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 7; i++) {      // a few overlapping blobs make a lumpy, cotton-like puff
    const x = 64 + (r() - 0.5) * 44, y = 60 + (r() - 0.5) * 26, rad = 24 + r() * 22;
    const gr = g.createRadialGradient(x, y, rad * 0.1, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.95)');
    gr.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  }
  g.globalCompositeOperation = 'source-atop';   // soft grey-blue underside so clouds have some volume
  const sh = g.createLinearGradient(0, 40, 0, 120);
  sh.addColorStop(0, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(150,170,200,0.55)');
  g.fillStyle = sh; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function buildSpriteClouds(root, count = 26) {
  const textures = [puffTexture(11), puffTexture(23), puffTexture(37)];
  let s = 90210;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const clouds = [];

  for (let i = 0; i < count; i++) {
    const g = new THREE.Group();
    const mat = new THREE.SpriteMaterial({
      map: textures[i % textures.length], transparent: true, depthWrite: false, fog: false, opacity: 0.9,
    });
    const size = 14 + r() * 20;   // smaller clouds (was 28-68)
    const puffs = 5 + Math.floor(r() * 5);
    for (let k = 0; k < puffs; k++) {
      const sp = new THREE.Sprite(mat);
      const f = 1 - Math.abs(k / (puffs - 1) - 0.5) * 1.1;   // bigger puffs in the middle of the cloud
      const w = size * (0.6 + 0.6 * f) * (0.8 + r() * 0.4);
      sp.scale.set(w, w * 0.55, 1);
      sp.position.set((k / (puffs - 1) - 0.5) * size * 1.7, (r() - 0.3) * size * 0.18, (r() - 0.5) * size * 0.5);
      g.add(sp);
    }
    g.position.set((r() * 2 - 1) * R, 62 + r() * 38, (r() * 2 - 1) * R);
    g.userData = { mat, speed: 0.7 + r() * 0.7, base: 0.75 + r() * 0.2 };
    root.add(g);
    clouds.push(g);
  }

  return clouds;
}

// ---- GLB clouds ----
const GLB_COUNT = 12;            // each cloud is ~15k vertices, so keep the number modest for phones
const GLB_WIDTH = [20, 42];      // metres, longest side of a cloud
const GLB_OPACITY = 0.8;

function buildGlbClouds(root, gltf) {
  const src = gltf.scene;
  const box = new THREE.Box3().setFromObject(src);
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  const model = new THREE.Group();            // centred copy of the model
  src.position.sub(centre);
  model.add(src);

  let s = 4711;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const clouds = [];
  for (let i = 0; i < GLB_COUNT; i++) {
    const g = new THREE.Group();
    const inner = model.clone(true);
    const mats = [];
    inner.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material.clone();           // own material per cloud so each can fade on its own
      m.transparent = true; m.depthWrite = false; m.fog = false; m.side = THREE.DoubleSide;
      m.roughness = 1; m.metalness = 0;
      m.color.setScalar(0.9);
      o.material = m; mats.push(m);
      o.frustumCulled = false;
    });
    const w = GLB_WIDTH[0] + r() * (GLB_WIDTH[1] - GLB_WIDTH[0]);
    const k = w / longest;
    inner.scale.set(k, k * (0.75 + r() * 0.25), k);
    inner.rotation.y = r() * Math.PI * 2;
    g.add(inner);
    g.position.set((r() * 2 - 1) * R, 62 + r() * 38, (r() * 2 - 1) * R);
    g.userData = { speed: 0.7 + r() * 0.7, base: GLB_OPACITY * (0.85 + r() * 0.15), setOpacity(v) { for (const m of mats) m.opacity = v; } };
    root.add(g);
    clouds.push(g);
  }
  return clouds;
}

export function addClouds(scene) {
  const root = new THREE.Group();
  scene.add(root);
  let clouds = [];
  new GLTFLoader().loadAsync('./models/cloud.glb')
    .then(gltf => { clouds = buildGlbClouds(root, gltf); })
    .catch(() => { clouds = buildSpriteClouds(root); });   // model missing -> sprite clouds

  return {
    update(dt, px, pz) {
      for (const c of clouds) {
        const sp = c.userData.speed;
        c.position.x += WIND.x * sp * dt;
        c.position.z += WIND.y * sp * dt;
        // wrap into [-R, R] around the player
        let dx = c.position.x - px, dz = c.position.z - pz;
        if (dx > R) c.position.x -= 2 * R; else if (dx < -R) c.position.x += 2 * R;
        if (dz > R) c.position.z -= 2 * R; else if (dz < -R) c.position.z += 2 * R;
        dx = c.position.x - px; dz = c.position.z - pz;
        const edge = Math.max(Math.abs(dx), Math.abs(dz));
        const v = c.userData.base * Math.min(1, Math.max(0, (R - edge) / (R * 0.3)));
        if (c.userData.setOpacity) c.userData.setOpacity(v); else c.userData.mat.opacity = v;
        c.visible = v > 0.01;
      }
    },
  };
}
