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
    // melee swing: raise the arm, then chop down in front
    if (s.swing >= 0 && rArm && rFore && rHand) {
      parent.updateWorldMatrix(true, false);
      const a = -0.9 + s.swing * 1.9; // elevation: up -> down
      aimDir.set(0, -Math.sin(a), Math.cos(a)).transformDirection(parent.matrixWorld);
      aimBone(rArm, rFore, aimDir, 0.9);
      aimBone(rFore, rHand, aimDir, 0.9);
    }
    // hand-to-hand strike (punch / kick): pose the right arm or leg along the move's aim, lean the body into it.
    // s.strike = { move, p, hitP } with p = progress 0..1 and hitP = where the blow lands (see combat.js)
    if (s.strike && runReady) {
      const { move, p, hitP } = s.strike;
      const e = p < hitP ? p / hitP : 1 - (p - hitP) / (1 - hitP);       // 0 -> 1 at the moment of impact -> 0
      const w = e * e * (3 - 2 * e);
      parent.updateWorldMatrix(true, false);
      if (move.kind === 'kick') {
        const lean = -0.28 * w;                                            // lean back to throw the leg up
        aimBone(B.Spine, B.Spine1, hd(0, Math.cos(lean), Math.sin(lean)), 0.7);
        aimBone(B.RightUpLeg, B.RightLeg, hd(...move.thigh), 0.95 * w);
        aimBone(B.RightLeg, B.RightFoot, hd(...move.shin), 0.95 * w);
        aimBone(B.LeftArm, B.LeftForeArm, hd(0.5, -0.2, 0.9), 0.6 * w);    // arms out for balance
        aimBone(B.LeftForeArm, B.LeftHand, hd(0.6, 0.1, 0.9), 0.6 * w);
      } else {
        const lean = 0.25 * w;                                             // shoulder drives into the punch
        aimBone(B.Spine, B.Spine1, hd(0, Math.cos(lean), Math.sin(lean)), 0.7);
        aimBone(rArm, rFore, hd(...move.aim), 0.95 * w);
        aimBone(rFore, rHand, hd(...move.aim), 0.95 * w);
        aimBone(B.LeftArm, B.LeftForeArm, hd(0.35, 0.15, 0.7), 0.7 * w);   // the other fist stays up as a guard
        aimBone(B.LeftForeArm, B.LeftHand, hd(0.3, 0.7, 0.6), 0.7 * w);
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
