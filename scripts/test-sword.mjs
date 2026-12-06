// Plain-node checks of src/swordCombat.js:  node scripts/test-sword.mjs
import assert from 'node:assert/strict';
import { SWORD_MOVES, SWORD_TECHNIQUES, ALL_SWORD_MOVES, SwordCombo, swordPose, lungeSpeed, SWORD_READY } from '../src/swordCombat.js';

// ---- the 4 moves are well formed ----
assert.equal(SWORD_MOVES.length, 4);
assert.deepEqual(SWORD_MOVES.map(m => m.name), ['SLASH', 'REVERSE SLASH', 'RISING CUT', 'SKY SPLITTER']);
// ---- 9 joystick directions -> 9 different techniques (like Shadow Fight 2) ----
const DIRS9 = ['neutral', 'fwd', 'back', 'up', 'down', 'upfwd', 'upback', 'downfwd', 'downback'];
assert.equal(new Set(DIRS9.map(d => SWORD_TECHNIQUES[d].id)).size, 9, 'every direction has its own move');
for (const m of ALL_SWORD_MOVES) {
  assert.ok(m.windup > 0 && m.windup < m.dur, m.id + ' timing');
  for (const k of ['chamber', 'hit', 'follow']) assert.equal(m[k].length, 3, m.id + ' ' + k);
  assert.equal(m.twist.length, 3); assert.equal(m.lean.length, 3);
  assert.ok(m.range > 0 && m.dmgMul > 0, m.id + ' stats');
}
assert.ok(SWORD_MOVES[3].dmgMul > SWORD_MOVES[0].dmgMul * 1.5, 'finisher hits hard');
assert.ok(SWORD_MOVES[3].finisher && !SWORD_MOVES[0].finisher);

// ---- pose: blade direction is unit length, starts and ends at ready, passes through the hit direction at impact ----
const len = v => Math.hypot(...v);
for (const m of ALL_SWORD_MOVES) {
  for (let p = 0; p <= 1.0001; p += 0.05) {
    const s = swordPose(m, p);
    assert.ok(Math.abs(len(s.dir) - 1) < 1e-6, m.id + ' unit dir at ' + p);
    assert.ok(s.drive >= 0 && s.drive <= 1.0001, m.id + ' drive');
  }
  const a = swordPose(m, 0), z = swordPose(m, 1);
  for (let i = 0; i < 3; i++) { assert.ok(Math.abs(a.dir[i] - SWORD_READY.dir[i]) < 1e-6); assert.ok(Math.abs(z.dir[i] - SWORD_READY.dir[i]) < 1e-6); }
  const hit = swordPose(m, m.windup / m.dur), hn = len(m.hit);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(hit.dir[i] - m.hit[i] / hn) < 1e-6, m.id + ' impact dir');
}
// slash 1 sweeps right -> left, reverse slash sweeps left -> right
assert.ok(swordPose(SWORD_MOVES[0], 0.45).dir[0] < swordPose(SWORD_MOVES[0], 0.9).dir[0] + 1);
assert.ok(SWORD_MOVES[0].chamber[0] < 0 && SWORD_MOVES[0].follow[0] > 0);
assert.ok(SWORD_MOVES[1].chamber[0] > 0 && SWORD_MOVES[1].follow[0] < 0);

// ---- the combo: one hit per move at windup, then it chains 1 -> 2 -> 3 -> 4 ----
function run(c, secs, dt = 1 / 60, pressWhen = () => false) {
  const log = [];
  for (let t = 0; t < secs; t += dt) {
    if (pressWhen(t, c)) c.press();
    const r = c.update(dt);
    if (r.started) log.push(['start', r.started.id, +t.toFixed(2)]);
    if (r.hit) log.push(['hit', r.hit.id, +t.toFixed(2)]);
    if (r.done) log.push(['done', null, +t.toFixed(2)]);
  }
  return log;
}
{
  const c = new SwordCombo();
  assert.deepEqual(run(c, 0.5), [], 'idle does nothing');
  c.press();
  const log = run(c, 1.0);
  assert.deepEqual(log.map(l => l[0] + ':' + l[1]), ['start:sword-slash', 'hit:sword-slash', 'done:null'], 'single tap = single slash, exactly one hit');
  assert.ok(Math.abs(log[1][2] - 0.14) < 0.05, 'hit lands at the wind-up time');
}
{
  const c = new SwordCombo();
  const log = run(c, 4, 1 / 60, () => true);       // button held down
  const hits = log.filter(l => l[0] === 'hit').map(l => l[1]);
  assert.deepEqual(hits.slice(0, 5), ['sword-slash', 'sword-reverse', 'sword-rising', 'sword-overhead', 'sword-slash'], 'held button chains the full combo then restarts');
}
{
  // tapping again inside the chain window continues the combo; waiting too long restarts it
  const c = new SwordCombo();
  c.press(); run(c, 0.2);            // into move 1, past impact
  c.press();                         // buffered press during move 1
  const l1 = run(c, 0.6);
  assert.ok(l1.some(l => l[0] === 'hit' && l[1] === 'sword-reverse'), 'buffered press continues to move 2');
  run(c, 1.5);                       // let everything finish and the chain window expire
  assert.equal(c.step, 0, 'chain resets after the window');
  c.press();
  assert.ok(run(c, 0.3).some(l => l[0] === 'start' && l[1] === 'sword-slash'), 'restarts at move 1');
}
{
  // cannot cancel before the blow has landed
  const c = new SwordCombo();
  c.press(); c.update(0.01);
  c.press(); const r = c.update(0.01);
  assert.equal(r.started, null);
  assert.equal(c.move.id, 'sword-slash');
}
{
  // hit stop freezes the clock; finisher cannot be chain-cancelled and ends with a cooldown
  const c = new SwordCombo();
  c.press(); c.update(0.01); const t0 = c.t; c.freeze(0.1); c.update(0.05);
  assert.equal(c.t, t0, 'frozen during hit stop');
  c.cancel(); assert.ok(!c.active);
  c.step = 3; c.chainT = 1; c.press(); c.update(0.01);
  assert.equal(c.move.id, 'sword-overhead');
  const log = run(c, 1.2, 1 / 60, () => true);
  assert.equal(log.filter(l => l[0] === 'hit').length >= 1, true);
  assert.ok(c.step === 0 || c.move, 'after the finisher the combo restarts');
}

// ---- lunge covers the intended distance ----
for (const m of ALL_SWORD_MOVES) {
  const hp = m.windup / m.dur, dt = 0.001; let dist = 0;
  for (let t = 0; t < m.dur; t += dt) dist += lungeSpeed(m, t / m.dur, hp) * dt;
  assert.ok(Math.abs(dist - m.lunge) < 0.03, `${m.id} lunge ${dist.toFixed(2)} vs ${m.lunge}`);
  assert.equal(lungeSpeed(m, hp + 0.01, hp), 0, 'no lunge after impact');
}
// ---- direction picks the move; moves chain into each other and count up ----
{
  const c = new SwordCombo();
  for (const d of DIRS9) {
    c.cancel(); c.cd = 0; c.press(d);
    const r = c.update(0.01);
    assert.equal(r.started.id, SWORD_TECHNIQUES[d].id, 'direction ' + d);
  }
  // fwd then down: second move is the sweep, combo count 2
  const k = new SwordCombo();
  k.press('fwd'); run(k, 0.25);
  k.press('down'); const log = run(k, 0.5);
  assert.ok(log.some(l => l[0] === 'start' && l[1] === 'sword-sweep'));
  assert.equal(k.count, 2, 'combo counts mixed techniques');
  // neutral chain is not advanced by directional moves
  const n = new SwordCombo();
  n.press('fwd'); run(n, 0.25); n.press(); run(n, 0.2);
  assert.equal(n.move && n.move.id, 'sword-slash', 'neutral after a directional move starts the chain at hit 1');
}
console.log('sword tests passed');
