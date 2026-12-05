import assert from 'node:assert/strict';
import { createRpg, createStamina, xpNeed, MAX_LEVEL, STAT_MAX } from '../src/rpg.js';

const r = createRpg(() => 0.99);
assert.equal(r.level, 1); assert.equal(r.maxHp(), 100); assert.equal(r.power(), 1);
assert.equal(r.reward('deer'), 0); assert.equal(r.xp, 15); assert.equal(r.counts.deer, 1);
assert.equal(r.reward('guard'), 3); assert.equal(r.level, 4); assert.equal(r.points, 9);
assert.equal(r.spend('vit', 5), 5); assert.equal(r.spend('str', 5), 4); assert.equal(r.points, 0); assert.equal(r.spend('def'), 0);
assert.equal(r.maxHp(), 123);
const copy = createRpg(); copy.load(JSON.parse(JSON.stringify(r.save()))); assert.deepEqual(copy.save(), r.save());
copy.load(undefined); assert.equal(copy.level, 1); assert.equal(copy.points, 0);
copy.load({ level: 999, points: 99999, stats: { str: 500 } }); assert.equal(copy.level, MAX_LEVEL); assert.equal(copy.stats.str, STAT_MAX); assert.equal(copy.points, 197);
r.reward('guard', 100000); assert.equal(r.level, MAX_LEVEL); assert.equal(r.xp, 0);
assert.equal(createRpg(() => 0.99).hurt(20), 20);
let total = 0; for (let l = 1; l < MAX_LEVEL; l++) total += xpNeed(l);
const s = createStamina(); for (let i = 0; i < 200; i++) s.step(0.1, true, 100); assert.ok(s.tired || s.value < 30);
for (let i = 0; i < 100; i++) s.step(0.1, false, 100); assert.equal(s.value, 100); assert.equal(s.tired, false);
console.log('rpg tests passed (total XP to level 100: ' + total + ')');
