// Katana sword combat. Pure JS (no three.js), so it can be unit-tested with plain node (see scripts/test-sword.mjs).
//
// Like Shadow Fight 2: the joystick direction held when you press ATTACK picks the technique (8 directions + neutral).
//
//   neutral        SLASH -> REVERSE SLASH -> RISING CUT -> SKY SPLITTER   (tap repeatedly to chain the 4-hit combo)
//   forward        THRUST          long lunging stab
//   back           SPIN SLASH      full turn, heavy
//   up             RISING CUT      upward cut that launches
//   down           LOW SWEEP       low horizontal cut
//   up + forward   SKY SPLITTER    heavy overhead chop
//   up + back      TWIN ARC        spinning double-direction cut
//   down + forward DASH SLASH      long dash forward, then cut
//   down + back    COUNTER SLASH   fast, short reverse cut
//
// Any move that follows another within the chain window keeps the combo going (+10% damage per extra hit).
//
// Blade directions are in hero space (x = hero's left, y = up, z = forward).
// Every move runs: chamber (wind-up) -> impact (at move.windup) -> follow-through -> recover.

const M = (id, name, o) => ({ id, name, kind: 'sword', cd: 0.06, ...o });

export const SWORD_MOVES = [
  M('sword-slash', 'SLASH', {
    dmgMul: 1.0, range: 2.8, windup: 0.14, dur: 0.38, lunge: 0.9, shake: 0.05, color: 0xbfe6ff,
    chamber: [-0.85, 0.25, -0.35], hit: [0.0, 0.1, 1.0], follow: [0.9, 0.1, 0.25],
    twist: [-0.7, 0.1, 0.7], lean: [0.05, 0.2, 0.15]
  }),
  M('sword-reverse', 'REVERSE SLASH', {
    dmgMul: 1.1, range: 2.9, windup: 0.14, dur: 0.38, lunge: 0.9, shake: 0.06, color: 0xbfe6ff,
    chamber: [0.8, 0.2, -0.2], hit: [0.0, 0.05, 1.0], follow: [-0.9, 0.15, 0.3],
    twist: [0.7, -0.1, -0.7], lean: [0.05, 0.2, 0.15]
  }),
  M('sword-rising', 'RISING CUT', {
    dmgMul: 1.3, range: 3.0, windup: 0.17, dur: 0.44, lunge: 1.1, shake: 0.09, color: 0xffe9a8, launch: true,
    chamber: [-0.5, -0.85, 0.3], hit: [0.1, 0.45, 0.9], follow: [0.2, 0.98, 0.1],
    twist: [-0.5, 0.2, 0.4], lean: [0.3, 0.12, -0.1]
  }),
  M('sword-overhead', 'SKY SPLITTER', {
    dmgMul: 2.0, range: 3.4, windup: 0.3, dur: 0.72, lunge: 1.8, shake: 0.28, color: 0xff9a60, heavy: true, finisher: true,
    chamber: [0.0, 0.92, -0.45], hit: [0.0, -0.3, 1.0], follow: [0.0, -0.85, 0.5],
    twist: [0.0, 0.0, 0.0], lean: [-0.15, 0.4, 0.3]
  })
];

const [SLASH, REVERSE, RISING, OVERHEAD] = SWORD_MOVES;
const T = (id, name, o) => M(id, name, o);
export const SWORD_TECHNIQUES = {
  neutral: SLASH,
  fwd: T('sword-thrust', 'THRUST', {
    dmgMul: 1.25, range: 3.7, windup: 0.16, dur: 0.42, lunge: 1.7, shake: 0.08, color: 0xd0f0ff,
    chamber: [-0.5, 0.2, -0.8], hit: [0.0, 0.05, 1.0], follow: [0.0, 0.0, 1.0],
    twist: [-0.8, 0.5, 0.4], lean: [0.0, 0.3, 0.3]
  }),
  back: T('sword-spin', 'SPIN SLASH', {
    dmgMul: 1.5, range: 3.0, windup: 0.3, dur: 0.62, lunge: 0.5, shake: 0.14, color: 0xffd0a0, spin: true, heavy: true,
    chamber: [-1.0, 0.1, 0.1], hit: [0.0, 0.1, 1.0], follow: [0.9, 0.1, 0.3],
    twist: [-0.9, 0.0, 0.6], lean: [0.1, 0.15, 0.1]
  }),
  up: RISING,
  down: T('sword-sweep', 'LOW SWEEP', {
    dmgMul: 1.15, range: 3.1, windup: 0.18, dur: 0.46, lunge: 0.7, shake: 0.07, color: 0xb0ffd0,
    chamber: [-0.9, -0.5, 0.0], hit: [0.0, -0.45, 1.0], follow: [0.9, -0.35, 0.3],
    twist: [-0.8, 0.1, 0.8], lean: [0.45, 0.5, 0.4]
  }),
  upfwd: OVERHEAD,
  upback: T('sword-twin', 'TWIN ARC', {
    dmgMul: 1.6, range: 3.1, windup: 0.26, dur: 0.64, lunge: 0.6, shake: 0.16, color: 0xe0b0ff, spin: true, heavy: true,
    chamber: [0.9, 0.3, -0.2], hit: [0.0, 0.3, 1.0], follow: [-0.8, 0.5, 0.3],
    twist: [0.9, 0.0, -0.7], lean: [0.0, 0.2, 0.1]
  }),
  downfwd: T('sword-dash', 'DASH SLASH', {
    dmgMul: 1.3, range: 3.3, windup: 0.18, dur: 0.46, lunge: 2.7, shake: 0.09, color: 0xffe9a8,
    chamber: [-0.9, -0.1, -0.4], hit: [0.2, 0.0, 1.0], follow: [0.9, 0.1, 0.3],
    twist: [-0.8, 0.0, 0.7], lean: [0.3, 0.45, 0.3]
  }),
  downback: T('sword-counter', 'COUNTER SLASH', {
    dmgMul: 0.95, range: 2.7, windup: 0.1, dur: 0.3, lunge: 0.3, shake: 0.05, color: 0xffffff,
    chamber: [0.6, 0.5, -0.3], hit: [0.0, 0.1, 1.0], follow: [-0.9, -0.1, 0.2],
    twist: [0.6, -0.1, -0.6], lean: [0.05, 0.2, 0.1]
  })
};
export const ALL_SWORD_MOVES = [...new Set(Object.values(SWORD_TECHNIQUES).concat(SWORD_MOVES))];

const smooth = t => t * t * (3 - 2 * t);
const norm = v => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const mixDir = (a, b, t) => norm([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
const mix = (a, b, t) => a + (b - a) * t;

// Rest guard of the blade (resting on the shoulder, tip up and forward) - where every move starts and ends.
export const SWORD_READY = { dir: norm([-0.45, 0.8, 0.35]), twist: 0, lean: 0.1 };

// Sword pose of `move` at progress p (0..1). Returns { dir:[x,y,z], twist, lean, drive }.
//   dir   = blade direction in hero space
//   twist = torso turn (rad, - = right shoulder back), lean = forward bend (rad)
//   drive = 0..1 how hard the whole body is working (weights the torso / leg overrides)
export function swordPose(move, p, hitP = move.windup / move.dur) {
  p = Math.max(0, Math.min(1, p));
  const h = Math.max(0.15, Math.min(0.7, hitP));
  let dir, twist, lean, drive;
  if (p < h) {                                   // wind-up: ready -> chamber (first 60%), then snap through the impact
    const u = p / h;
    if (u < 0.6) {
      const k = smooth(u / 0.6);
      dir = mixDir(SWORD_READY.dir, move.chamber, k);
      twist = mix(SWORD_READY.twist, move.twist[0], k); lean = mix(SWORD_READY.lean, move.lean[0], k);
    } else {
      const k = (u - 0.6) / 0.4, e = k * k;      // accelerates into the blow
      dir = mixDir(move.chamber, move.hit, e);
      twist = mix(move.twist[0], move.twist[1], e); lean = mix(move.lean[0], move.lean[1], e);
    }
    drive = smooth(Math.min(1, p / h));
  } else {                                       // follow-through, then back to ready
    const u = (p - h) / (1 - h);
    if (u < 0.45) {
      const k = smooth(u / 0.45);
      dir = mixDir(move.hit, move.follow, k);
      twist = mix(move.twist[1], move.twist[2], k); lean = mix(move.lean[1], move.lean[2], k);
      drive = 1;
    } else {
      const k = smooth((u - 0.45) / 0.55);
      dir = mixDir(move.follow, SWORD_READY.dir, k);
      twist = mix(move.twist[2], SWORD_READY.twist, k); lean = mix(move.lean[2], SWORD_READY.lean, k);
      drive = 1 - k;
    }
  }
  return { dir, twist, lean, drive };
}

// One swordsman. Call press(dir) when the attack button goes down (dir = joystick direction, 'neutral' by default),
// update(dt) every frame.   update() returns { hit: move|null, done: bool, started: move|null }
export class SwordCombo {
  constructor(chainWindow = 0.55, buffer = 0.3) {
    this.moves = SWORD_MOVES;          // the neutral chain
    this.chainWindow = chainWindow;    // seconds after a move ends in which the next one continues the combo
    this.bufferTime = buffer;          // a press this recent is remembered (input buffering)
    this.reset();
  }
  reset() {
    this.move = null; this.t = 0; this.hitDone = false; this.step = 0; this.chainT = 0;
    this.cd = 0; this.stop = 0; this.buf = 0; this.bufDir = 'neutral'; this.count = 0;
  }
  get active() { return !!this.move; }
  get p() { return this.move ? Math.min(1, this.t / this.move.dur) : 0; }
  get hitP() { return this.move ? this.move.windup / this.move.dur : 1; }
  press(dir = 'neutral') { this.buf = this.bufferTime; this.bufDir = dir; }
  freeze(s = 0.07) { this.stop = s; }   // hit stop: hold the pose for a moment when a blow connects
  cancel() { this.move = null; this.t = 0; this.hitDone = false; this.buf = 0; this.chainT = 0; this.step = 0; this.count = 0; }
  _start(out) {
    const dir = this.bufDir, cont = this.chainT > 0;
    let m;
    if (dir === 'neutral') {                       // the neutral chain: each tap is the next move
      const idx = cont ? this.step : 0;
      m = this.moves[Math.min(idx, this.moves.length - 1)];
      this.step = m.finisher ? 0 : idx + 1;
    } else { m = SWORD_TECHNIQUES[dir] || SLASH; this.step = 0; }
    this.move = m; this.t = 0; this.hitDone = false; this.stop = 0; this.buf = 0;
    this.count = cont ? this.count + 1 : 1;
    out.started = m;
  }
  update(dt) {
    const out = { hit: null, done: false, started: null };
    this.cd = Math.max(0, this.cd - dt);
    this.buf = Math.max(0, this.buf - dt);
    if (!this.move) {
      this.stop = 0;
      if (this.chainT > 0) { this.chainT -= dt; if (this.chainT <= 0) { this.chainT = 0; this.step = 0; this.count = 0; } }
      if (this.buf > 0 && this.cd <= 0) this._start(out);
      return out;
    }
    // chain: a buffered press may cancel into the next move once this one has landed and is mostly finished
    if (this.buf > 0 && this.hitDone && this.p >= 0.7 && !this.move.finisher) { this.chainT = 1; this._start(out); }
    if (this.stop > 0) { this.stop -= dt; return out; }
    this.t += dt;
    if (!this.hitDone && this.t >= this.move.windup) { this.hitDone = true; out.hit = this.move; }
    if (this.t >= this.move.dur) {
      const m = this.move;
      this.cd = m.finisher ? 0.35 : m.cd;
      this.chainT = m.finisher ? 0 : this.chainWindow;
      if (m.finisher) { this.count = 0; this.step = 0; }
      this.move = null; this.t = 0; out.done = true;
    }
    return out;
  }
}

// forward lunge speed (m/s) at progress p: the body shoots forward between the start and the impact
export function lungeSpeed(move, p, hitP = move.windup / move.dur) {
  if (!move || p >= hitP) return 0;
  const u = p / hitP;
  return (move.lunge * Math.PI / (2 * (move.windup || 0.1))) * Math.sin(Math.PI * u);   // integrates to move.lunge metres
}
