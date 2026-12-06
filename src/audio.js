// Sound for the whole game, made with the Web Audio API (no audio files: every effect is synthesised, so it costs
// 0 bytes of download, has no licence to credit and works offline in the Android app too).
//
//   const audio = createAudio();
//   audio.unlock();            // call from a touch / click (browsers only allow sound after a tap)
//   audio.play('punch');       // one-shot effect (see SFX below for the names)
//   audio.setMuted(true);      // SOUND: OFF  (saved on the phone)
//   audio.setPaused(true);     // pause menu / app in the background: silence everything, resume later
//
// Safe to import and call anywhere: if the browser has no Web Audio (or in plain node tests) every call is a no-op.

const KEY = 'sound';          // localStorage key: '0' = muted
const MASTER = 0.8;

export function createAudio() {
  const Ctx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  let ctx = null, master = null, sfxBus = null, ambBus = null, noiseBuf = null;
  let muted = false, paused = false, ambient = false, ambTimer = 0, windGain = null;
  const lastAt = {};

  try { muted = typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '0'; } catch (e) {}

  // ---------- plumbing ----------
  function build() {
    if (ctx || !Ctx) return;
    try {
      ctx = new Ctx();
      master = ctx.createGain(); master.gain.value = muted ? 0 : MASTER;
      const comp = ctx.createDynamicsCompressor();   // keeps a pile of overlapping effects from clipping
      master.connect(comp); comp.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.gain.value = 1; sfxBus.connect(master);
      ambBus = ctx.createGain(); ambBus.gain.value = 0.5; ambBus.connect(master);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      if (ambient) startAmbient();
    } catch (e) { ctx = null; }
  }

  const now = () => ctx.currentTime;

  // an oscillator with a pitch glide and a fast-attack / exponential-decay volume
  function tone(f0, f1, dur, { type = 'sine', vol = 0.3, at = 0, bus = sfxBus, attack = 0.005 } = {}) {
    const t = now() + at, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // filtered noise with a filter sweep (whooshes, thuds, crunches, steps)
  function noise(dur, { filter = 'lowpass', f0 = 800, f1 = f0, q = 1, vol = 0.3, at = 0, bus = sfxBus, attack = 0.005 } = {}) {
    const t = now() + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = filter; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  // ---------- the effects ----------
  const r = (a, b) => a + Math.random() * (b - a);
  const SFX = {
    punch() { noise(0.09, { f0: 1800, f1: 300, vol: 0.28 }); tone(r(150, 170), 60, 0.12, { type: 'triangle', vol: 0.4 }); },
    kick() { noise(0.14, { f0: 1200, f1: 200, vol: 0.34 }); tone(r(110, 125), 45, 0.18, { type: 'triangle', vol: 0.5 }); },
    whoosh() { noise(0.2, { filter: 'bandpass', f0: 500, f1: 3200, q: 1.2, vol: 0.22, attack: 0.06 }); },
    slash() {
      noise(0.22, { filter: 'highpass', f0: 1500, f1: 6000, q: 0.7, vol: 0.2, attack: 0.04 });
      tone(2400, 1100, 0.18, { type: 'sine', vol: 0.05, at: 0.02 });
    },
    hit() { noise(0.07, { filter: 'bandpass', f0: 2200, q: 2, vol: 0.28 }); tone(r(190, 230), 70, 0.14, { type: 'square', vol: 0.12 }); },
    crit() { SFX.hit(); tone(1760, 2600, 0.15, { vol: 0.12, at: 0.03 }); tone(2640, 3300, 0.15, { vol: 0.08, at: 0.06 }); },
    hurt() { tone(r(330, 370), 90, 0.32, { type: 'sawtooth', vol: 0.2 }); noise(0.15, { f0: 900, f1: 150, vol: 0.25 }); },
    dodge() { noise(0.16, { filter: 'bandpass', f0: 2500, f1: 600, q: 1.5, vol: 0.16 }); },
    jump() { tone(220, 520, 0.16, { type: 'sine', vol: 0.12 }); noise(0.08, { f0: 600, f1: 300, vol: 0.06 }); },
    land() { noise(0.1, { f0: 400, f1: 120, vol: 0.18 }); tone(90, 50, 0.1, { type: 'triangle', vol: 0.2 }); },
    step() { noise(0.06, { f0: r(500, 800), f1: 200, vol: 0.07 }); },
    shoot() { noise(0.16, { f0: 3500, f1: 300, vol: 0.4 }); tone(150, 45, 0.18, { type: 'triangle', vol: 0.4 }); },
    arrow() {
      tone(r(180, 200), 90, 0.18, { type: 'triangle', vol: 0.18 });                       // bow-string twang
      noise(0.25, { filter: 'bandpass', f0: 1500, f1: 4000, q: 1, vol: 0.12, at: 0.04 }); // flight
    },
    chop() { noise(0.06, { filter: 'bandpass', f0: 1200, q: 1.5, vol: 0.3 }); tone(r(300, 340), 120, 0.1, { type: 'square', vol: 0.12 }); },
    coin() { tone(988, 988, 0.09, { type: 'square', vol: 0.08 }); tone(1319, 1319, 0.25, { type: 'square', vol: 0.08, at: 0.07 }); },
    pickup() { tone(660, 990, 0.12, { vol: 0.14 }); tone(990, 1320, 0.16, { vol: 0.12, at: 0.09 }); },
    eat() { for (let i = 0; i < 3; i++) noise(0.05, { filter: 'bandpass', f0: r(900, 1400), q: 3, vol: 0.2, at: i * 0.13 }); },
    levelup() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.3, { type: 'triangle', vol: 0.15, at: i * 0.09 })); },
    roar() { tone(95, 55, 0.7, { type: 'sawtooth', vol: 0.22, attack: 0.08 }); noise(0.7, { f0: 700, f1: 200, q: 2, vol: 0.2, attack: 0.08 }); },
    screech() { tone(2100, 1500, 0.45, { type: 'sawtooth', vol: 0.09, attack: 0.05 }); tone(2500, 1700, 0.35, { type: 'sine', vol: 0.06, at: 0.05 }); },
    form() { tone(200, 900, 0.45, { type: 'sine', vol: 0.18 }); noise(0.45, { filter: 'bandpass', f0: 400, f1: 3000, q: 1, vol: 0.14, attack: 0.15 }); },
    click() { tone(900, 600, 0.05, { type: 'square', vol: 0.06 }); },
    bag() { noise(0.12, { f0: 1200, f1: 400, vol: 0.1 }); tone(420, 560, 0.1, { vol: 0.08 }); },
    defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, f * 0.96, 0.45, { type: 'triangle', vol: 0.2, at: i * 0.22 })); },
    victory() { [392, 523, 659, 784].forEach((f, i) => tone(f, f, 0.5, { type: 'triangle', vol: 0.17, at: i * 0.14 })); tone(1047, 1047, 0.9, { type: 'triangle', vol: 0.15, at: 0.6 }); },
    splash() { noise(0.35, { f0: 3000, f1: 500, vol: 0.22, attack: 0.02 }); },
    croc() { tone(70, 45, 0.5, { type: 'sawtooth', vol: 0.2, attack: 0.05 }); noise(0.4, { f0: 500, f1: 120, q: 2, vol: 0.15 }); },
    zombie() { tone(r(85, 100), 60, 0.7, { type: 'sawtooth', vol: 0.16, attack: 0.1 }); tone(r(110, 125), 70, 0.6, { type: 'square', vol: 0.05, at: 0.1 }); },
  };

  // ---------- ambience: a soft wind bed + an occasional bird ----------
  function startAmbient() {
    if (!ctx || windGain) return;
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true;
    f.type = 'lowpass'; f.frequency.value = 420; f.Q.value = 0.6;
    g.gain.value = 0.07;
    lfo.frequency.value = 0.12; lg.gain.value = 0.04;   // the wind breathes slowly
    lfo.connect(lg); lg.connect(g.gain);
    s.connect(f); f.connect(g); g.connect(ambBus);
    s.start(); lfo.start();
    windGain = g;
    const bird = () => {
      if (!ambient || !ctx) return;
      if (!paused && !muted) {
        const base = r(2200, 3400), n = 2 + (Math.random() * 3 | 0);
        for (let i = 0; i < n; i++) tone(base * r(0.9, 1.25), base * r(1.1, 1.5), 0.09, { vol: 0.035, at: i * 0.13, bus: ambBus });
      }
      ambTimer = setTimeout(bird, r(3500, 9000));
    };
    ambTimer = setTimeout(bird, 2500);
  }

  // ---------- public ----------
  return {
    get muted() { return muted; },
    get ready() { return !!ctx; },
    unlock() {   // call from a user gesture
      build();
      if (ctx && ctx.state === 'suspended' && !paused) ctx.resume();
    },
    play(name, minGap = 0.04) {
      if (muted || paused || !ctx || ctx.state !== 'running') return;
      const fn = SFX[name]; if (!fn) return;
      const t = ctx.currentTime;
      if (t - (lastAt[name] || -1) < minGap) return;   // a held button must not stack up hundreds of voices
      lastAt[name] = t;
      try { fn(); } catch (e) {}
    },
    setMuted(v) {
      muted = !!v;
      try { localStorage.setItem(KEY, muted ? '0' : '1'); } catch (e) {}
      if (master) master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 0.03);
      if (!muted) this.unlock();
    },
    setPaused(v) {
      paused = !!v;
      if (!ctx) return;
      if (paused) ctx.suspend(); else ctx.resume();
    },
    startAmbient() { ambient = true; build(); startAmbient(); },   // wind + birds for the rest of the session (the mute button silences it)
  };
}
