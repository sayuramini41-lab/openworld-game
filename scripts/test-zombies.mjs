// Plain-node checks of src/zombies.js:  node scripts/test-zombies.mjs
import assert from 'node:assert/strict';
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ clearRect() {}, fillRect() {}, set fillStyle(v) {} }) }) };
const THREE = await import('three');
const { createZombies, ZOMBIE } = await import('../src/zombies.js');

const scene = new THREE.Scene();
const tpl = new THREE.Group(); tpl.add(new THREE.Mesh(new THREE.BoxGeometry(1, 3.7, 1)));
const env = { groundAt: () => 5, half: 400, sites: [], avoid: [{ x: 0, z: 0, r: 100 }], blocked: null, walk: null };
const coins = [];
const Z = createZombies(scene, { tpl, clip: null, footY: 0 }, env, p => coins.push(p));
assert.ok(Z.zombies.length >= ZOMBIE.packs * ZOMBIE.packMin, 'packs spawned');
assert.ok(Z.zombies.every(z => Math.hypot(z.x, z.z) > 100), 'nobody spawns near the avoid zone');

// the nearest zombie notices the player, walks up and hits him
const z0 = Z.zombies[0];
const player = { x: z0.x + 20, y: 5, z: z0.z };
for (const o of Z.zombies) if (o !== z0 && Math.hypot(o.x - z0.x, o.z - z0.z) > 40) o.alive = false;   // keep it simple
let hit = null, t = 0;
while (!hit && t < 15) { const h = Z.update(0.05, player, null); t += 0.05; if (h.length) hit = h[0]; }
assert.ok(hit, 'zombie reaches the player and attacks');
assert.equal(hit.dmg, ZOMBIE.dmg);
assert.ok(t < 8, 'chase takes a sensible time: ' + t);

// they do not hit through the cooldown: next hit is at least atkCd later
let hits = 0; for (let i = 0; i < 20; i++) hits += Z.update(0.05, player, null).length;   // 1 second
assert.ok(hits <= 1, 'attack cooldown respected');

// melee: katana (34) x5 kills a 150 hp zombie, drops exactly one coin
Z.update(0.016, { x: z0.x, y: 5, z: z0.z - 3 }, null);
const face = Math.atan2(z0.x - (z0.x), z0.z - (z0.z - 3));
let killed = false, n = 0;
while (!killed && n < 10) { const r = Z.hitMelee(z0.x, z0.z - 3, face, 2.6, 34); n++; assert.ok(r, 'katana connects'); killed = r.killed; }
assert.equal(n, 5); assert.equal(coins.length, 1); assert.equal(z0.alive, false);

// bullets: body hit and headshot bonus
const z1 = Z.zombies.find(z => z.alive) || (() => { const z = Z.zombies[1]; z.alive = true; z.hp = ZOMBIE.hp; return z; })();
Z.update(0.016, { x: z1.x, y: 5, z: z1.z - 10 }, null);
const body = Z.hitBullet({ x: z1.x, y: z1.y + 1.2, z: z1.z - 5 }, { x: z1.x, y: z1.y + 1.2, z: z1.z + 5 }, 10);
assert.ok(body && !body.head && z1.hp === ZOMBIE.hp - 10);
const head = Z.hitBullet({ x: z1.x, y: z1.y + 3.1, z: z1.z - 5 }, { x: z1.x, y: z1.y + 3.1, z: z1.z + 5 }, 10);
assert.ok(head && head.head && z1.hp === ZOMBIE.hp - 25);
assert.equal(Z.hitBullet({ x: z1.x + 6, y: z1.y + 1, z: z1.z - 5 }, { x: z1.x + 6, y: z1.y + 1, z: z1.z + 5 }, 10), null, 'miss to the side');

// an eagle high above is out of reach
const sky = { x: z1.x + 2, y: 40, z: z1.z };
let hurt = 0; for (let i = 0; i < 200; i++) hurt += Z.update(0.05, sky, null).length;
assert.equal(hurt, 0);

// ---- the real world: every zombie lives on Palm Isle and can never leave it ----
const { heightAt, REGIONS, HALF } = await import('../src/world.js');
const { findIsland } = await import('../src/zombies.js');
const reg = REGIONS.find(r => r.id === 'isle');
const isle = findIsland(heightAt, reg.cx, reg.cz);
assert.ok(isle.size > 300 && isle.size < 3000, 'island found, size ' + isle.size);
assert.ok(!isle.inside(-34, -7), 'mainland is not the zombie island');
const real = { groundAt: heightAt, half: HALF, sites: [], avoid: [], inside: isle.inside, cx: isle.cx, cz: isle.cz, radius: reg.R + 15 };
const R = createZombies(new THREE.Scene(), { tpl, clip: null, footY: 0 }, real);
assert.ok(R.zombies.length >= 6, 'zombies on the island: ' + R.zombies.length);
assert.ok(R.zombies.every(z => isle.inside(z.x, z.z)), 'all spawn on the island');
const mainland = { x: -34, y: 5, z: -7 };
// a player standing in the water next to the island pulls them to the shore, but they must not step into the sea
const shore = { x: reg.cx - 70, y: 1, z: reg.cz };
for (let i = 0; i < 4000; i++) R.update(0.05, i % 2 ? shore : { x: reg.cx + 70, y: 1, z: reg.cz + 30 }, null);
assert.ok(R.zombies.every(z => isle.inside(z.x, z.z)), 'nobody left the island after 200 s of chasing');
for (let i = 0; i < 200; i++) R.update(0.05, mainland, null);
assert.ok(R.zombies.every(z => z.state === 'wander' || !z.alive), 'mainland player is never hunted');
console.log('zombie tests passed (' + R.zombies.length + ' zombies on Palm Isle, ' + isle.size * 9 + ' m2)');
