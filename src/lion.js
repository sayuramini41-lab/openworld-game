// Lion form: the animal the player turns into (power from the lion statue in the cave behind the waterfall).
// public/models/lion.glb is the downloaded lion, shrunk by scripts/lion/optimize.py (7.3 MB -> 1.1 MB).
// The file only has a standing / breathing clip, so walking, running and biting are animated here, bone by bone.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const LION_SCALE = 0.62;                      // about 1.7 m to the top of the mane, 2.7 m long
export const LION = { walk: 14, run: 25, jump: 12, dmg: 60, range: 2.6, cooldown: 0.55, hunt: 11 };

export async function loadLion(scene) {
  const gltf = await new GLTFLoader().loadAsync('./models/lion.glb');
  const model = gltf.scene;
  model.traverse(o => {
    if (!(o.isMesh || o.isSkinnedMesh)) return;
    o.frustumCulled = false;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x161210, side: THREE.DoubleSide });
  });
  const rig = rigLion(model, gltf.animations[0]);
  const body = new THREE.Group(); body.add(model); model.scale.setScalar(LION_SCALE);
  const group = new THREE.Group(); group.add(body); group.visible = false; scene.add(group);

  let phase = 0, run = 0, move = 0, bite = 1, t = 0, pop = 1;
  return {
    group,
    show(v) { group.visible = v; if (v) pop = 0; },
    attack() { bite = 0; },
    // st: { x, y, z, face, speed (m/s), onGround, vy }
    update(dt, st) {
      if (!group.visible) return;
      t += dt; pop = Math.min(1, pop + dt * 3); bite = Math.min(1, bite + dt / 0.4);
      move += (Math.min(1, st.speed / 6) - move) * Math.min(1, dt * 10);
      run += ((st.speed > LION.walk + 2 ? 1 : 0) - run) * Math.min(1, dt * 6);
      phase += dt * (st.speed > 0.1 ? 8.5 + run * 3.5 : 0);
      const strike = bite < 1 ? Math.sin(Math.PI * bite) : 0;
      rig.pose({ phase, run, move, air: st.onGround ? 0 : 1, vy: st.vy, strike, t });
      group.scale.setScalar(0.3 + 0.7 * (1 - Math.pow(1 - pop, 3)));
      group.position.set(st.x, st.y, st.z);
      group.rotation.y = st.face;
      const bound = st.onGround ? move * run : 0;
      body.position.y = Math.abs(Math.sin(phase)) * 0.18 * bound + 0.25 * strike;
      body.position.z = 0.5 * strike;
      body.rotation.x = Math.sin(phase + 0.6) * 0.09 * bound - 0.22 * strike + (st.onGround ? 0 : Math.max(-0.3, Math.min(0.3, -st.vy * 0.03)));
    }
  };
}

// returns { pose(state) }. The paws are skinned to separate IK bones, so first hang those under the lower legs.
export function rigLion(model, clip) {
  if (clip) { const mixer = new THREE.AnimationMixer(model); mixer.clipAction(clip).play(); mixer.update(0); }
  model.updateMatrixWorld(true);
  const get = n => model.getObjectByName(n);
  for (const [paw, leg] of [['IKFrontLegL_40', 'FrontLowerLegL_7'], ['IKFrontLegR_44', 'FrontLowerLegR_10'], ['PoleTargetL_33', 'FrontLowerLegR_10'],
    ['IKBackLegL_38', 'BackLowerLegL_15'], ['IKBackLegR_42', 'BackLowerLegR_19']]) {
    if (get(paw) && get(leg)) get(leg).attach(get(paw));
  }
  model.updateMatrixWorld(true);
  // every bone we move turns about the model's side-to-side axis, expressed in its parent's frame
  const bone = name => {
    const b = get(name);
    if (!b) return () => {};
    const rest = b.quaternion.clone();
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(b.parent.getWorldQuaternion(new THREE.Quaternion()).invert());
    const q = new THREE.Quaternion();
    return a => { b.quaternion.copy(q.setFromAxisAngle(side, a)).multiply(rest); };   // positive angle: the leg swings back
  };
  const legs = [
    // upper joint, lower joint, front?, step offset when walking, when running (gallop: front pair, then back pair)
    [bone('FrontUpperLegL_8'), bone('FrontLowerLegL_7'), true, 0, 0],
    [bone('FrontUpperLegR_11'), bone('FrontLowerLegR_10'), true, Math.PI, 0.5],
    [bone('BackLegL_17'), bone('BackLowerLegL_15'), false, Math.PI * 1.5, Math.PI],
    [bone('BackLegR_21'), bone('BackLowerLegR_19'), false, Math.PI * 0.5, Math.PI + 0.5]
  ];
  const neck = bone('Neck1_5'), head = bone('Neck3_3'), tail = bone('Tail1_30'), tail2 = bone('Tail4_27');
  return {
    pose({ phase, run, move, air, vy, strike, t }) {
      for (const [upper, lower, front, w, r] of legs) {
        const p = phase + w + (r - w) * run;
        let a = Math.sin(p) * (0.38 + 0.3 * run) * move;
        let k = Math.max(0, -Math.cos(p)) * (0.55 + 0.45 * run) * move;
        if (air) { a = front ? (vy > 0 ? -0.8 : -0.5) : (vy > 0 ? 0.75 : -0.15); k = 0.35; }
        if (strike && front) { a = a * (1 - strike) - 1.1 * strike; k *= 1 - strike; }
        upper(a); lower(k * (front ? 1 : -0.7));
      }
      neck(Math.sin(phase * 2) * 0.04 * move + 0.18 * run * move + Math.sin(t * 1.7) * 0.02);
      head(-0.12 * run * move + 0.5 * strike);
      tail(-0.45 * run * move + Math.sin(t * 2.1) * 0.08);
      tail2(Math.sin(t * 2.1 + 1) * 0.15 - 0.25 * run * move);
    }
  };
}
