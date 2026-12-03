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

  // simple gun, shown only while firing
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.5), new THREE.MeshLambertMaterial({ color: 0x222222 }));
  gun.visible = false;
  parent.add(gun);

  let wWalk = 0, fireW = 0, idleT = 0, emote = null, emoteCount = 0, walkT = 0;
  const aimDir = new THREE.Vector3(), handP = new THREE.Vector3();

  function update(dt, s) {
    // s: { moving, sprint, onGround, fire }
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

    // aiming arm override
    fireW += ((s.fire ? 1 : 0) - fireW) * Math.min(1, dt * 14);
    if (fireW > 0.02 && rArm && rFore) {
      // forward direction of the hero in world space
      parent.updateWorldMatrix(true, false);
      aimDir.set(0, 0.06, 1).transformDirection(parent.matrixWorld);
      aimBone(rArm, rFore, aimDir, fireW);
      aimBone(rFore, rHand, aimDir, fireW);
    }
    if (rHand) {
      gun.visible = fireW > 0.3;
      if (gun.visible) {
        rHand.getWorldPosition(handP);
        parent.worldToLocal(handP);
        gun.position.copy(handP).add(_v3.set(0, 0, 0.18));
      }
    }
  }
  return { update, model, act, mixer, bones, get idleT() { return idleT; }, set idleT(v) { idleT = v; } };
}
