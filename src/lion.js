// Lion form: the animal the player turns into (power from the lion statue in the cave behind the waterfall).
// public/models/lion.glb is the downloaded lion, shrunk by scripts/lion/optimize.py (7.3 MB -> 1.1 MB).
// The file only has a standing / breathing clip, so walking, galloping and pouncing are animated here.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const LION_SCALE = 0.62;                      // about 1.7 m to the top of the mane, 2.7 m long
export const LION = { walk: 5.5, run: 25, jump: 12, dmg: 60, range: 2.6, cooldown: 0.55, hunt: 11 };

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
      // strides per second: an unhurried walk, a faster gallop
      phase += dt * Math.PI * 2 * (st.speed > 0.1 ? 1.2 + 1.5 * Math.min(1, st.speed / LION.walk) + 0.3 * run : 0);
      const strike = bite < 1 ? Math.sin(Math.PI * bite) : 0;
      const sway = rig.pose({ phase, run, move, air: st.onGround ? 0 : 1, vy: st.vy, strike, t });
      group.scale.setScalar(0.3 + 0.7 * (1 - Math.pow(1 - pop, 3)));
      group.position.set(st.x, st.y, st.z);
      group.rotation.y = st.face;
      body.position.y = sway.bob * LION_SCALE + 0.25 * strike;
      body.position.z = 0.5 * strike;
      body.rotation.x = sway.pitch - 0.22 * strike + (st.onGround ? 0 : Math.max(-0.3, Math.min(0.3, -st.vy * 0.03)));
    }
  };
}

// returns { pose(state) }. The paws are skinned to separate IK bones, so first hang those under the lower legs.
// The gaits are built from where each paw should be (like footage of a real lion); the leg joints are then solved to reach it.
const TAU = Math.PI * 2;
const frac = v => v - Math.floor(v);
const mix = (a, b, k) => a + (b - a) * k;
const smooth = v => v * v * (3 - 2 * v);

// one paw through one stride. u: 0..1, duty: share of the stride spent on the ground
function stride(u, duty, length, lift) {
  if (u < duty) { const s = u / duty; return { z: length * (0.5 - s), y: 0, swing: 0, push: s }; }
  const w = (u - duty) / (1 - duty);
  return { z: length * (smooth(w) - 0.5), y: lift * Math.sin(Math.PI * Math.pow(w, 0.85)), swing: Math.sin(Math.PI * w), push: 1 - smooth(w) };
}

export function rigLion(model, clip) {
  if (clip) { const mixer = new THREE.AnimationMixer(model); mixer.clipAction(clip).play(); mixer.update(0); }
  model.updateMatrixWorld(true);
  const get = n => model.getObjectByName(n);
  for (const [paw, leg] of [['IKFrontLegL_40', 'FrontLowerLegL_7'], ['IKFrontLegR_44', 'FrontLowerLegR_10'], ['PoleTargetL_33', 'FrontLowerLegR_10'],
    ['IKBackLegL_38', 'BackLowerLegL_15'], ['IKBackLegR_42', 'BackLowerLegR_19']]) get(leg).attach(get(paw));
  model.updateMatrixWorld(true);
  // every bone we move turns about the model's side-to-side axis, expressed in its parent's frame
  const bone = name => {
    const b = get(name), rest = b.quaternion.clone();
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(b.parent.getWorldQuaternion(new THREE.Quaternion()).premultiply(model.getWorldQuaternion(new THREE.Quaternion()).invert()).invert());
    const q = new THREE.Quaternion();
    const turn = a => { b.quaternion.copy(q.setFromAxisAngle(side, a)).multiply(rest); };   // positive angle: a hanging limb swings back
    turn.node = b;
    return turn;
  };
  const v = new THREE.Vector3();
  const at = b => { b.node.getWorldPosition(v); model.worldToLocal(v); return { z: v.z, y: v.y }; };
  const dir = (a, b) => Math.atan2(b.z - a.z, a.y - b.y);          // 0 = straight down, positive = forward
  const len = (a, b) => Math.hypot(b.z - a.z, b.y - a.y);

  const makeLeg = (front, names, walkAt, runAt) => {
    const joints = names.map(bone), p = joints.map(at), n = p.length;
    return {
      front, joints, walkAt, runAt,
      lengths: p.slice(1).map((q, i) => len(p[i], q)),
      angles: p.slice(1).map((q, i) => dir(p[i], q)),
      paw: p[n - 1]                                                // where the paw is when standing still
    };
  };
  const legs = [
    // joints from the top down to the paw; start of the stride when walking (hind, then front, same side) and galloping
    makeLeg(true, ['FrontUpperLegL_8', 'FrontLowerLegL_7', 'IKFrontLegL_40'], 0.25, 0.50),
    makeLeg(true, ['FrontUpperLegR_11', 'FrontLowerLegR_10', 'IKFrontLegR_44'], 0.75, 0.62),
    makeLeg(false, ['BackLegL_17', 'BackUpperLegL_16', 'BackLowerLegL_15', 'IKBackLegL_38'], 0.0, 0.0),
    makeLeg(false, ['BackLegR_21', 'BackUpperLegR_20', 'BackLowerLegR_19', 'IKBackLegR_42'], 0.5, 0.10)
  ];
  const hips = bone('Torso_14'), chest = bone('Torso2_13'), neck = bone('Neck1_5'), head = bone('Neck3_3');
  const tail = bone('Tail1_30'), tail2 = bone('Tail2_29'), tail4 = bone('Tail4_27'), tail6 = bone('Tail6_25');

  // bend a two-part limb from joint A so that its end reaches T; side = which way the middle joint points
  function reach(A, T, l1, l2, side) {
    const d = Math.max(Math.abs(l1 - l2) + 0.02, Math.min(l1 + l2 - 0.004, len(A, T))), base = dir(A, T);
    const bend = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
    const a1 = base + side * bend, B = { z: A.z + Math.sin(a1) * l1, y: A.y - Math.cos(a1) * l1 };
    const E = { z: A.z + Math.sin(base) * d, y: A.y - Math.cos(base) * d };
    return [a1, dir(B, E)];
  }

  // phase: radians, one full turn = one stride. Returns how the whole body should rise and tip.
  function pose({ phase, run, move, air, vy, strike, t }) {
    const c = frac(phase / TAU);
    const flex = -0.17 * Math.cos(TAU * (c - 0.38)) * run * move * (1 - air);      // the spine: stretched flat, then bunched up
    const bob = air ? 0 : mix(-0.1 + 0.025 * Math.cos(TAU * 2 * c), -0.17 + 0.16 * Math.cos(TAU * 2 * (c - 0.43)), run) * move;
    const pitch = air ? 0 : 0.075 * Math.sin(TAU * (c - 0.45)) * run * move;
    hips(-flex); chest(2 * flex);
    model.updateMatrixWorld(true);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);

    for (const leg of legs) {
      const f = leg.front;
      const w = stride(frac(c - leg.walkAt), 0.64, f ? 0.95 : 1.05, f ? 0.3 : 0.26);
      const r = stride(frac(c - leg.runAt), 0.3, f ? 1.45 : 1.5, f ? 0.58 : 0.36);
      const home = f ? 0.98 : -0.9;
      let z = mix(leg.paw.z, home + mix(w.z, r.z + (f ? 0.12 : 0.05), run), move);
      let y = mix(leg.paw.y, 0.2 + mix(w.y, r.y, run), move);
      const swing = mix(w.swing, r.swing, run) * move, push = mix(w.push, r.push, run);
      let curl = swing * mix(f ? 1.25 : 0.7, f ? 1.4 : 0.45, run);                // the lifted paw folds under
      let foot = f ? 0 : (mix(-0.2, 0.45, push) * move + swing * mix(0.35, 0.1, run));           // hind foot, from the hock down
      if (air) {
        const up = vy > 0;
        z = home + (f ? (up ? 0.55 : 0.75) : (up ? -0.75 : -0.15)); y = f ? (up ? 0.75 : 0.35) : (up ? 0.4 : 0.55);
        curl = f ? 0.7 : 0.6; foot = f ? 0 : (up ? 0.9 : 0.2);
      }
      if (strike && f) { z = mix(z, 1.95, strike); y = mix(y, 1.05, strike); curl = mix(curl, -0.4, strike); }
      if (!air) {   // keep the paws on the ground while the body rises and tips
        const gy = y - bob, gz = z;
        y = gy * cp - gz * sp; z = gz * cp + gy * sp;
      }
      const A = at(leg.joints[0]), parent = f ? flex : -flex;
      let total;
      if (f) {
        const [a1, a2] = reach(A, { z, y }, leg.lengths[0], leg.lengths[1], -1);   // elbow points back
        total = [leg.angles[0] - a1, leg.angles[1] - a2];
      } else {
        const fa = leg.angles[2] - foot, hock = { z: z - Math.sin(fa) * leg.lengths[2], y: y + Math.cos(fa) * leg.lengths[2] };
        const [a1, a2] = reach(A, hock, leg.lengths[0], leg.lengths[1], 1);        // knee points forward
        total = [leg.angles[0] - a1, leg.angles[1] - a2, foot];
      }
      total.push((f ? 0 : foot) + curl);                                           // the paw itself: flat unless folded
      let above = parent;
      total.forEach((a, i) => { leg.joints[i](a - above); above = a; });
    }

    const breath = Math.sin(t * 1.7) * 0.02;
    neck(-flex + (0.09 + 0.035 * Math.sin(TAU * 2 * c)) * move * (1 - run) + 0.2 * run * move + breath - 0.2 * strike);
    head(-0.04 * move * (1 - run) - 0.2 * run * move + 0.45 * strike);
    const wave = Math.sin(TAU * c);
    tail(flex + 0.8 * run * move + Math.sin(t * 2.1) * 0.05 * (1 - move));
    tail2(0.2 * run * move + 0.06 * wave * move);
    tail4(0.45 * run * move + 0.12 * Math.sin(TAU * c - 1) * move + Math.sin(t * 2.1 + 1) * 0.12 * (1 - move));
    tail6(0.2 * move + 0.2 * run * move + 0.15 * Math.sin(TAU * c - 2) * move);
    return { bob, pitch };
  }
  return { pose };
}
