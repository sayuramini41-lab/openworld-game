// Eagle form: a small animated eagle the player turns into (power from the eagle statue in the Monkey Temple).
// public/models/eagle_fly.glb is the uploaded animated eagle, shrunk to 3.8k tris and a 512px texture (3.3 MB -> 0.6 MB).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const EAGLE_LEN = 1.5;                          // head-to-tail length in world units (the hero is ~1.8 tall): the eagle is small
const CENTER = [-34.0, 158.2, -11.1], BODY = 190;      // bind-pose centre and head-to-tail length (model z axis) of the model
// model axes -> game axes: the eagle's head points to model +z, its back to model +x and its wings run along model y
// (checked on a phone: with the old guess the eagle flew sideways). If the eagle ever flies backwards or sideways again,
// change this matrix (rows = game X, Y, Z in terms of model x, y, z).
const ORIENT = new THREE.Matrix4().set(0, -1, 0, 0,   1, 0, 0, 0,   0, 0, 1, 0,   0, 0, 0, 1);

const puffGeo = new THREE.IcosahedronGeometry(0.16, 0);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export async function loadEagle(scene) {
  const gltf = await new GLTFLoader().loadAsync('./models/eagle_fly.glb');
  const model = gltf.scene;
  model.traverse(o => {
    if (!(o.isMesh || o.isSkinnedMesh)) return;
    o.frustumCulled = false;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x1c1c1c, side: THREE.DoubleSide });
  });
  const pivot = new THREE.Group();
  pivot.position.set(-CENTER[0], -CENTER[1], -CENTER[2]);
  pivot.add(model);
  const orient = new THREE.Group();
  orient.matrixAutoUpdate = false;
  const s = EAGLE_LEN / BODY;
  orient.matrix.copy(ORIENT).multiply(new THREE.Matrix4().makeScale(s, s, s));
  orient.add(pivot);
  const tilt = new THREE.Group();
  tilt.add(orient);
  const group = new THREE.Group();
  group.add(tilt);
  group.visible = false;
  scene.add(group);

  const mixer = new THREE.AnimationMixer(model);
  const clip = gltf.animations[0];
  const action = clip ? mixer.clipAction(clip) : null;
  if (action) action.play();

  const puffs = [];   // transformation smoke / feathers
  let pop = 1, pitch = 0, bank = 0, prevFace = 0;

  return {
    group,
    show(v) { group.visible = v; if (v) pop = 0; },
    burst(x, y, z, color = 0xfff2c0) {
      for (let i = 0; i < 16; i++) {
        const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false });
        const m = new THREE.Mesh(puffGeo, mat);
        m.position.set(x, y, z);
        scene.add(m);
        const a = Math.random() * 6.283, up = Math.random() * 3 + 1, v = 1.5 + Math.random() * 2.5;
        puffs.push({ m, vx: Math.cos(a) * v, vy: up, vz: Math.sin(a) * v, life: 0.7 + Math.random() * 0.3, max: 1 });
      }
    },
    // st: { x, y, z, face, vy, flying }
    update(dt, st) {
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.life -= dt;
        p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
        p.vx *= 0.94; p.vz *= 0.94; p.vy *= 0.95;
        p.m.material.opacity = Math.max(0, p.life);
        p.m.scale.setScalar(1 + (1 - p.life) * 2);
        if (p.life <= 0) { scene.remove(p.m); p.m.material.dispose(); puffs.splice(i, 1); }
      }
      if (!group.visible) return;
      pop = Math.min(1, pop + dt * 3);
      const k = 0.3 + 0.7 * (1 - Math.pow(1 - pop, 3));
      group.scale.setScalar(k);
      group.position.set(st.x, st.y + EAGLE_LEN * 0.32, st.z);
      group.rotation.y = st.face;
      const turn = dt > 0 ? wrap(st.face - prevFace) / dt : 0;
      prevFace = st.face;
      const pitchT = st.flying ? Math.max(-0.5, Math.min(0.5, -st.vy * 0.06)) : 0;
      const bankT = st.flying ? Math.max(-0.5, Math.min(0.5, -turn * 0.12)) : 0;
      pitch += (pitchT - pitch) * Math.min(1, dt * 6);
      bank += (bankT - bank) * Math.min(1, dt * 6);
      tilt.rotation.x = pitch;
      tilt.rotation.z = bank;
      if (action) action.timeScale = st.flying ? 1.6 : 0.35;
      mixer.update(dt);
    }
  };
}
