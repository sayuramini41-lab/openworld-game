// Plain-node checks of src/combat.js:  node scripts/test-combat.mjs
import assert from 'node:assert/strict';
import { stickDir, pickMove, pickKickTechnique, KickSequence, GRAB_AND_KICK, KICK_TECHNIQUES, PUNCHES, KICKS, Striker, Combo, GuardBrain, GUARD, GUARD_MOVES } from '../src/combat.js';

// ---- joystick -> direction (mx right, mz down) ----
const dirs = [
  [0, 0, 'neutral'], [0.1, 0.1, 'neutral'],
  [1, 0, 'fwd'], [-1, 0, 'back'], [0, -1, 'up'], [0, 1, 'down'],
  [0.8, -0.8, 'upfwd'], [-0.8, -0.8, 'upback'], [0.8, 0.8, 'downfwd'], [-0.8, 0.8, 'downback']
];
for (const [mx, mz, want] of dirs) assert.equal(stickDir(mx, mz), want, `stick ${mx},${mz}`);

// ---- all 8 punches / 8 kicks of the guides exist and are distinct ----
const punchNames = ['FRONT PUNCH', 'BACK PUNCH', 'UP PUNCH', 'DOWN PUNCH', 'JAB', 'SIDE PUNCH', 'HIGH PUNCH', 'LOW PUNCH'];
const kickNames = ['FRONT KICK', 'BACK KICK', 'UP KICK', 'DOWN KICK', 'KICK', 'HIGH KICK', 'SPIN KICK', 'LOW KICK'];
const seen = d => new Set(['fwd', 'back', 'up', 'down', 'neutral', 'upfwd', 'upback', 'downfwd'].map(k => pickMove(d, k).name));
assert.deepEqual([...seen('punch')].sort(), [...punchNames].sort());
assert.deepEqual([...seen('kick')].sort(), [...kickNames].sort());
assert.equal(pickMove('punch', 'downback').id, PUNCHES.down.id);
assert.equal(pickMove('kick', 'nonsense').id, KICKS.neutral.id);
for (const m of [...Object.values(PUNCHES), ...Object.values(KICKS)]) {
  assert.ok(m.windup > 0 && m.windup < m.dur, m.id + ' timing');
  assert.ok(m.kind === 'punch' ? m.aim : m.thigh && m.shin, m.id + ' limb aim');
}

// ---- striker: one hit per move, at the wind-up time; chaining only after the hit ----
{
  const s = new Striker(), m = PUNCHES.fwd;
  assert.ok(s.start(m));
  assert.ok(!s.start(m), 'cannot restart mid-move');
  let hits = 0, t = 0;
  while (s.active && t < 2) { const r = s.update(0.01); if (r.hit) { hits++; assert.ok(Math.abs(t - m.windup) < 0.02, 'hit time ' + t); } t += 0.01; }
  assert.equal(hits, 1);
  assert.ok(!s.active);
  // chain
  s.update(0.5);
  assert.ok(s.start(m));
  s.update(m.windup + 0.001);                      // landed, but not finished enough
  assert.ok(!s.start(KICKS.fwd, true), 'too early to chain');
  s.update((m.dur - m.windup) * 0.6);              // now past 70%
  assert.ok(s.start(KICKS.fwd, true), 'chain after the hit');
  assert.equal(s.move.id, KICKS.fwd.id);
}



// ---- expanded mobile kick techniques and repeat-tap combos ----
{
  const expected = ['HIGH KICK','FRONT KICK','BACK KICK','SPINNING JUMP KICK','SWEEP KICK',
    'FRONT JUMP KICK','LOW KICK','AXE KICK','HORSE KICK'];
  const dirs = ['neutral','fwd','back','up','down','upfwd','downfwd','upback','downback'];
  assert.deepEqual(dirs.map(d => pickKickTechnique(d).name), expected);
  assert.equal(pickKickTechnique('neutral', 2).name, 'HIGH KNEE KICK');
  assert.equal(pickKickTechnique('down', 2).name, 'DOUBLE SWEEP KICK');
  assert.equal(pickKickTechnique('down', 3).name, 'SWEEP KICK TO THE HEAD');
  assert.equal(pickKickTechnique('up', 2).name, 'JUMPING DOUBLE SPIN KICK');
  assert.equal(pickKickTechnique('upfwd', 2).name, 'SHORT JUMP KICK');
  assert.equal(pickKickTechnique('downfwd', 2).name, 'KNEE KICK');
  assert.equal(pickKickTechnique('upback', 2).name, 'KICK FLIP');
  assert.equal(pickKickTechnique('back', 2).name, 'TWO LEG JUMP KICK');
  assert.equal(pickKickTechnique('fwd', 2).name, 'DOUBLE KICK');
  assert.equal(pickKickTechnique('fwd', 3).name, 'SWOOP TRIPLE KICK');
  assert.equal(GRAB_AND_KICK.name, 'GRAB AND KICK');
  const seq = new KickSequence(0.85);
  assert.equal(seq.peek('down').name, 'SWEEP KICK');
  seq.commit('down'); assert.equal(seq.peek('down').name, 'DOUBLE SWEEP KICK');
  seq.update(0.9); assert.equal(seq.peek('down').name, 'SWEEP KICK');
}

// ---- every punch and kick has a valid keyframed animation ----
{
  const { MOVE_POSES, LIMBS, samplePose } = await import('../src/fightPoses.js');
  const moves = [...Object.values(PUNCHES), GRAB_AND_KICK];
  for (const d of ['neutral','fwd','back','up','down','upfwd','downfwd','upback','downback']) for (const n of [1, 2, 3]) moves.push(pickKickTechnique(d, n));
  for (const m of moves) {
    assert.ok(MOVE_POSES[m.id], 'no animation for ' + m.id);
    for (let p = 0; p <= 1.0001; p += 0.02) {
      const k = samplePose(m.id, p, m.windup / m.dur);
      assert.ok([k.yaw, k.pitch, k.jump, ...LIMBS.flatMap(l => k[l])].every(Number.isFinite), m.id + ' at ' + p);
    }
    const end = samplePose(m.id, 1, m.windup / m.dur);   // ends facing the same way, upright, on the ground
    assert.ok(Math.abs(Math.sin(end.yaw / 2)) < 1e-6 && Math.abs(Math.sin(end.pitch / 2)) < 1e-6 && end.jump === 0, m.id + ' end');
  }
}

// ---- combo ----
{
  const c = new Combo(1.0);
  assert.equal(c.hit(), 1);
  c.update(0.5); assert.ok(c.hit() > 1); assert.equal(c.n, 2);
  c.update(0.5); c.hit(); c.update(0.2); c.hit(); c.update(0.2); c.hit(); c.update(0.2); c.hit(); c.update(0.2); c.hit();
  assert.ok(Math.abs(c.mult - 1.75) < 1e-9, 'capped at +75%: ' + c.mult);
  c.update(1.5); assert.equal(c.n, 0);
}

// ---- guardian ----
function seeded(seed) { let a = seed; return () => (a = (a * 1664525 + 1013904223) >>> 0) / 4294967296; }
{
  const g = new GuardBrain(seeded(7));
  assert.equal(g.update(0.1, 50).act, 'home');                     // far away: stays at his post
  assert.equal(g.state, 'idle');
  g.update(0.1, GUARD.aggroR - 1); assert.equal(g.state, 'chase'); // player comes close
  assert.equal(g.update(0.1, 8).act, 'chase');
  // close enough: he attacks, and the blow only lands if the player stays in reach
  let landed = 0, started = false;
  for (let i = 0; i < 400; i++) {
    const r = g.update(0.016, 2.0);
    if (g.state === 'attack') started = true;
    if (r.hit) { landed++; assert.ok(r.hit.dmg > 0); }
  }
  assert.ok(started && landed >= 3, 'guardian attacks a player in reach, landed ' + landed);
  const g2 = new GuardBrain(seeded(3)); g2.update(0.1, 5); let miss = 0;
  for (let i = 0; i < 400; i++) if (g2.update(0.016, 2.0 + 3).hit) miss++;   // player stays out of every move's range
  assert.equal(miss, 0, 'no damage when the player is out of reach');
}
{
  // hurt / stagger / death
  const g = new GuardBrain(seeded(1)); g.update(0.1, 5); g.update(0.1, 5);
  let r = g.hurt(10, PUNCHES.fwd);
  assert.ok(r.staggered && !r.killed && g.hp === GUARD.maxHp - 10);
  assert.equal(g.state, 'stagger');
  assert.equal(g.update(0.1, 2).act, 'knock');
  r = g.hurt(5, PUNCHES.up); assert.ok(r.launched);
  let n = 0; while (g.alive && n++ < 1000) g.hurt(20, KICKS.fwd);
  assert.ok(!g.alive && g.hp === 0, 'guardian can be defeated');
  assert.equal(g.hurt(10, PUNCHES.fwd), null);
  assert.equal(g.update(0.1, 1).act, 'none');
  g.reset(); assert.ok(g.alive && g.hp === GUARD.maxHp);
  // heavy attack in progress is armoured (cannot be interrupted)
  const h = new GuardBrain(() => 0.99); h.update(0.1, 2); h.update(0.1, 2);   // rng .99 -> 'spin'
  assert.equal(h.cur.id, GUARD_MOVES.spin.id);
  h.update(GUARD_MOVES.spin.windup * 0.6, 2);
  assert.ok(!h.hurt(5, PUNCHES.fwd).staggered, 'heavy wind-up is armoured');
  // runs away -> resets and heals
  const f = new GuardBrain(seeded(2)); f.update(0.1, 5); f.hurt(50, PUNCHES.fwd);
  for (let i = 0; i < 400; i++) f.update(0.016, GUARD.resetR + 5);
  assert.equal(f.hp, GUARD.maxHp); assert.equal(f.state, 'idle');
}
// ---- balance: a decent player (alternating punches and kicks, 0.4 s apart) beats him ----
{
  const g = new GuardBrain(seeded(11)); g.update(0.1, 5); const combo = new Combo(); let t = 0, i = 0;
  while (g.alive && t < 60) {
    const m = i % 2 ? KICKS.fwd : PUNCHES.fwd;
    g.hurt(m.dmg * combo.hit(), m); i++;
    for (let k = 0; k < 25; k++) { combo.update(0.016); g.update(0.016, 2); } t += 0.4;
  }
  assert.ok(!g.alive, 'beatable');
  console.log('balance: guardian down after ' + i + ' hits (~' + t.toFixed(1) + ' s)');
}
console.log('combat tests passed');
