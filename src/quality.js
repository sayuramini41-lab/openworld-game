// Graphics quality: AUTO adapts the render resolution (pixel ratio) to hold the frame rate, HIGH / LOW pin it.
// Pure JS (no three.js / DOM) so it can be unit-tested with plain node (see scripts/test-quality.mjs).
// Only the 3D picture changes resolution; buttons, text, minimap and the HP bar are drawn by the browser and stay sharp.

export const MODES = ['auto', 'high', 'low'];

export function ratioRange(dpr, cap = 1.75) {
  const max = Math.min(dpr || 1, cap);
  const min = Math.min(max, Math.max(0.75, max * 0.6));   // never blurrier than ~60% of full resolution
  return { min, max };
}

export class AdaptiveRes {
  // opts: lowFps (go down below this), highFps (go up above this), window (s averaged), cooldown (s between changes), warmup (s ignored after start)
  constructor(dpr, mode = 'auto', opts = {}) {
    const o = { lowFps: 40, highFps: 55, window: 1.0, cooldown: 2.0, warmup: 3.0, down: 0.85, up: 1.08, ...opts };
    Object.assign(this, o);
    this.range = ratioRange(dpr, opts.cap);
    this.setMode(mode);
  }
  setMode(mode) {
    this.mode = MODES.includes(mode) ? mode : 'auto';
    this.ratio = this.mode === 'low' ? this.range.min : this.range.max;   // AUTO starts at full quality
    this.acc = 0; this.n = 0; this.cool = this.warmup;
    return this.ratio;
  }
  // call once per rendered frame with the real frame time in seconds; returns a new pixel ratio when it should change, else null
  update(dt) {
    if (this.mode !== 'auto') return null;
    if (this.cool > 0) { this.cool -= dt; this.acc = 0; this.n = 0; return null; }
    if (dt > 0.5) return null;                         // a hitch (tab switch, loading) is not a sign of load
    this.acc += dt; this.n++;
    if (this.acc < this.window) return null;
    const fps = this.n / this.acc;
    this.acc = 0; this.n = 0;
    let r = this.ratio;
    if (fps < this.lowFps) r = Math.max(this.range.min, this.ratio * this.down);
    else if (fps > this.highFps) r = Math.min(this.range.max, this.ratio * this.up);
    r = Math.round(r * 100) / 100;
    if (r === this.ratio) return null;
    this.ratio = r; this.cool = this.cooldown;          // let the new resolution settle before judging it
    return r;
  }
}
