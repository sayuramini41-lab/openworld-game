// Plain-node checks of the Emberpeak boss arena (sites.js, thor.js, goblins.js):  node scripts/test-ember.mjs
import assert from 'node:assert/strict';
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {}, fillRect() {}, set fillStyle(v) {} }) }) };
const THREE = await import('three');
const { emberSite, templeSites, flatten, canWalk, EMBER_FLAT_R, EMBER_BLOCK_R } = await import('../src/sites.js');
const { sample, REGIONS } = await import('../src/world.js');
const { rigDemon, skinWeights } = await import('../src/demonRig.js');
const { TITAN, TITAN_MOVES, TITAN_SPEC, poseTitan } = await import('../src/thor.js');
const { GuardBrain } = await import('../src/combat.js');
const { createGoblins, GOBLIN, GOBLIN_HEIGHT } = await import('../src/goblins.js');

// ---- the Sith Temple site: on the volcano island, dry, on a flat pad, not on the normal Emberpeak temple ----
const e = emberSite(), sites = templeSites(), o = { h: 0, biome: 0 };
const volcano = REGIONS.findIndex(r => r.id === 'volcano');
sample(e.x, e.z, o, false);
assert.equal(o.biome, volcano, 'the temple stands on Emberpeak');
assert.ok(e.h >= 2.5, 'above the sea');
assert.ok(Math.hypot(e.x - sites.find(s => s.id === 'volcano').x, e.z - sites.find(s => s.id === 'volcano').z) >= 80, 'away from the normal temple');
for (const [dx, dz] of [[0, 0], [EMBER_FLAT_R - 1, 0], [0, -(EMBER_FLAT_R - 1)], [-15, 15]]) {
  const h = flatten(sites, e.x + dx, e.z + dz, sample(e.x + dx, e.z + dz, o, false).h);
  assert.ok(Math.abs(h - e.h) < 0.01, 'flat pad under the temple: ' + h);
}
// the temple is solid: you cannot walk in, you can walk out
const ground = (x, z) => flatten(sites, x, z, sample(x, z, o, false).h);
assert.equal(canWalk(ground, sites, e.x + EMBER_BLOCK_R + 0.2, e.z, -1, 0, e.h), false, 'blocked at the wall');
assert.equal(canWalk(ground, sites, e.x + EMBER_BLOCK_R - 1, e.z, 1, 0, e.h), true, 'can step out if inside');
assert.equal(canWalk(ground, sites, e.x + EMBER_BLOCK_R + 4, e.z, 1, 0, e.h), true, 'free outside');

// ---- Thor's rig: joints give every part to the right bone ----
const top = (p, name) => assert.equal(skinWeights(p, false, TITAN_SPEC)[0][0], name, JSON.stringify(p) + ' -> ' + name);
top([0, 7.8, 0.2], 'head'); top([0, 5.8, 0], 'spine'); top([2.0, 5.6, 0.2], 'foreL'.replace('fore', 'arm')); top([-2.7, 4.5, 0.9], 'foreR');
top([0.95, 0.6, 0.2], 'shinL'); assert.ok(skinWeights([-0.95, 2.0, 0], false, TITAN_SPEC).some(([b]) => b === 'thighR'), 'the right thigh moves the right upper leg');
const model = new THREE.Group();
for (const [x, y] of [[0, 5], [2.5, 5], [-2.5, 5], [0.9, 1], [-0.9, 1], [0, 8]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1.5, 1), new THREE.MeshBasicMaterial()); m.position.set(x, y, 0); model.add(m); }
const rig = rigDemon(model, TITAN_SPEC);
assert.equal(Object.keys(rig.bones).length, 11); assert.equal(rig.meshes.length, 6);
for (const kind of Object.values(TITAN_MOVES).map(m => m.kind)) for (const p of [0.1, 0.5, 0.7, 0.95]) {   // every attack pose is finite
  poseTitan(rig, { t: 1, state: 'attack', move: { kind }, p, hitP: 0.55, walkW: 0 });
  for (const b of Object.values(rig.bones)) assert.ok([b.rotation.x, b.rotation.y, b.rotation.z].every(Number.isFinite), kind + ' pose is finite');
}
for (const st of ['idle', 'dead', 'stagger']) poseTitan(rig, { t: 2, state: st, walkW: 1, walkT: 1, hitF: 1 });

// ---- the fight: Thor wakes up, hits hard, and can be beaten ----
const brain = new GuardBrain(() => 0.5, TITAN, TITAN_MOVES, ['slash', 'thrust', 'smash', 'sweep']);
assert.equal(brain.hp, TITAN.maxHp);
brain.update(0.1, TITAN.aggroR + 5); assert.equal(brain.aggro, false, 'sleeps while the hero is far');
brain.update(0.1, TITAN.aggroR - 1); assert.equal(brain.aggro, true, 'wakes when the hero comes close');
let dmg = 0, n = 0; for (let i = 0; i < 4000 && dmg < 100; i++) { const r = brain.update(0.02, 2.5); if (r.hit) { dmg += r.hit.dmg; n++; } }
assert.ok(n >= 3 && dmg >= 50, 'Thor connects with his blade: ' + n + ' hits');
assert.ok(Math.max(...Object.values(TITAN_MOVES).map(m => m.dmg)) <= 40, 'no one-shot kill on a 100 hp hero');
let t = 0; while (brain.hp > 0 && t < 600) { brain.hurt(14, { name: 'hit' }); t += 0.5; }   // a 14-damage punch every half second
assert.equal(brain.alive, false); assert.ok(t > 20 && t < 120, 'a boss fight of a sensible length: ' + t + ' s');
const fightT = t;

// ---- goblins: small, quick, in packs around the temple (stand-in template with idle / walk / run clips) ----
const tpl = new THREE.Group(); tpl.add(new THREE.Mesh(new THREE.BoxGeometry(60, 150, 60)));
const clips = { idle: new THREE.AnimationClip('idle', 1, []), walk: new THREE.AnimationClip('walk', 1, []), run: new THREE.AnimationClip('run', 1, []) };
const S = GOBLIN_HEIGHT / 150, spawned = [];
const gEnv = { groundAt: () => 8, half: 400, cx: 0, cz: 0, radius: 70, inside: (x, z) => Math.hypot(x, z) < 70, avoid: [{ x: 0, z: 0, r: 20 }], blocked: null, walk: null };
const G = createGoblins(new THREE.Scene(), { tpl, clips, clip: null, footY: 0, scale: S }, gEnv, p => spawned.push(p));
assert.ok(G.zombies.length >= GOBLIN.packs * GOBLIN.packMin, 'warband spawned: ' + G.zombies.length);
assert.ok(G.zombies.every(z => Math.hypot(z.x, z.z) > 20 && Math.hypot(z.x, z.z) < 75), 'all of them round the temple');
const g0 = G.zombies[0]; for (const o2 of G.zombies) if (o2 !== g0) { o2.alive = false; o2.respawnT = 1e9; }
const pl = { x: g0.x + 25, y: 8, z: g0.z }; let hit = null; t = 0;
while (!hit && t < 10) { const h = G.update(0.05, pl, null); t += 0.05; if (h.length) hit = h[0]; }
assert.ok(hit && hit.dmg === GOBLIN.dmg, 'a goblin runs at the hero and strikes'); assert.equal(g0.cur, g0.actions.run, 'he is playing his run animation');
const face = Math.atan2(g0.x - pl.x, g0.z - pl.z);
let k = 0, killed = false; while (!killed && k < 20) { const r = G.hitMelee(g0.x - Math.sin(face) * 1.5, g0.z - Math.cos(face) * 1.5, face, 1.8, 34); assert.ok(r, 'a punch reaches a 1.55 m goblin'); killed = r.killed; k++; }
assert.equal(k, Math.ceil(GOBLIN.hp / 34)); assert.equal(spawned.length, 1, 'one coin per goblin');
console.log('ember tests passed (Sith Temple at ' + Math.round(e.x) + ', ' + Math.round(e.z) + '; ' + G.zombies.length + ' goblins; Thor falls after ~' + Math.round(fightT) + ' s of punches)');
