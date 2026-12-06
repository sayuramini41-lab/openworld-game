// Katana sword combat. Pure JS (no three.js), so it can be unit-tested with plain node (see scripts/test-sword.mjs).
//
// Hold / tap the attack button with the katana equipped to chain a 4-hit combo:
//   1 SLASH        horizontal, right -> left
//   2 REVERSE      horizontal, left -> right
//   3 RISING CUT   diagonal upward (launches small enemies)
//   4 SKY SPLITTER heavy overhead finisher (double damage, long reach, camera shake)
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

// One swordsman. Call press() when the attack button is down, update(dt) every frame.
//   update() returns { hit: move|null, done: bool, started: move|null }
export class SwordCombo {
  constructor(chainWindow = 0.55, buffer = 0.3) {
    this.moves = SWORD_MOVES;
    this.chainWindow = chainWindow;   // seconds after a move ends in which the next one continues the combo
    this.bufferTime = buffer;         // a press this recent is remembered (input buffering)
    this.reset();
  }
  reset() {
    this.move = null; this.t = 0; this.hitDone = false; this.step = 0; this.chainT = 0;
    this.cd = 0; this.stop = 0; this.buf = 0; this.count = 0;
  }
  get active() { return !!this.move; }
  get p() { return this.move ? Math.min(1, this.t / this.move.dur) : 0; }
  get hitP() { return this.move ? this.move.windup / this.move.dur : 1; }
  press() { this.buf = this.bufferTime; }
  freeze(s = 0.07) { this.stop = s; }   // hit stop: hold the pose for a moment when a blow connects
  cancel() { this.move = null; this.t = 0; this.hitDone = false; this.buf = 0; this.chainT = 0; this.step = 0; this.count = 0; }
  _start(out) {
    const idx = this.chainT > 0 ? this.step : 0;
    this.move = this.moves[idx]; this.t = 0; this.hitDone = false; this.stop = 0; this.buf = 0;
    this.count = idx + 1;
    out.started = this.move;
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
    if (this.buf > 0 && this.hitDone && this.p >= 0.7 && !this.move.finisher) {
      this.step = Math.min(this.step + 1, this.moves.length - 1);
      this.chainT = 1; this._start(out);
    }
    if (this.stop > 0) { this.stop -= dt; return out; }
    this.t += dt;
    if (!this.hitDone && this.t >= this.move.windup) { this.hitDone = true; out.hit = this.move; }
    if (this.t >= this.move.dur) {
      const m = this.move;
      this.cd = m.finisher ? 0.35 : m.cd;
      this.step = m.finisher ? 0 : Math.min(this.step + 1, this.moves.length - 1);
      this.chainT = m.finisher ? 0 : this.chainWindow;
      if (m.finisher) this.count = 0;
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
