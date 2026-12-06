// Plain-node checks of src/quality.js:  node scripts/test-quality.mjs
import assert from 'node:assert/strict';
import { AdaptiveRes, ratioRange, MODES } from '../src/quality.js';

// ---- range ----
assert.deepEqual(ratioRange(3), { min: 1.05, max: 1.75 });
assert.deepEqual(ratioRange(1), { min: 0.75, max: 1 });
assert.ok(ratioRange(1.2).min <= ratioRange(1.2).max);
assert.deepEqual(MODES, ['auto', 'high', 'low']);

const feed = (q, fps, secs) => { const out = []; for (let t = 0; t < secs; t += 1 / fps) { const r = q.update(1 / fps); if (r !== null) out.push(+r.toFixed(2)); } return out; };

// ---- HIGH / LOW are fixed and never adapt ----
{
  const h = new AdaptiveRes(3, 'high'), l = new AdaptiveRes(3, 'low');
  assert.equal(h.ratio, 1.75); assert.equal(l.ratio, 1.05);
  assert.deepEqual(feed(h, 15, 20), []); assert.deepEqual(feed(l, 15, 20), []);
  assert.equal(new AdaptiveRes(3, 'nonsense').mode, 'auto');
}
// ---- AUTO: starts at full quality, ignores the warm-up, then steps down while the fps is low, never below the floor ----
{
  const q = new AdaptiveRes(3, 'auto');
  assert.equal(q.ratio, 1.75);
  assert.deepEqual(feed(q, 20, 2.5), [], 'no change during warm-up');
  const down = feed(q, 20, 30);
  assert.ok(down.length >= 3 && down.every((v, i) => i === 0 || v < down[i - 1]), 'steps down: ' + down);
  assert.equal(q.ratio, 1.05, 'stops at the floor');
  assert.ok(Math.min(...down) >= 1.05);
}
// ---- AUTO: smooth 60 fps keeps full quality; recovers after a heavy spell ----
{
  const q = new AdaptiveRes(3, 'auto');
  assert.deepEqual(feed(q, 60, 20), [], 'a fast phone is never touched');
  feed(q, 20, 12); assert.ok(q.ratio < 1.75);
  const up = feed(q, 60, 40);
  assert.ok(up.length >= 1 && q.ratio === 1.75, 'goes back up to the cap: ' + up);
}
// ---- AUTO: between the thresholds nothing changes (no flicker), changes are at least `cooldown` apart, hitches are ignored ----
{
  const q = new AdaptiveRes(3, 'auto');
  assert.deepEqual(feed(q, 47, 20), [], '47 fps is acceptable: stay put');
  const q2 = new AdaptiveRes(3, 'auto'); feed(q2, 60, 3.1);
  assert.equal(q2.update(2), null, 'one long hitch does nothing');
  const q3 = new AdaptiveRes(3, 'auto'), times = []; let t = 0;
  for (; t < 20; t += 1 / 20) if (q3.update(1 / 20) !== null) times.push(t);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 1.9, 'cooldown between changes');
  // switching mode resets
  q3.setMode('high'); assert.equal(q3.ratio, 1.75);
  q3.setMode('auto'); assert.equal(q3.ratio, 1.75); assert.equal(q3.update(0.05), null);
}
console.log('quality tests passed');
