// Animated player character (Ready Player Me / Mixamo rig, ~16k tris, 1.7MB).
// Clips inside hero.glb: pose, walk, salute, sit, shakehand, cough.
// (cough is not used: on this rig it tips the whole body over, so the hero fell flat and got up again)
// idle  -> standing frame from the walk clip + a salute now and then
// move  -> "walk" clip, speed-scaled (walk / run)
// air   -> walk frozen in mid-stride
// fire  -> right arm is pointed forward procedurally, gun shown in hand
import * as THREE from 'three';
import { samplePose, poseWeight, stancePose } from './fightPoses.js';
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
      o.userData.part = (m.name || '').replace(/^Wolf3D_/, '').replace(/\.\d+$/, '');   // Skin, Body, Outfit_Top, Outfit_Bottom, Outfit_Footwear, Hair, Glasses, Eye, Teeth
      o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x181818, side: THREE.FrontSide });
    }
  });
  parent.add(model);
  // the bone pose the skin was bound in (the clothes are fitted to this pose, see clothes.js)
  let skinned = null; model.traverse(o => { if (o.isSkinnedMesh && !skinned) skinned = o; });
  const bindPose = skinned ? skinned.skeleton.bones.map(b => ({ bone: b, p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() })) : [];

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
  if (act.salute) { act.salute.setLoop(THREE.LoopOnce, 1); act.salute.clampWhenFinished = true; }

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
  let wWalk = 0, fireW = 0, idleT = 0, emote = null, walkT = 0;
  const aimDir = new THREE.Vector3(), handP = new THREE.Vector3();

  // lowest foot height in hero space
  const footY = () => Math.min(...[B.LeftFoot, B.RightFoot].map(f => { f.updateWorldMatrix(true, false); return parent.worldToLocal(f.getWorldPosition(footP)).y; }));
  const footP = new THREE.Vector3(), turn = new THREE.Quaternion(), body = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ'), pivot = new THREE.Vector3(0, 1, 0), dirP = new THREE.Vector3();
  const CHAINS = [['chest', 'Spine', 'Spine1'], ['chest', 'Spine1', 'Spine2'], ['head', 'Neck', 'Head'],
    ['rThigh', 'RightUpLeg', 'RightLeg'], ['rShin', 'RightLeg', 'RightFoot'], ['lThigh', 'LeftUpLeg', 'LeftLeg'], ['lShin', 'LeftLeg', 'LeftFoot'],
    ['rArm', 'RightArm', 'RightForeArm'], ['rFore', 'RightForeArm', 'RightHand'], ['lArm', 'LeftArm', 'LeftForeArm'], ['lFore', 'LeftForeArm', 'LeftHand']];

  // The mixer only rewrites a bone when its clip value changes (idle is a frozen frame), so a strike pose would
  // stick to the body. Remember the bones before posing and put them back at the start of the next frame.
  const FINGERS = ['Left', 'Right'].flatMap(h => ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].flatMap(f => [1, 2, 3].map(i => h + 'Hand' + f + i))).filter(n => B[n]);
  const posed = [...new Set(CHAINS.map(c => c[1])), ...FINGERS].filter(n => B[n]).map(n => ({ bone: B[n], q: new THREE.Quaternion() }));
  const curl = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
  // close the hands into fists (finger bones point along their local Y, so they curl about X)
  const makeFists = w => { for (const n of FINGERS) B[n].quaternion.multiply(curl.setFromAxisAngle(X, (n.includes('Thumb') ? 0.45 : 1.65) * w)); };
  let dirty = false;
  const unpose = () => { if (dirty) { for (const s of posed) s.bone.quaternion.copy(s.q); dirty = false; } };

  let guardW = 0, guardT = 0;   // fighting stance (bouncing) held for a few seconds after the last blow
  function fightPose(dt, s) {
    if (s.sword) { guardW = 0; return; }   // the katana pose (applied in update) owns the body
    if (s.strike) {
      const { move, p, hitP } = s.strike, k = samplePose(move.id, p, hitP);
      if (!k) return;
      guardW = Math.max(guardW, poseWeight(p)); guardT = 3;   // (a combo starting from the stance does not dip)
      applyPose(k, guardW);
      return;
    }
    const still = !s.moving && s.onGround && !s.fire && !(s.swing >= 0) && !s.sword;
    guardT -= dt;
    guardW = Math.max(0, guardW - dt * (!still ? 9 : guardT > 0 ? 0 : 3.5));
    if (guardW > 0.01) { applyPose(stancePose(guardT), guardW); idleT = 0; }
  }

  function applyPose(k, w) {
    for (const s of posed) s.q.copy(s.bone.quaternion);
    dirty = true;
    parent.updateWorldMatrix(true, true);
    const standY = footY();                                  // where the feet are when standing
    // turn / somersault the whole body about the hips
    turn.setFromEuler(euler.set(k.pitch, k.yaw, 0));
    body.setFromEuler(euler.set(k.pitch, k.yaw + k.side * w, 0));   // hips and shoulders also turn side-on
    model.quaternion.copy(body);
    model.position.copy(pivot).applyQuaternion(body).negate().add(pivot);
    model.updateMatrixWorld(true);
    for (const [limb, bone, child] of CHAINS) {
      if (!B[bone] || !B[child]) continue;
      dirP.set(...k[limb]); if (limb === 'head') dirP.z += 0.42;   // chin down: the rig's head bone leans forward at rest
      dirP.normalize().applyQuaternion(turn).transformDirection(parent.matrixWorld);
      aimBone(B[bone], B[child], dirP, w);
    }
    // keep the lowest foot on the ground (deep stances sink the hips), then add the jump
    const flipping = Math.abs(Math.sin(k.pitch / 2));
    model.position.y += (standY - footY()) * Math.max(0, 1 - flipping * 3) + k.jump * w;
    makeFists(w);
    model.updateMatrixWorld(true);
  }

  function update(dt, s) {
    unpose();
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
    if (!emote && idleT > 12) {
      const a = act.salute;
      if (a) { a.reset().setEffectiveWeight(1).fadeIn(0.25).play(); emote = a; }
      idleT = 0;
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
    if (s.swing >= 0 && !s.sword && rArm && rFore && rHand) {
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

    // Katana combo (swordCombat.js): s.sword = { dir, twist, lean, drive }. The blade arm follows `dir`; torso, hips,
    // legs and the free hand follow with it so each slash is a whole-body action.
    if (s.sword && rArm && rFore && rHand && runReady) {
      parent.updateWorldMatrix(true, false);
      const { dir, twist, lean, drive } = s.sword;
      const sd = hd(dir[0], dir[1], dir[2]);
      aimBone(B.Hips, B.Spine, hd(Math.sin(twist) * 0.22, Math.cos(lean), Math.sin(lean)), 0.45 * drive);
      aimBone(B.Spine, B.Spine1, hd(Math.sin(twist), Math.cos(lean), Math.sin(lean)), 0.8 * drive);
      aimBone(B.Spine1, B.Spine2, hd(Math.sin(twist) * 0.8, 1, 0.08 + Math.max(0, lean) * 0.3), 0.7 * drive);
      if (B.Neck && B.Head) aimBone(B.Neck, B.Head, hd(-Math.sin(twist) * 0.2, 1, 0.12), 0.35 * drive);
      aimBone(rArm, rFore, sd, 0.98);
      aimBone(rFore, rHand, sd, 0.98);
      // free hand supports the grip (two-handed feel): reaches toward the sword hand
      aimBone(B.LeftArm, B.LeftForeArm, hd(-0.1 + Math.sin(twist) * 0.2, 0.15, 0.95), 0.8 * Math.max(drive, 0.35));
      aimBone(B.LeftForeArm, B.LeftHand, hd(-0.25, 0.1, 1), 0.75 * Math.max(drive, 0.35));
      // staggered stance, knees bent, weight on the front leg
      aimBone(B.RightUpLeg, B.RightLeg, hd(-0.05, -0.9, 0.42), 0.55 * Math.max(drive, 0.4));
      aimBone(B.RightLeg, B.RightFoot, hd(0, -0.98, 0.18), 0.35 * Math.max(drive, 0.4));
      aimBone(B.LeftUpLeg, B.LeftLeg, hd(0.05, -0.85, -0.5), 0.5 * Math.max(drive, 0.4));
      aimBone(B.LeftLeg, B.LeftFoot, hd(0, -1, -0.1), 0.3 * Math.max(drive, 0.4));
    }

    // punch / kick / guard: keyframed full-body pose (fightPoses.js). s.strike = { move, p, hitP }
    model.rotation.set(0, 0, 0);
    model.position.x = model.position.z = 0;
    if (runReady) fightPose(dt, s);
    if (rHand) {
      gun.visible = fireW > 0.3 && !s.noGun && !s.strike;
      if (gun.visible) {
        rHand.getWorldPosition(handP);
        parent.worldToLocal(handP);
        gun.position.copy(handP).add(_v3.set(0, 0, 0.18));
      }
    }
  }
  return { update, model, act, mixer, bones, bindPose, skeleton: skinned ? skinned.skeleton : null, get idleT() { return idleT; }, set idleT(v) { idleT = v; } };
}
