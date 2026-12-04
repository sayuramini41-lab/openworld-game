// Plain-node checks of src/skyFloor.js:  node scripts/test-sky.mjs
import assert from 'node:assert/strict';
const { SKY_ISLE, skyHeight, skyFloorAt, skyCanStep, inSkyRock } = await import('../src/skyFloor.js');
const { x: cx, z: cz } = SKY_ISLE;
const top = skyHeight(cx, cz);
assert.ok(top !== null && top > 100, 'island centre has ground');
assert.equal(skyFloorAt(cx, cz, 7), null, 'someone on the mainland below is not lifted');
assert.equal(skyFloorAt(cx, cz, top + 5), top);
assert.ok(inSkyRock(cx, cz, top - 10) && !inSkyRock(cx, cz, top + 1) && !inSkyRock(cx, cz, 40));

// random walks on foot (same rule as the game, running speed at 20 fps) never leave the island or sink into it
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
let x = cx, z = cz, y = top, a = 0, moved = 0, jump = 0;   // jump = extra height from the JUMP button
for (let n = 0; n < 200000; n++) {
  if (n % 60 === 0) a = rnd() * 6.283;
  const dx = Math.sin(a), dz = Math.cos(a), step = 0.7;
  if (skyCanStep(x + dx * step, z + dz * step, y + jump, x, z) && skyCanStep(x + dx * (step + 0.6), z + dz * (step + 0.6), y + jump, x, z)) { x += dx * step; z += dz * step; moved++; }
  else { a = rnd() * 6.283; jump = rnd() < 0.2 ? 1.5 : 0; }
  const f = skyFloorAt(x, z, y + jump);
  assert.ok(f !== null, `fell off at ${x.toFixed(1)}, ${z.toFixed(1)}, ${y.toFixed(1)}`);
  y = f; if (n % 5 === 0) jump = 0;
}
assert.ok(moved > 100000, 'can actually walk around: ' + moved);
const { SKY_TEMPLE: T, inSkyTemple } = await import('../src/skyFloor.js');
assert.ok(!skyCanStep(T.x, T.z, T.y, T.x - T.half - 1, T.z), 'cannot walk into the temple');
assert.ok(skyCanStep(T.x - 1, T.z, T.y, T.x, T.z), 'someone inside its square can walk out');
console.log('sky island tests passed');
