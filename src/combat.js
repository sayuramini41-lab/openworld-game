// Hand-to-hand combat rules. Pure JS (no three.js), so it can be unit-tested with plain node (see scripts/test-combat.mjs).
//
// The player has 8 punches and 8 kicks. Which one is thrown depends on where the joystick points when the
// PUNCH / KICK button is pressed (joystick screen directions, as in the in-game guides):
//
//          up-back   up   up-forward          forward = joystick right
//             back  neutral  forward          back    = joystick left
//         down-back  down  down-forward
//
// aim / thigh / shin are limb directions in hero space (x = hero's left, y = up, z = forward) used to pose the rig.

export const STICK_DEAD = 0.35;

const DIRS = ['fwd', 'upfwd', 'up', 'upback', 'back', 'downback', 'down', 'downfwd'];

// joystick (mx right, mz down, both -1..1) -> one of 9 directions
export function stickDir(mx, mz) {
  if (Math.hypot(mx, mz) < STICK_DEAD) return 'neutral';
  const a = Math.atan2(-mz, mx);                                   // 0 = right, +90deg = up
  const k = Math.round(a / (Math.PI / 4));                         // -4..4
  return DIRS[((k % 8) + 8) % 8];
}

const P = (id, name, dmg, range, windup, dur, aim, extra = {}) =>
  ({ id, name, kind: 'punch', dmg, range, windup, dur, cd: 0.04, aim, ...extra });
const K = (id, name, dmg, range, windup, dur, thigh, shin, extra = {}) =>
  ({ id, name, kind: 'kick', dmg, range, windup, dur, cd: 0.08, thigh, shin, ...extra });

export const PUNCHES = {
  fwd:      P('punch-front',   'FRONT PUNCH',   10, 2.0, 0.12, 0.30, [0, 0.05, 1]),
  back:     P('punch-back',    'BACK PUNCH',    14, 2.0, 0.24, 0.48, [0, 0.05, 1], { spin: true }),     // spinning back-fist
  up:       P('punch-up',      'UP PUNCH',      12, 1.9, 0.14, 0.36, [0, 1, 0.35], { launch: true }),   // uppercut
  down:     P('punch-down',    'DOWN PUNCH',     9, 2.2, 0.14, 0.34, [0, -0.6, 0.8]),
  neutral:  P('punch-neutral', 'JAB',            7, 1.8, 0.09, 0.24, [0, 0.1, 1]),
  upback:   P('punch-side',    'SIDE PUNCH',    11, 2.1, 0.14, 0.32, [-0.8, 0.05, 0.6]),
  upfwd:    P('punch-high',    'HIGH PUNCH',    13, 2.2, 0.16, 0.34, [0, 0.6, 1]),
  downfwd:  P('punch-low',     'LOW PUNCH',     10, 2.2, 0.14, 0.34, [0, -0.4, 1])
};
PUNCHES.downback = PUNCHES.down;   // the guide has no down-back punch: closest move

export const KICKS = {
  fwd:      K('kick-front',    'FRONT KICK',    16, 2.5, 0.18, 0.42, [0, 0.5, 1],   [0, 0.3, 1]),
  back:     K('kick-back',     'BACK KICK',     22, 2.5, 0.28, 0.58, [0, 0.4, 1],   [0, 0.2, 1],   { spin: true }),
  up:       K('kick-up',       'UP KICK',       18, 2.2, 0.20, 0.46, [0, 1, 0.6],   [0, 1, 0.5],   { launch: true }),
  down:     K('kick-down',     'DOWN KICK',     14, 2.6, 0.20, 0.44, [0, -0.2, 1],  [0, -0.4, 1]),
  neutral:  K('kick-neutral',  'KICK',          12, 2.3, 0.14, 0.34, [0, 0.4, 1],   [0, 0.15, 1]),
  upfwd:    K('kick-upfwd',    'HIGH KICK',     20, 2.6, 0.22, 0.48, [0, 0.9, 1],   [0, 0.8, 1]),
  upback:   K('kick-upback',   'SPIN KICK',     24, 2.6, 0.30, 0.62, [0, 0.9, 0.8], [0, 0.8, 0.8], { spin: true }),
  downfwd:  K('kick-downfwd',  'LOW KICK',      15, 2.7, 0.18, 0.42, [0, -0.1, 1],  [0, -0.5, 1])
};
KICKS.downback = KICKS.down;       // not in the guide either

export function pickMove(kind, dir) {
  return (kind === 'kick' ? KICKS : PUNCHES)[dir] || (kind === 'kick' ? KICKS.neutral : PUNCHES.neutral);
}

// One fighter's attack timer. A move "hits" once, at move.windup seconds, and ends at move.dur.
export class Striker {
  constructor() { this.move = null; this.t = 0; this.hitDone = false; this.cd = 0; }
  get active() { return !!this.move; }
  get p() { return this.move ? Math.min(1, this.t / this.move.dur) : 0; }
  get hitP() { return this.move ? this.move.windup / this.move.dur : 1; }
  // chain: a new move may cancel the last one once it has landed and is mostly finished (combos)
  start(move, chain = false) {
    if (this.move) {
      if (!chain || !this.hitDone || this.p < 0.7) return false;
    } else if (this.cd > 0) return false;
    this.move = move; this.t = 0; this.hitDone = false;
    return true;
  }
  cancel() { this.move = null; this.t = 0; this.hitDone = false; }
  update(dt) {
    this.cd = Math.max(0, this.cd - dt);
    const out = { hit: null, done: false };
    if (!this.move) return out;
    this.t += dt;
    if (!this.hitDone && this.t >= this.move.windup) { this.hitDone = true; out.hit = this.move; }
    if (this.t >= this.move.dur) { this.cd = this.move.cd || 0; this.move = null; this.t = 0; out.done = true; }
    return out;
  }
}

// Hits that follow each other within `window` seconds build a combo: +15% damage per extra hit, up to +75%.
export class Combo {
  constructor(window = 1.0) { this.window = window; this.n = 0; this.t = 0; }
  get mult() { return this.n <= 1 ? 1 : 1 + 0.15 * Math.min(this.n - 1, 5); }
  hit() { this.n = this.t > 0 ? this.n + 1 : 1; this.t = this.window; return this.mult; }
  reset() { this.n = 0; this.t = 0; }
  update(dt) { if (this.t > 0) { this.t -= dt; if (this.t <= 0) this.n = 0; } }
}

// ---------------------------------------------------------------------------------------------------------------
// The demon guardian of the fire gate.
export const GUARD = {
  maxHp: 360,
  speed: 3.6,          // m/s when chasing
  aggroR: 13,          // starts fighting when the player gets this close
  leash: 9,            // never walks further than this from his post
  resetR: 28,          // the player ran away: he returns to his post and heals
  radius: 0.95,        // body radius (the player cannot walk through him)
  attackR: 2.4         // closes in to this distance before attacking
};

const GM = (id, name, dmg, range, windup, dur, extra = {}) => ({ id, name, kind: 'punch', dmg, range, windup, dur, cd: 0.4, ...extra });
export const GUARD_MOVES = {
  jab:   GM('g-jab',   'JAB',        8, 2.7, 0.42, 0.80, { aim: [0, 0.1, 1] }),
  hook:  GM('g-hook',  'HEAVY HOOK', 14, 2.9, 0.58, 1.00, { aim: [-0.7, 0.1, 0.8], heavy: true }),
  kick:  { id: 'g-kick', name: 'KICK', kind: 'kick', dmg: 12, range: 3.0, windup: 0.50, dur: 0.88, cd: 0.4, thigh: [0, 0.5, 1], shin: [0, 0.3, 1] },
  spin:  { id: 'g-spin', name: 'SPIN KICK', kind: 'kick', dmg: 18, range: 3.4, windup: 0.72, dur: 1.18, cd: 0.5, spin: true, heavy: true, thigh: [0, 0.9, 0.8], shin: [0, 0.8, 0.8] }
};
const ATTACK_BAG = ['jab', 'jab', 'hook', 'kick', 'kick', 'spin'];

// What the guardian wants to do each frame. update() returns:
//   act  - 'none' | 'chase' | 'home' | 'lunge' | 'retreat' | 'knock'   (the world code moves him)
//   hit  - the move that just landed on the player (distance already checked), or null
export class GuardBrain {
  constructor(rng = Math.random) { this.rng = rng; this.striker = new Striker(); this.reset(); }
  reset(grace = 0) {
    this.hp = GUARD.maxHp; this.state = 'idle'; this.t = 0; this.aggro = false; this.grace = grace;
    this.farT = 0; this.cur = null; this.striker.cancel();
  }
  get alive() { return this.state !== 'dead'; }
  get enraged() { return this.hp < GUARD.maxHp * 0.5; }
  // dmg from a player move. Returns null when already dead, else { killed, staggered, launched }
  hurt(dmg, move) {
    if (this.state === 'dead') return null;
    this.hp = Math.max(0, this.hp - dmg);
    this.aggro = true; this.grace = 0;
    if (this.hp <= 0) { this.state = 'dead'; this.t = 0; this.striker.cancel(); return { killed: true, staggered: true, launched: !!(move && move.launch) }; }
    // super armour: a heavy attack that is already winding up cannot be interrupted
    const armored = this.state === 'attack' && this.cur && this.cur.heavy && this.striker.t > this.cur.windup * 0.45;
    if (armored) return { killed: false, staggered: false, launched: false };
    const launched = !!(move && move.launch);
    this.striker.cancel(); this.state = 'stagger'; this.t = launched ? 0.85 : 0.3;
    return { killed: false, staggered: true, launched };
  }
  pick() { return GUARD_MOVES[ATTACK_BAG[Math.floor(this.rng() * ATTACK_BAG.length)]]; }
  update(dt, dist) {
    const out = { act: 'none', hit: null };
    if (this.state === 'dead') { this.t += dt; return out; }
    if (this.grace > 0) { this.grace -= dt; if (this.state === 'idle') return out; }
    const speedMul = this.enraged ? 1.3 : 1;

    if (this.aggro && dist > GUARD.resetR) {              // the player left: go home, heal up
      this.farT += dt;
      if (this.farT > 4) this.reset();
    } else this.farT = 0;

    switch (this.state) {
      case 'idle':
        if (!this.aggro && dist < GUARD.aggroR) this.aggro = true;
        if (this.aggro) this.state = 'chase';
        else out.act = 'home';
        break;
      case 'chase':
        if (dist > GUARD.attackR + 0.4) { out.act = 'chase'; break; }
        this.cur = this.pick(); this.striker.cd = 0; this.striker.start(this.cur); this.state = 'attack';   // pauses between moves come from 'recover'
        break;
      case 'attack': {
        const r = this.striker.update(dt * speedMul);
        // lunge in during the second half of the wind-up
        if (this.striker.move && this.striker.t > this.cur.windup * 0.4 && this.striker.t < this.cur.windup) out.act = 'lunge';
        if (r.hit && dist <= r.hit.range + 0.4) out.hit = r.hit;
        if (r.done) { this.state = 'recover'; this.t = (0.35 + this.rng() * 0.45) / speedMul; this.retreat = this.rng() < 0.4; }
        break;
      }
      case 'recover':
        out.act = this.retreat && dist < 2.2 ? 'retreat' : 'none';
        this.t -= dt; if (this.t <= 0) this.state = 'chase';
        break;
      case 'stagger':
        out.act = 'knock';
        this.t -= dt; if (this.t <= 0) this.state = 'chase';
        break;
    }
    return out;
  }
}
