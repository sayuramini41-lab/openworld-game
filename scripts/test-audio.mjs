// Plain-node checks of src/audio.js:  node scripts/test-audio.mjs
// (no browser here, so a tiny fake Web Audio is installed to see that every effect builds without throwing)
import assert from 'node:assert/strict';

// 1) no Web Audio at all: everything must be a harmless no-op
{
  const { createAudio } = await import('../src/audio.js');
  const a = createAudio();
  a.unlock(); a.play('punch'); a.setPaused(true); a.setPaused(false); a.startAmbient();
  assert.equal(a.ready, false);
  a.setMuted(true); assert.equal(a.muted, true);
}

// 2) fake Web Audio
let nodes = 0;
const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
const node = () => { nodes++; return { connect() {}, start() {}, stop() {}, gain: param(), frequency: param(), Q: param(), buffer: null, loop: false }; };
class FakeCtx {
  constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = 'suspended'; this.destination = node(); }
  createGain() { return node(); } createOscillator() { return node(); } createBiquadFilter() { return node(); }
  createBufferSource() { return node(); } createDynamicsCompressor() { return node(); }
  createBuffer(c, n) { return { getChannelData: () => new Float32Array(n) }; }
  resume() { this.state = 'running'; } suspend() { this.state = 'suspended'; }
}
globalThis.window = { AudioContext: FakeCtx };
const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
const { createAudio } = await import('../src/audio.js?fake');
const a = createAudio();
assert.equal(a.muted, false);
a.play('punch'); assert.equal(nodes, 0, 'nothing plays before the first tap');
a.unlock(); assert.equal(a.ready, true);
const NAMES = ['punch', 'kick', 'whoosh', 'slash', 'hit', 'crit', 'hurt', 'dodge', 'jump', 'land', 'step', 'shoot', 'arrow', 'chop', 'coin', 'pickup', 'eat', 'levelup', 'roar', 'screech', 'form', 'click', 'bag', 'defeat', 'victory', 'splash', 'croc', 'zombie'];
for (const n of NAMES) { const before = nodes; a.play(n, 0); assert.ok(nodes > before, n + ' makes sound'); }
a.play('no-such-sound'); // ignored

// mute: saved, silent
a.setMuted(true); assert.equal(store.sound, '0');
{ const before = nodes; a.play('punch', 0); assert.equal(nodes, before, 'muted = silent'); }
a.setMuted(false); assert.equal(store.sound, '1');
// pause: silent
a.setPaused(true);
{ const before = nodes; a.play('punch', 0); assert.equal(nodes, before, 'paused = silent'); }
a.setPaused(false);
{ const before = nodes; a.play('punch', 0); assert.ok(nodes > before); }
// rate limit
{ const before = nodes; a.play('step', 5); a.play('step', 5); assert.ok(nodes - before <= 3, 'rate limited'); }
console.log('audio ok');
