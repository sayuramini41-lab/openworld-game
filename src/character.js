// Animated player character (Ready Player Me / Mixamo rig, ~16k tris, 1.7MB).
// Clips inside hero.glb: pose, walk, salute, sit, shakehand, cough.
// idle  -> standing frame from the walk clip + random idle emotes (salute / cough)
// move  -> "walk" clip, speed-scaled (walk / run)
// air   -> walk frozen in mid-stride
// fire  -> right arm is pointed forward procedurally, gun shown in hand
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const SCALE = 1.1; // model is ~1.8m tall

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();

// rotate `bone` (in world space) so that the direction to `child` points along `dirWorld`, blended by w
function aimBone(bone, child, dirWorld, w) {
  bone.updateWorldMatrix(true, false);
  child.updateWorldMatrix(true, false);
  bone.getWorldPosition(_v1);
  child.getWorldPosition(_v2);
  _v2.sub(_v1).normalize();
  _q.setFromUnitVectors(_v2, dirWorld);                 // world delta rotation
  bone.getWorldQuaternion(_q2);
  _q.multiply(_q2);                                     // new world rotation
  bone.parent.getWorldQuaternion(_q2).invert();
  _q.premultiply(_q2);                                  // -> local
  bone.quaternion.slerp(_q, w);
  bone.updateMatrixWorld(true);
}

export async function loadHero(parent) {
  const gltf = await new Promise((res, rej) => new GLTFLoader().load('./models/hero.glb', res, undefined, rej));
  const model = gltf.scene;
  model.scale.setScalar(SCALE);
  model.traverse(o => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.frustumCulled = false;
      const m = o.material;
      o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x181818, side: THREE.FrontSide });
    }
  });
  parent.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const act = {};
  gltf.animations.forEach(c => { act[c.name] = mixer.clipAction(c); });
  const walk = act.walk;
  // the "pose" clip is a T-pose, so idle = the walk clip frozen where both feet are together (t = 0.57s)
  const idle = walk ? mixer.clipAction(walk.getClip().clone()) : null;
  if (idle) { idle.play(); idle.paused = true; idle.time = 0.57; idle.timeScale = 0; }
  if (walk) walk.play();
  if (idle) idle.setEffectiveWeight(1);
  if (walk) walk.setEffectiveWeight(0);
  ['salute', 'cough'].forEach(n => { if (act[n]) { act[n].setLoop(THREE.LoopOnce, 1); act[n].clampWhenFinished = true; } });

  const bones = {};
  model.traverse(o => { if (o.isBone) bones[o.name.replace(/_\d+$/, '').replace(/^mixamorig:?/, '')] = o; });
  const rArm = bones.RightArm, rFore = bones.RightForeArm, rHand = bones.RightHand;
  const B = bones;
  const runReady = ['Spine', 'Spine1', 'Spine2', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftArm', 'LeftForeArm', 'LeftHand'].every(n => B[n]) && rArm && rFore && rHand;

  // simple gun, shown only while firing
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.5), new THREE.MeshLambertMaterial({ color: 0x222222 }));
  gun.visible = false;
  parent.add(gun);

  let runW = 0, runPh = 0, bob = 0;
  const RUN_HZ = 2.8, tmpD = new THREE.Vector3();
  // direction given in hero space (x = hero's left, y up, z forward) -> world
  const hd = (x, y, z) => tmpD.set(x, y, z).normalize().transformDirection(parent.matrixWorld);
  let wWalk = 0, fireW = 0, idleT = 0, emote = null, emoteCount = 0, walkT = 0;
  const aimDir = new THREE.Vector3(), handP = new THREE.Vector3();

  function update(dt, s) {
    // s: { moving, sprint, onGround, fire, swing, strike }
    const target = s.moving && s.onGround ? 1 : 0;
    wWalk += (target - wWalk) * Math.min(1, dt * 10);

    if (s.moving || s.fire || !s.onGround) { idleT = 0; if (emote) { emote.fadeOut(0.2); emote = null; } }
    else idleT += dt;

    if (s.moving && s.onGround) walkT += dt * (s.sprint ? 3.2 : 2.2);
    else if (!s.onGround) walkT = walkT; // freeze in mid-air

    if (walk) {
      walk.time = (walkT % walk.getClip().duration);
      walk.setEffectiveWeight(!s.onGround ? Math.max(wWalk, 0.9) : wWalk);
      walk.paused = true; // time is driven manually
      walk.timeScale = 0;
    }
    if (idle) idle.setEffectiveWeight(emote ? 0 : Math.max(0, 1 - (!s.onGround ? 1 : wWalk)));

    // idle emotes every few seconds of standing still
    if (!emote && idleT > 6 + (emoteCount % 2) * 2) {
      const name = emoteCount % 2 ? 'cough' : 'salute';
      const a = act[name];
      if (a) { a.reset().setEffectiveWeight(1).fadeIn(0.25).play(); emote = a; }
      emoteCount++; idleT = 0;
    }
    if (emote && !emote.isRunning()) { emote.fadeOut(0.25); emote = null; }
    if (emote) { idle && idle.setEffectiveWeight(0); }

    mixer.update(dt);

    // procedural run cycle (the model only ships a walk clip): torso lean + leg / arm swing
    runW += (((s.moving && s.sprint && s.onGround && runReady) ? 1 : 0) - runW) * Math.min(1, dt * 9);
    if (runW > 0.02) {
      runPh += dt * Math.PI * 2 * RUN_HZ;
      parent.updateWorldMatrix(true, false);
      const lean = 0.30;
      aimBone(B.Spine, B.Spine1, hd(0, Math.cos(lean), Math.sin(lean)), runW);
      aimBone(B.Spine1, B.Spine2, hd(0, Math.cos(lean), Math.sin(lean)), runW);
      for (const side of [1, -1]) {                  // +1 = left (hero's +X), -1 = right
        const ph = runPh + (side > 0 ? 0 : Math.PI);
        const hip = 0.9 * Math.sin(ph);              // thigh swing (rad, + = forward)
        const knee = 0.25 + 1.15 * Math.max(0, Math.cos(ph)); // knee flex, biggest in the forward swing
        const U = side > 0 ? B.LeftUpLeg : B.RightUpLeg, K = side > 0 ? B.LeftLeg : B.RightLeg, F = side > 0 ? B.LeftFoot : B.RightFoot;
        aimBone(U, K, hd(0, -Math.cos(hip), Math.sin(hip)), runW);
        aimBone(K, F, hd(0, -Math.cos(hip - knee), Math.sin(hip - knee)), runW);
        const arm = -0.95 * Math.sin(ph);            // arms swing against the legs
        const A = side > 0 ? B.LeftArm : B.RightArm, FA = side > 0 ? B.LeftForeArm : B.RightForeArm, H = side > 0 ? B.LeftHand : B.RightHand;
        aimBone(A, FA, hd(0.12 * side, -Math.cos(arm), Math.sin(arm)), runW);
        aimBone(FA, H, hd(0.08 * side, -Math.cos(arm + 1.5), Math.sin(arm + 1.5)), runW);
      }
      bob = Math.abs(Math.sin(runPh)) * 0.07 * runW;
    } else bob = 0;
    model.position.y = bob;

    // aiming arm override
    fireW += ((s.fire ? 1 : 0) - fireW) * Math.min(1, dt * 14);
    if (fireW > 0.02 && rArm && rFore) {
      // forward direction of the hero in world space
      parent.updateWorldMatrix(true, false);
      aimDir.set(0, 0.06, 1).transformDirection(parent.matrixWorld);
      aimBone(rArm, rFore, aimDir, fireW);
      aimBone(rFore, rHand, aimDir, fireW);
    }
    // Full-body weapon swing: the torso, hips, legs and free arm follow through with the weapon arm.
    if (s.swing >= 0 && rArm && rFore && rHand) {
      parent.updateWorldMatrix(true, false);
      const p = Math.max(0, Math.min(1, s.swing));
      const drive = Math.sin(Math.PI * p);
      const twist = -0.52 + p * 1.04;
      const lean = 0.12 + drive * 0.20;
      const swordDir = hd(Math.sin(twist) * 0.45, -Math.sin(-0.95 + p * 1.9), Math.cos(-0.95 + p * 1.9));
      aimBone(B.Hips, B.Spine, hd(Math.sin(twist) * 0.22, Math.cos(lean), Math.sin(lean)), 0.42 * drive);
      aimBone(B.Spine, B.Spine1, hd(Math.sin(twist), Math.cos(lean), Math.sin(lean)), 0.78 * drive);
      aimBone(B.Spine1, B.Spine2, hd(Math.sin(twist) * 0.8, 1, 0.08), 0.68 * drive);
      if (B.Neck && B.Head) aimBone(B.Neck, B.Head, hd(-Math.sin(twist) * 0.25, 1, 0.12), 0.3 * drive);
      aimBone(rArm, rFore, swordDir, 0.98);
      aimBone(rFore, rHand, swordDir, 0.98);
      if (B.LeftArm && B.LeftForeArm && B.LeftHand) {
        aimBone(B.LeftArm, B.LeftForeArm, hd(0.45, 0.42, 0.78), 0.72 * drive);
        aimBone(B.LeftForeArm, B.LeftHand, hd(0.35, 0.2, 0.92), 0.7 * drive);
      }
      // A staggered stance and bent knees make the slash read as a whole-body action.
      if (B.RightUpLeg && B.RightLeg && B.RightFoot) {
        aimBone(B.RightUpLeg, B.RightLeg, hd(0, -0.92, 0.38), 0.34 * drive);
        aimBone(B.RightLeg, B.RightFoot, hd(0, -0.98, 0.18), 0.22 * drive);
      }
      if (B.LeftUpLeg && B.LeftLeg && B.LeftFoot) {
        aimBone(B.LeftUpLeg, B.LeftLeg, hd(0, -0.88, -0.48), 0.28 * drive);
        aimBone(B.LeftLeg, B.LeftFoot, hd(0, -1, 0.08), 0.18 * drive);
      }
    }

    // Full-body hand-to-hand strike. The attack drives from the feet through hips and spine,
    // with the non-attacking limbs balancing or guarding instead of leaving the body static.
    // s.strike = { move, p, hitP } with p = progress 0..1 and hitP = impact timing.
    if (s.strike && runReady) {
      const { move, p, hitP } = s.strike;
      const e = p < hitP ? p / hitP : 1 - (p - hitP) / (1 - hitP);
      const w = Math.pow(Math.max(0, e), 2) * (3 - 2 * Math.max(0, e));
      const phase = Math.max(0, Math.min(1, p));
      const follow = Math.sin(Math.PI * phase);
      const spin = move.spin ? 0.72 : 0.22;
      const twist = (phase - 0.5) * spin * 2;
      parent.updateWorldMatrix(true, false);

      // Shift the centre of mass and rotate the waist/chest into the strike.
      const bodyLean = move.kind === 'kick' ? -0.22 : 0.24;
      if (B.Hips && B.Spine) aimBone(B.Hips, B.Spine, hd(Math.sin(twist) * 0.45, 1, bodyLean), 0.58 * w);
      aimBone(B.Spine, B.Spine1, hd(Math.sin(twist), 1, bodyLean), 0.82 * w);
      aimBone(B.Spine1, B.Spine2, hd(Math.sin(twist) * 0.8, 1, bodyLean * 0.55), 0.72 * w);
      if (B.Spine2 && B.Neck) aimBone(B.Spine2, B.Neck, hd(-Math.sin(twist) * 0.28, 1, -bodyLean * 0.25), 0.34 * w);
      if (B.Neck && B.Head) aimBone(B.Neck, B.Head, hd(-Math.sin(twist) * 0.38, 1, 0.12), 0.34 * w);

      if (move.kind === 'kick') {
        // Right leg strikes; left leg bends and supports the body. Arms counterbalance the kick.
        aimBone(B.RightUpLeg, B.RightLeg, hd(...move.thigh), 0.98 * w);
        aimBone(B.RightLeg, B.RightFoot, hd(...move.shin), 0.98 * w);
        aimBone(B.LeftUpLeg, B.LeftLeg, hd(0, -0.78, 0.62), 0.62 * w);
        aimBone(B.LeftLeg, B.LeftFoot, hd(0, -0.98, 0.12), 0.44 * w);
        aimBone(B.RightArm, B.RightForeArm, hd(-0.48, 0.45, 0.74), 0.76 * w);
        aimBone(B.RightForeArm, B.RightHand, hd(-0.2, 0.62, 0.74), 0.72 * w);
        aimBone(B.LeftArm, B.LeftForeArm, hd(0.55, 0.18, 0.82), 0.82 * w);
        aimBone(B.LeftForeArm, B.LeftHand, hd(0.45, 0.28, 0.84), 0.72 * w);
      } else {
        // Punch: drive the right shoulder forward, keep the left fist guarding the head.
        const aim = move.aim || [0, 0.05, 1];
        aimBone(B.RightUpLeg, B.RightLeg, hd(0, -0.88, -0.46), 0.34 * w);
        aimBone(B.RightLeg, B.RightFoot, hd(0, -1, 0.12), 0.22 * w);
        aimBone(B.LeftUpLeg, B.LeftLeg, hd(0, -0.90, 0.32), 0.28 * w);
        aimBone(B.LeftLeg, B.LeftFoot, hd(0, -1, 0.08), 0.18 * w);
        aimBone(rArm, rFore, hd(...aim), 0.98 * w);
        aimBone(rFore, rHand, hd(...aim), 0.98 * w);
        aimBone(B.LeftArm, B.LeftForeArm, hd(0.28, 0.72, 0.62), 0.82 * w);
        aimBone(B.LeftForeArm, B.LeftHand, hd(0.18, 0.78, 0.58), 0.76 * w);
      }
    }
    if (rHand) {
      gun.visible = fireW > 0.3 && !s.noGun && !s.strike;
      if (gun.visible) {
        rHand.getWorldPosition(handP);
        parent.worldToLocal(handP);
        gun.position.copy(handP).add(_v3.set(0, 0, 0.18));
      }
    }
  }
  return { update, model, act, mixer, bones, get idleT() { return idleT; }, set idleT(v) { idleT = v; } };
}
