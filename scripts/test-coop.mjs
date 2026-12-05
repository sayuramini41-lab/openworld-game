// node scripts/test-coop.mjs : room codes, checking of other players' messages, smoothing of their movement
import assert from 'node:assert/strict';
import { createParser, publishPacket, connectPacket } from '../src/mqtt.js';
import { makeCode, cleanCode, cleanName, cleanState, createTrack, candidateKind, linkReport, CODE_LEN, DELAY } from '../src/netState.js';

for (let i = 0; i < 200; i++) { const c = makeCode(); assert.equal(c.length, CODE_LEN); assert.equal(cleanCode(c), c); assert.ok(!/[01OIL]/.test(c)); }
assert.equal(cleanCode(' k7-m2q '), 'K7M2Q');
assert.equal(cleanCode('abc'), 'ABC');
assert.equal(cleanName('  <b>Kasun</b>  '), 'bKasun/b');
assert.equal(cleanName(''), 'PLAYER');
assert.equal(cleanName(null), 'PLAYER');
assert.equal(Array.from(cleanName('x'.repeat(50))).length, 12);
assert.equal(cleanName('කසුන්'), 'කසුන්');

assert.equal(cleanState(null), null);
assert.equal(cleanState({ x: 1, y: 2 }), null);
assert.equal(cleanState({ x: NaN, y: 0, z: 0 }), null);
const bad = cleanState({ x: 1e99, y: 0, z: 0, speed: 1e9, level: 'x', outfit: '../../x', weapon: {}, strike: ['<', 1, 1], zone: 9, swing: 7 });
assert.deepEqual([bad.x, bad.speed, bad.level, bad.outfit, bad.weapon, bad.strike, bad.zone, bad.swing], [1e5, 80, 1, 'default', null, null, 2, 1]);
const ok = cleanState({ x: 1.234, y: 2, z: 3, face: 1, speed: 8, flags: 65, zone: 0, level: 12, outfit: 'akatsuki', weapon: 'katana', strike: ['jab', 0.5, 0.4], bites: 2 });
assert.deepEqual([ok.x, ok.level, ok.outfit, ok.weapon, ok.strike, ok.bites], [1.23, 12, 'akatsuki', 'katana', ['jab', 0.5, 0.4], 2]);
assert.deepEqual(cleanState(ok), ok);

const t = createTrack(), at = (x, face = 0, zone = 0) => cleanState({ x, y: 0, z: 0, face, zone });
assert.equal(t.sample(0), null);
t.push(at(0, 3.1), 1000); t.push(at(2, -3.1), 1100);
const mid = t.sample(1050 + DELAY);
assert.ok(Math.abs(mid.x - 1) < 1e-9);
assert.ok(Math.abs(Math.abs(mid.face) - Math.PI) < 0.02, 'turns the short way round');
assert.equal(t.sample(5000).x, 2);
t.push(at(500), 1200);
assert.equal(t.sample(1150 + DELAY).x, 500, 'teleports are not glided over');
assert.equal(candidateKind('candidate:1 1 udp 2122 192.168.1.4 5000 typ host generation 0'), 'L');
assert.equal(candidateKind('candidate:1 1 udp 2122 ab-12.local 5000 typ host'), 'H');
assert.equal(candidateKind('candidate:2 1 udp 1686 112.1.2.3 5000 typ srflx raddr 0.0.0.0 rport 0'), 'P');
assert.equal(candidateKind('candidate:3 1 udp 41 1.2.3.4 5000 typ relay'), 'R');
assert.equal(candidateKind(undefined), '');
assert.equal(linkReport(new Set(['P', 'L']), new Set(), 'failed'), 'ME LP  /  OTHER -  /  FAILED');
// MQTT packets: long ones, split anywhere, several at once
const got = [], parse = createParser(p => got.push(p));
const bytes = new Uint8Array([0x20, 2, 0, 0, ...publishPacket('a/b', new Uint8Array(300).fill(7)), ...publishPacket('c', new Uint8Array([1, 2]))]);
for (let i = 0; i < bytes.length; i += 7) parse(bytes.slice(i, i + 7));
assert.deepEqual(got.map(p => p.type), ['connack', 'publish', 'publish']);
assert.deepEqual([got[1].topic, got[1].payload.length, got[2].topic, [...got[2].payload]], ['a/b', 300, 'c', [1, 2]]);
assert.deepEqual([...connectPacket('x')], [0x10, 13, 0, 4, 77, 81, 84, 84, 4, 2, 0, 60, 0, 1, 120]);
console.log('co-op tests ok');
