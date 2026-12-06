// Plain-node checks of src/demonRig.js:  node scripts/test-demon.mjs
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { rigDemon, poseDemon, skinWeights } from '../src/demonRig.js';

// skin weights: always 3 bones summing to 1, and the right limb owns its own vertices
for (const p of [[0, 330, 0], [100, 300, 0], [-98, 200, 0], [40, 100, 0], [-40, 0, 20], [0, 450, 10], [200, -50, 0]]) {
  const w = skinWeights(p), sum = w.reduce((s, [, x]) => s + x, 0);
  assert.equal(w.length, 3); assert.ok(Math.abs(sum - 1) < 1e-6, 'weights sum to 1');
}
assert.equal(skinWeights([100, 300, 0])[0][0], 'armL', 'his left arm is +x');
assert.equal(skinWeights([-98, 200, 0])[0][0], 'foreR');
assert.equal(skinWeights([40, 60, 0])[0][0], 'shinL');
assert.equal(skinWeights([0, 330, 0])[0][0], 'spine');
assert.equal(skinWeights([0, 450, 0])[0][0], 'head');

// a stand-in model (a few boxes) gets rigged: skinned meshes share one skeleton of 11 bones
const model = new THREE.Group();
for (const [x, y] of [[0, 330], [100, 250], [-40, 60]]) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(30, 60, 30), new THREE.MeshBasicMaterial()); m.position.set(x, y, 0); model.add(m);
}
const rig = rigDemon(model);
assert.equal(rig.meshes.length, 3); assert.equal(Object.keys(rig.bones).length, 11);
assert.ok(rig.meshes.every(m => m.isSkinnedMesh && m.skeleton === rig.skeleton));
assert.ok(rig.meshes.every(m => m.geometry.attributes.skinWeight.count === m.geometry.attributes.position.count));

// poses never produce NaN and do what they say
const jab = { kind: 'punch', aim: [0, 0.1, 1] }, hook = { kind: 'punch', aim: [-0.7, 0.1, 0.8] }, kick = { kind: 'kick' };
const check = () => { for (const b of Object.values(rig.bones)) for (const a of ['x', 'y', 'z']) assert.ok(Number.isFinite(b.rotation[a]), b.name + a); };
for (const state of ['idle', 'attack', 'stagger', 'dead'])
  for (const move of [jab, hook, kick])
    for (const p of [0, 0.2, 0.5, 0.52, 0.6, 0.8, 1]) { poseDemon(rig, { state, move, p, hitP: 0.5, side: -1, t: 1, walkT: 2, walkW: 1, hitF: 0.5, air: 0 }); check(); }

poseDemon(rig, { state: 'attack', move: jab, p: 0.62, hitP: 0.5, side: -1 });
assert.ok(rig.bones.armR.rotation.x < -1, 'right arm punches forward');
assert.ok(Math.abs(rig.bones.armL.rotation.x) < 1, 'the other arm guards');
poseDemon(rig, { state: 'attack', move: jab, p: 0.62, hitP: 0.5, side: 1 });
assert.ok(rig.bones.armL.rotation.x < -1, 'left arm punches when side = +1');
poseDemon(rig, { state: 'attack', move: kick, p: 0.62, hitP: 0.5, side: -1 });
assert.ok(rig.bones.thighR.rotation.x < -1, 'right leg kicks forward');
poseDemon(rig, { state: 'attack', move: jab, p: 0.25, hitP: 0.5, side: -1 });
assert.ok(rig.bones.foreR.rotation.x < -0.5, 'wind-up folds the elbow');
poseDemon(rig, { state: 'attack', move: jab, p: 0.999, hitP: 0.5, side: -1 });
assert.ok(Math.abs(rig.bones.armR.rotation.x) < 0.3, 'arm relaxes after the blow');
poseDemon(rig, { state: 'idle', t: 0, walkT: Math.PI / 2, walkW: 1 });
assert.ok(rig.bones.thighL.rotation.x < -0.5 && rig.bones.thighR.rotation.x > 0.5, 'legs scissor while walking');
poseDemon(rig, { state: 'idle', t: 0, walkT: 0, walkW: 0 });
assert.ok(Math.abs(rig.bones.thighL.rotation.x) < 0.01, 'standing still: legs at rest');
console.log('demon rig ok');
