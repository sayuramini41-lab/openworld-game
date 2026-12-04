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
for (const o of Z.zombies) if (o !== z0) { o.alive = false; o.respawnT = 1e9; }   // keep it simple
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

// ---- the real world: every zombie lives on Dark Island and can never leave it ----
const { heightAt, HALF, DARK, causeway } = await import('../src/world.js');
const inside = (x, z) => Math.hypot(x - DARK.cx, z - DARK.cz) < DARK.R - 2;
const real = { groundAt: heightAt, half: HALF, sites: [], avoid: [], inside, cx: DARK.cx, cz: DARK.cz, radius: DARK.R };
const R = createZombies(new THREE.Scene(), { tpl, clip: null, footY: 0 }, real);
assert.ok(R.zombies.length >= 30, 'zombies on the island: ' + R.zombies.length);
assert.ok(R.zombies.every(z => inside(z.x, z.z) && heightAt(z.x, z.z) > 1), 'all spawn on dry land on the island');
const a = { x: DARK.cx - 100, y: 1, z: DARK.cz }, b = { x: DARK.cx, y: 5, z: DARK.cz };
for (let i = 0; i < 4000; i++) R.update(0.05, i % 400 < 200 ? a : b, null);
assert.ok(R.zombies.every(z => inside(z.x, z.z)), 'nobody left the island');
R.update(0.05, b, null);
assert.ok(R.zombies.filter(z => z.group.visible).length <= ZOMBIE.maxShown, 'draw cap');
for (let i = 0; i < 200; i++) R.update(0.05, { x: -34, y: 5, z: -7 }, null);
assert.ok(R.zombies.every(z => z.state === 'wander' || !z.alive), 'mainland player is never hunted');

// the causeway can be walked from the mainland to the island
const { canWalk } = await import('../src/sites.js');
const end = causeway(), len = Math.hypot(DARK.cx - end.x, DARK.cz - end.z), ux = (DARK.cx - end.x) / len, uz = (DARK.cz - end.z) / len;
for (let d = 0; d < len; d += 0.5) {
  const x = end.x + ux * d, z = end.z + uz * d;
  assert.ok(heightAt(x, z) > 0.5 && canWalk(heightAt, [], x, z, ux, uz, heightAt(x, z)), 'causeway blocked at ' + d);
}
console.log('zombie tests passed (' + R.zombies.length + ' zombies on Dark Island, causeway from ' + end.x.toFixed(0) + ',' + end.z.toFixed(0) + ')');
