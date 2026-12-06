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



// Expanded mobile kick catalogue. Direction is read from the circular joystick;
// repeated taps in the same direction unlock the multi-hit techniques.
const TK = (id, name, dmg, range, windup, dur, thigh, shin, extra = {}) =>
  ({ id, name, kind: 'kick', dmg, range, windup, dur, cd: 0.1, thigh, shin, ...extra });

export const KICK_TECHNIQUES = {
  neutral: TK('high-kick', 'HIGH KICK', 18, 2.6, 0.2, 0.46, [0, 0.95, 0.45], [0, 0.85, 0.6], { style: 'high' }),
  fwd: TK('front-kick', 'FRONT KICK', 18, 2.9, 0.18, 0.44, [0, 0.48, 1], [0, 0.25, 1], { style: 'front' }),
  back: TK('back-kick', 'BACK KICK', 20, 2.8, 0.25, 0.54, [0, 0.35, 1], [0, 0.2, 1], { spin: true, style: 'back' }),
  up: TK('spinning-jump-kick', 'SPINNING JUMP KICK', 23, 3.0, 0.28, 0.64, [0, 0.85, 0.75], [0, 0.7, 0.8], { spin: true, launch: true, style: 'jump' }),
  down: TK('sweep-kick', 'SWEEP KICK', 17, 2.7, 0.2, 0.48, [0, -0.45, 0.9], [0, -0.8, 0.9], { style: 'sweep' }),
  upfwd: TK('front-jump-kick', 'FRONT JUMP KICK', 22, 3.1, 0.24, 0.58, [0, 0.65, 1], [0, 0.35, 1], { launch: true, style: 'jump' }),
  downfwd: TK('low-kick', 'LOW KICK', 15, 2.8, 0.18, 0.42, [0, -0.15, 1], [0, -0.55, 1], { style: 'low' }),
  upback: TK('axe-kick', 'AXE KICK', 24, 2.7, 0.28, 0.62, [0, 1, 0.1], [0, -0.95, 0.15], { style: 'axe' }),
  downback: TK('horse-kick', 'HORSE KICK', 23, 2.8, 0.28, 0.6, [0, 0.3, -0.9], [0, 0.15, -1], { spin: true, style: 'horse' })
};

export const GRAB_AND_KICK = TK('grab-and-kick', 'GRAB AND KICK', 26, 2.4, 0.28, 0.62,
  [0, 0.55, 0.85], [0, 0.25, 1], { style: 'front', launch: true });

const KICK_CHAINS = {
  neutral: { 2: ['high-knee-kick', 'HIGH KNEE KICK', 21, 'knee'] },
  down: { 2: ['double-sweep-kick', 'DOUBLE SWEEP KICK', 25, 'sweep'], 3: ['sweep-kick-head', 'SWEEP KICK TO THE HEAD', 28, 'sweep'] },
  up: { 2: ['jumping-double-spin-kick', 'JUMPING DOUBLE SPIN KICK', 28, 'jump'],  },
  upback: { 2: ['kick-flip', 'KICK FLIP', 27, 'flip'] },
  upfwd: { 2: ['short-jump-kick', 'SHORT JUMP KICK', 23, 'jump'] },
  downfwd: { 2: ['knee-kick', 'KNEE KICK', 20, 'knee'] },
  back: { 2: ['two-leg-jump-kick', 'TWO LEG JUMP KICK', 29, 'jump'] },
  fwd: { 2: ['double-kick', 'DOUBLE KICK', 25, 'double'], 3: ['swoop-triple-kick', 'SWOOP TRIPLE KICK', 32, 'triple'] }
};

export function pickKickTechnique(dir, tapCount = 1) {
  const chain = KICK_CHAINS[dir] && KICK_CHAINS[dir][tapCount];
  if (chain) {
    const [id, name, dmg, style] = chain;
    const base = KICK_TECHNIQUES[dir] || KICK_TECHNIQUES.neutral;
    return { ...base, id, name, dmg, dur: style === 'triple' ? 0.82 : 0.68,
      windup: style === 'triple' ? 0.3 : 0.24, style, spin: true, launch: style === 'jump' || style === 'flip',
      ...(style === 'knee' ? { thigh: [0, 1, 0.2], shin: [0, 0.25, 0.9] } : {}) };
  }
  return KICK_TECHNIQUES[dir] || KICK_TECHNIQUES.neutral;
}

export class KickSequence {
  constructor(window = 0.85) { this.window = window; this.dir = null; this.count = 0; this.t = 0; }
  peek(dir) { const n = this.dir === dir && this.t > 0 ? Math.min(3, this.count + 1) : 1; return pickKickTechnique(dir, n); }
  commit(dir) {
    if (this.dir === dir && this.t > 0) this.count = Math.min(3, this.count + 1);
    else { this.dir = dir; this.count = 1; }
    this.t = this.window;
  }
  next(dir) { const move = this.peek(dir); this.commit(dir); return move; }
  update(dt) { this.t = Math.max(0, this.t - dt); if (!this.t) { this.dir = null; this.count = 0; } }
}

export function pickMove(kind, dir) {
  return (kind === 'kick' ? KICKS : PUNCHES)[dir] || (kind === 'kick' ? KICKS.neutral : PUNCHES.neutral);
}

// One fighter's attack timer. A move "hits" once, at move.windup seconds, and ends at move.dur.
export class Striker {
  constructor() { this.move = null; this.t = 0; this.hitDone = false; this.cd = 0; this.stop = 0; }
  freeze(s = 0.07) { this.stop = s; }   // hit stop: hold the pose for a moment when a blow connects
  get active() { return !!this.move; }
  get p() { return this.move ? Math.min(1, this.t / this.move.dur) : 0; }
  get hitP() { return this.move ? this.move.windup / this.move.dur : 1; }
  // chain: a new move may cancel the last one once it has landed and is mostly finished (combos)
  start(move, chain = false) {
    if (this.move) {
      if (!chain || !this.hitDone || this.p < 0.7) return false;
    } else if (this.cd > 0) return false;
    this.move = move; this.t = 0; this.hitDone = false; this.stop = 0;
    return true;
  }
  cancel() { this.move = null; this.t = 0; this.hitDone = false; }
  update(dt) {
    this.cd = Math.max(0, this.cd - dt);
    const out = { hit: null, done: false };
    if (!this.move) { this.stop = 0; return out; }
    if (this.stop > 0) { this.stop -= dt; return out; }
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
  // cfg / moves / bag: the demon's by default; the Fire Titan on Emberpeak (thor.js) passes its own
  constructor(rng = Math.random, cfg = GUARD, moves = GUARD_MOVES, bag = ATTACK_BAG) { this.rng = rng; this.cfg = cfg; this.moves = moves; this.bag = bag; this.striker = new Striker(); this.reset(); }
  reset(grace = 0) {
    this.hp = this.cfg.maxHp; this.state = 'idle'; this.t = 0; this.aggro = false; this.grace = grace;
    this.farT = 0; this.cur = null; this.striker.cancel();
  }
  get alive() { return this.state !== 'dead'; }
  get enraged() { return this.hp < this.cfg.maxHp * 0.5; }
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
  pick() { return this.moves[this.bag[Math.floor(this.rng() * this.bag.length)]]; }
  update(dt, dist) {
    const out = { act: 'none', hit: null };
    if (this.state === 'dead') { this.t += dt; return out; }
    if (this.grace > 0) { this.grace -= dt; if (this.state === 'idle') return out; }
    const speedMul = this.enraged ? 1.3 : 1;

    if (this.aggro && dist > this.cfg.resetR) {              // the player left: go home, heal up
      this.farT += dt;
      if (this.farT > 4) this.reset();
    } else this.farT = 0;

    switch (this.state) {
      case 'idle':
        if (!this.aggro && dist < this.cfg.aggroR) this.aggro = true;
        if (this.aggro) this.state = 'chase';
        else out.act = 'home';
        break;
      case 'chase':
        if (dist > this.cfg.attackR + 0.4) { out.act = 'chase'; break; }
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
