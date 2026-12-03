// Elephant herds: a few live in Murkfen (swamp) and on Palm Isle. They stand and sway (idle clip),
// stroll slowly around their home, are solid (the player and shots can't pass through them) and never attack.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { REGIONS, HALF, biomeAt, heightAt } from './world.js';
import { canWalk, BLEND_R, TEMPLE_BLOCK_R } from './sites.js';

const HERDS = [{ region: 'swamp', count: 3 }, { region: 'isle', count: 3 }];   // 6 elephants in total
const HEIGHT = 3.2;               // metres, shoulder-to-top of an adult
const MODEL_H = 88, MODEL_PIVOT_X = 5;   // model units: height, and the x of the body centre (the model faces +X)
const BODY_R = 1.9;               // solid radius
const SHOW_R = 160, ANIM_R = 90;
const HOME_R = 14;

// ---- walking legs: the model only has an idle clip, so while strolling the four legs are swung by hand ----
// (the idle clip rewrites every leg bone each frame, so this is applied right after mixer.update)
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
function swingBone(bone, axis, angle) {            // rotate a bone about a world-space axis through its own joint
  if (!bone || !angle) return;
  _q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2).premultiply(_q);
  bone.parent.getWorldQuaternion(_q3).invert();
  bone.quaternion.copy(_q3.multiply(_q2));
  bone.updateMatrixWorld(true);
}
const SWING = 0.17, BEND = 0.3, FOOT = 0.6;       // radians: leg swing, knee lift, foot kept flat
// legs: [{ bones: [upper, lower, foot], phase }], axis: world-space side-to-side axis (positive = foot backwards)
export function poseLegs(legs, axis, gait, blend) {
  for (const leg of legs) {
    const ph = gait + leg.phase * Math.PI * 2;
    const swing = SWING * Math.cos(ph) * blend;
    const bend = BEND * Math.max(0, Math.sin(ph)) * blend;   // knee bends while the leg swings forward
    swingBone(leg.bones[0], axis, swing);
    swingBone(leg.bones[1], axis, bend);
    swingBone(leg.bones[2], axis, -(swing + bend) * FOOT);
  }
}

const _ax = new THREE.Vector3();
const rnd = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export async function addElephants(scene, env) {
  const { groundAt, sites } = env;
  const gltf = await new Promise((res, rej) => new GLTFLoader().load('./models/elephant.glb', res, undefined, rej));
  const clip = gltf.animations[0];
  gltf.scene.traverse(o => {
    if (!o.isMesh && !o.isSkinnedMesh) return;
    o.frustumCulled = false;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x151515, side: THREE.DoubleSide });
  });

  const random = rnd(48211);
  const valid = (x, z, siteId) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 30) return false;
    if (heightAt(x, z) < 1.4) return false;
    if (sites.some(s => Math.hypot(s.x - x, s.z - z) < BLEND_R + 10)) return false;
    const y = groundAt(x, z);
    return [[7, 0], [-7, 0], [0, 7], [0, -7]].every(([dx, dz]) => groundAt(x + dx, z + dz) > 0.9 && Math.abs(groundAt(x + dx, z + dz) - y) < 2.2);
  };

  const animals = [];
  for (const h of HERDS) {
    const region = REGIONS.find(r => r.id === h.region);
    let home = null;
    for (let i = 0; i < 4000 && !home; i++) {
      const x = region.cx + (random() * 2 - 1) * region.R, z = region.cz + (random() * 2 - 1) * region.R;
      if (REGIONS[biomeAt(x, z)].id === region.id && valid(x, z)) home = { x, z };
    }
    if (!home) { console.warn('no land for elephants in', h.region); continue; }
    for (let i = 0; i < h.count; i++) {
      let x = home.x, z = home.z;
      for (let t = 0; t < 30; t++) {                     // spread the herd around its home, all on land
        const a = random() * 6.283, d = 3 + random() * 6;
        const px = home.x + Math.cos(a) * d, pz = home.z + Math.sin(a) * d;
        if (groundAt(px, pz) > 0.9 && animals.every(o => Math.hypot(o.x - px, o.z - pz) > BODY_R * 1.6)) { x = px; z = pz; break; }
      }
      const calf = i === h.count - 1;                      // the last one of each herd is a young one
      const size = (calf ? 0.62 : 0.92 + random() * 0.16) * HEIGHT / MODEL_H;
      const group = new THREE.Group();
      const wrap = new THREE.Group();                      // faces the model's +X along the game's +Z, scaled to metres
      wrap.rotation.y = -Math.PI / 2;
      wrap.scale.setScalar(size);
      const model = cloneSkinned(gltf.scene);
      model.position.set(-MODEL_PIVOT_X, 0, 0);
      wrap.add(model); group.add(wrap); scene.add(group);
      const mixer = new THREE.AnimationMixer(model);
      const action = mixer.clipAction(clip);
      action.time = random() * clip.duration;
      action.play();
      const bone = re => { let f = null; model.traverse(o => { if (!f && o.isBone && re.test(o.name)) f = o; }); return f; };
      const legs = [   // lateral walk: rear left, front left, rear right, front right
        { phase: 0,    bones: [bone(/L_Thigh/), bone(/L_Calf/), bone(/L_Foot/)] },
        { phase: 0.25, bones: [bone(/L_UpperArm/), bone(/L_Forearm/), bone(/L_Hand/)] },
        { phase: 0.5,  bones: [bone(/R_Thigh/), bone(/R_Calf/), bone(/R_Foot/)] },
        { phase: 0.75, bones: [bone(/R_UpperArm/), bone(/R_Forearm/), bone(/R_Hand/)] }
      ].filter(l => l.bones.every(Boolean));
      const a = {
        legs, gait: random() * 6.283, blend: 0, freq: 0.7 * (HEIGHT / MODEL_H) / size,
        group, wrap, mixer, x, z, y: groundAt(x, z), homeX: home.x, homeZ: home.z,
        heading: random() * 6.283, target: 0, walking: false, wanderT: random() * 4, time: random() * 10,
        r: BODY_R * (calf ? 0.6 : 1), h: HEIGHT * (calf ? 0.62 : 1)
      };
      a.target = a.heading;
      group.position.set(x, a.y, z); group.rotation.y = a.heading;
      animals.push(a);
    }
  }

  const reachable = (a, x, z) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 12) return false;
    if (groundAt(x, z) < 0.7) return false;
    if (sites.some(s => Math.hypot(s.x - x, s.z - z) < TEMPLE_BLOCK_R + 6)) return false;
    if (animals.some(o => o !== a && Math.hypot(o.x - x, o.z - z) < (o.r + a.r) * 0.95)) return false;
    const dx = x - a.x, dz = z - a.z, d = Math.hypot(dx, dz) || 1;
    return canWalk(groundAt, sites, a.x, a.z, dx / d, dz / d, a.y);
  };
  const turn = (from, to, k) => { let d = ((to - from + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; return from + d * k; };

  function update(dt, player) {
    for (const a of animals) {
      const dist = Math.hypot(a.x - player.x, a.z - player.z);
      a.group.visible = dist < SHOW_R;
      if (dist > SHOW_R) continue;
      const animated = dist < ANIM_R;
      if (animated) a.mixer.update(dt);
      a.time += dt;

      // solid: push the player out of the elephant
      const minD = a.r + 0.5;
      if (dist < minD && Math.abs(player.y - a.y) < a.h) {
        const k = (minD - dist) / (dist || 1);
        player.x += (player.x - a.x) * k; player.z += (player.z - a.z) * k;
      }

      if (dist > ANIM_R + 30) continue;
      a.wanderT -= dt;
      if (a.wanderT <= 0) {
        a.walking = !a.walking && random() < 0.7;          // mostly stand, sometimes stroll
        a.wanderT = a.walking ? 3 + random() * 5 : 4 + random() * 8;
        const far = Math.hypot(a.x - a.homeX, a.z - a.homeZ) > HOME_R;
        a.target = far ? Math.atan2(a.homeX - a.x, a.homeZ - a.z) : random() * 6.283;
      }
      a.heading = turn(a.heading, a.target, Math.min(1, dt * 1.4));
      let moved = false;
      if (a.walking) {
        for (const off of [0, 0.5, -0.5, 1.0, -1.0]) {
          const hd = a.heading + off, step = 0.9 * dt;
          const x = a.x + Math.sin(hd) * step, z = a.z + Math.cos(hd) * step;
          if (reachable(a, x, z)) { a.x = x; a.z = z; a.y = groundAt(x, z); a.target = hd; moved = true; break; }
        }
        if (!moved) { a.walking = false; a.wanderT = 1; }
      }
      a.blend += ((moved ? 1 : 0) - a.blend) * Math.min(1, dt * 3);
      if (a.blend > 0.02) a.gait += dt * a.freq * Math.PI * 2;
      a.group.position.set(a.x, a.y, a.z);
      a.group.rotation.y = a.heading;
      a.wrap.rotation.z = Math.sin(a.gait) * 0.03 * a.blend;              // body sways with the steps
      a.wrap.position.y = (0.05 + Math.abs(Math.sin(a.gait * 2 + 0.6)) * 0.03) * a.blend;   // small lift keeps hooves above the ground
      if (animated && a.blend > 0.02 && a.legs.length === 4) {
        a.group.updateMatrixWorld(true);
        poseLegs(a.legs, _ax.set(Math.cos(a.heading), 0, -Math.sin(a.heading)), a.gait, a.blend);
      }
    }
  }

  // true when a shot at (x,y,z) hits an elephant (shots just stop, elephants are not hurt)
  function blocks(x, y, z) {
    for (const a of animals) {
      if (Math.hypot(a.x - x, a.z - z) < a.r * 0.8 && y > a.y && y < a.y + a.h) return true;
    }
    return false;
  }
  return { update, blocks, animals };
}
