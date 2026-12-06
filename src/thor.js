// THOR, the Fire Titan: the boss of Emberpeak (public/models/thor.glb, ~22k triangles, shrunk from the 209k-triangle
// "Thor - God of War Ragnarok" model) wielding the Blades of Exile (public/models/blades_of_exile.glb).
// The model is a static A-pose mesh without a skeleton, so the same auto-rig as the demon (demonRig.js) gives him a
// skeleton from the joints measured below, and poseTitan() swings real arms and legs: walking, blade slash, thrust,
// overhead smash (SKY CRASH), spinning sweep, hit reaction, fall. What he DOES is decided by a GuardBrain (combat.js)
// with Thor's own numbers and moves. Unlike the demon, Thor can be hurt by everything: fists, katana, hammer, shots.
//
// SIZE: change TITAN_HEIGHT to resize him; WEAPON_LEN / WEAPON_ROT / WEAPON_GRIP re-fit the blade in his hand.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GuardBrain } from './combat.js';
import { rigDemon, makeSpec } from './demonRig.js';

export const TITAN_HEIGHT = 4.4;            // metres (the hero is ~1.8 m)
export const WEAPON_LEN = 3.2;              // metres, the longest side of the blades
export const WEAPON_ROT = [0.65, -Math.PI / 2, 0];   // the blade model points along +X; this turns it to point forward (+Z), tilted down because the forearm hangs forward-down
export const WEAPON_GRIP = [-0.40, 0, 0];   // the handle end of the blade model (model units, before scaling): it sits in the fist

export const TITAN = {
  name: 'THOR, FIRE TITAN',
  maxHp: 1100, speed: 4.4, aggroR: 24, leash: 34, resetR: 70, radius: 1.7, attackR: 4.1
};
const TM = (id, name, dmg, range, windup, dur, extra = {}) => ({ id, name, kind: extra.kind || 'slash', dmg, range, windup, dur, cd: 0.5, ...extra });
export const TITAN_MOVES = {
  slash:  TM('t-slash',  'BLADE SLASH', 18, 4.7, 0.70, 1.25),
  thrust: TM('t-thrust', 'BLADE THRUST', 16, 5.6, 0.55, 1.05, { kind: 'thrust' }),
  smash:  TM('t-smash',  'SKY CRASH',   32, 5.2, 1.05, 1.80, { kind: 'smash', heavy: true }),
  sweep:  TM('t-sweep',  'CHAOS SPIN',  24, 6.0, 0.85, 1.55, { kind: 'sweep', spin: true, heavy: true })
};
const BAG = ['slash', 'slash', 'thrust', 'smash', 'sweep'];

// ---- joints in model units (measured from the mesh: A-pose, 8.46 tall, faces +Z, feet on y = 0) ----
export const TITAN_SPEC = makeSpec({
  hips: [0, 3.5, 0], spine: [0, 4.7, 0], head: [0, 7.0, 0.1],
  shoulder: [1.55, 6.55, 0], elbow: [2.15, 5.35, 0.25], wrist: [2.75, 4.65, 0.9], hand: [2.85, 4.25, 1.05],
  hip: [0.85, 3.3, 0], knee: [0.95, 1.75, 0.2], ankle: [0.95, 0.55, 0], toe: [0.95, 0.1, 0.9]
}, {
  hips: [[0, 3.0, 0], [0, 3.9, 0], 1.6], spine: [[0, 3.9, 0], [0, 6.1, 0], 1.5], head: [[0, 7.0, 0], [0, 8.4, 0], 0.9],
  arm: 0.7, fore: 0.6, thigh: 0.95, shin: 0.65, foot: 0.6
}, 0.11);

const TAU = Math.PI * 2;
const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;
function angleLerp(a, b, t) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * t; }

// ---- poses. Same axes as demonRig.js: rotation.x < 0 swings a hanging limb FORWARD, rotation.z < 0 swings his right limbs outward.
// The blade is in the right hand (armR / foreR).
export function poseTitan(rig, s) {
  const B = rig.bones;
  for (const b of Object.values(B)) b.rotation.set(0, 0, 0);
  const t = s.t || 0, W = s.walkW || 0, ph = s.walkT || 0, sw = Math.sin(ph) * W, cs = Math.cos(ph), br = Math.sin(t * 1.8);
  B.spine.rotation.x = 0.025 * br + 0.06 * W; B.spine.rotation.y = 0.1 * sw; B.head.rotation.x = -0.03 * br; B.hips.rotation.y = -0.08 * sw;
  B.armL.rotation.x = 0.5 * sw; B.armL.rotation.z = 0.08 + 0.02 * br; B.foreL.rotation.x = -0.2 - 0.5 * W;
  B.armR.rotation.x = -0.25 - 0.3 * sw; B.armR.rotation.z = -0.1; B.foreR.rotation.x = -0.55 - 0.3 * W;   // the blade is held out in front
  B.thighL.rotation.x = -0.7 * sw; B.thighR.rotation.x = 0.7 * sw;
  B.shinL.rotation.x = 0.08 + 0.7 * W * Math.max(0, cs); B.shinR.rotation.x = 0.08 + 0.7 * W * Math.max(0, -cs);

  if (s.state === 'dead') {
    B.armL.rotation.set(0.4, 0, 0.7); B.armR.rotation.set(0.2, 0, -0.9); B.foreL.rotation.x = B.foreR.rotation.x = -0.3;
    B.thighL.rotation.set(-0.1, 0, 0.15); B.thighR.rotation.set(-0.1, 0, -0.15); B.head.rotation.x = -0.35;
    return;
  }
  if (s.state === 'stagger') {
    const f = Math.max(0, Math.min(1, s.hitF || 0));
    B.spine.rotation.x = -0.3 * f; B.head.rotation.x = -0.5 * f; B.armL.rotation.set(0.5 * f, 0, 0.7 * f); B.armR.rotation.x += 0.5 * f;
    B.thighL.rotation.x = -0.2 * f; B.thighR.rotation.x = 0.2 * f; B.shinL.rotation.x = B.shinR.rotation.x = 0.4 * f;
    return;
  }
  if (s.state === 'attack' && s.move) {
    const k = s.move.kind, p = s.p, hp = s.hitP;
    let e = 0, a = 0, rec = 0;                       // e: coiled, a: snapped out, rec: relaxing
    if (p < hp) e = smooth(p / hp);
    else { const u = (p - hp) / (1 - hp); e = 1; a = smooth(u / 0.2); rec = smooth((u - 0.45) / 0.55); }
    const m = e * (1 - rec);
    const armR = B.armR.rotation, foreR = B.foreR.rotation, armL = B.armL.rotation, foreL = B.foreL.rotation;
    if (k === 'slash') {                              // from high behind the right shoulder, diagonally across
      armR.x = lerp(1.0, -1.6, a) * m + armR.x * (1 - m); armR.z = lerp(-1.3, 0.1, a) * m + armR.z * (1 - m);
      foreR.x = lerp(-0.7, -0.15, a) * m + foreR.x * (1 - m);
      B.spine.rotation.y = lerp(-0.7, 0.8, a) * m; B.hips.rotation.y = -B.spine.rotation.y * 0.4;
      armL.x = -0.5 * m; foreL.x = -1.3 * m;
      B.thighL.rotation.x = -0.3 * m; B.shinL.rotation.x = 0.5 * m; B.thighR.rotation.x = 0.25 * m;
    } else if (k === 'thrust') {                      // pull back, then drive the blade straight ahead
      armR.x = lerp(0.35, -1.55, a) * m + armR.x * (1 - m); armR.z = -0.05 * m; foreR.x = lerp(-1.5, -0.05, a) * m + foreR.x * (1 - m);
      B.spine.rotation.y = lerp(-0.5, 0.45, a) * m; armL.x = -0.4 * m; foreL.x = -1.1 * m;
      B.thighL.rotation.x = lerp(0.1, -0.5, a) * m; B.shinL.rotation.x = 0.4 * m; B.thighR.rotation.x = lerp(0, 0.35, a) * m; B.shinR.rotation.x = 0.3 * m;
    } else if (k === 'smash') {                       // both arms overhead, then the blade crashes down
      armR.x = lerp(-2.85, -0.55, a) * m + armR.x * (1 - m); armR.z = -0.12 * m; foreR.x = lerp(-0.6, -0.1, a) * m + foreR.x * (1 - m);
      armL.x = lerp(-2.7, -0.7, a) * m + armL.x * (1 - m); foreL.x = lerp(-0.5, -0.1, a) * m;
      B.spine.rotation.x = lerp(-0.3, 0.5, a) * m; B.head.rotation.x = -0.2 * m;
      B.thighL.rotation.x = lerp(0.1, -0.4, a) * m; B.thighR.rotation.x = lerp(0.1, 0.2, a) * m; B.shinL.rotation.x = B.shinR.rotation.x = 0.35 * m;
    } else {                                          // sweep: arms wide, the blade whirls round (the whole body spins in titan.pose)
      armR.x = -0.15 * m + armR.x * (1 - m); armR.z = -1.45 * m + armR.z * (1 - m); foreR.x = -0.1 * m + foreR.x * (1 - m);
      armL.z = 1.2 * m; armL.x = 0.1 * m; B.spine.rotation.x = 0.15 * m;
      B.thighL.rotation.x = -0.3 * m; B.thighR.rotation.x = 0.3 * m; B.shinL.rotation.x = B.shinR.rotation.x = 0.4 * m;
    }
  }
}

function fixMaterial(m, bright, glow) {   // plain Lambert lighting: cheap on a phone
  return new THREE.MeshLambertMaterial({
    map: m.map || null, color: new THREE.Color(bright, bright, bright),
    emissive: glow ? 0xffffff : 0x1a0f0a, emissiveMap: glow ? (m.emissiveMap || null) : null,
    side: THREE.DoubleSide, alphaTest: m.alphaTest || (m.transparent ? 0.35 : 0)
  });
}

// env: { floorAt(x, z, y), canStand(x, z) -> bool, groundAt(x, z), post: { x, z } }
export async function addTitan(scene, env) {
  const loader = new GLTFLoader();
  const [gt, gb] = await Promise.all([loader.loadAsync('./models/thor.glb'), loader.loadAsync('./models/blades_of_exile.glb')]);

  const model = gt.scene, mats = [];
  model.traverse(o => { if (!o.isMesh) return; o.material = fixMaterial(o.material, 1.25, false); o.frustumCulled = false; mats.push(o.material); });
  const rig = rigDemon(model, TITAN_SPEC);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
  if (!(size.y > 0) || !isFinite(size.y)) throw new Error('thor model has no size');
  const k = TITAN_HEIGHT / size.y;
  const fit = new THREE.Group();
  fit.scale.setScalar(k);
  fit.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
  fit.add(model);

  // the Blades of Exile in his right hand (a child of the forearm bone: it follows every swing)
  const blade = gb.scene, wmats = [];
  blade.traverse(o => { if (!o.isMesh) return; o.material = fixMaterial(o.material, 1.35, true); o.frustumCulled = false; wmats.push(o.material); });
  blade.updateMatrixWorld(true);
  const wb = new THREE.Box3().setFromObject(blade), wsize = wb.getSize(new THREE.Vector3());
  const wk = (WEAPON_LEN / k) / Math.max(wsize.x, wsize.y, wsize.z);          // blade model units -> Thor model units
  const weapon = new THREE.Group();
  blade.position.set(-WEAPON_GRIP[0], -WEAPON_GRIP[1], -WEAPON_GRIP[2]);     // grip point to the origin
  weapon.add(blade);
  weapon.scale.setScalar(wk);
  weapon.rotation.set(...WEAPON_ROT);
  const J = TITAN_SPEC.J;
  weapon.position.set(-(J.wrist[0] - J.elbow[0]), J.wrist[1] - J.elbow[1], J.wrist[2] - J.elbow[2]);   // right hand = mirrored left
  rig.bones.foreR.add(weapon);

  const body = new THREE.Group(); body.add(fit);
  const holder = new THREE.Group(); holder.add(body); holder.visible = false; scene.add(holder);

  const brain = new GuardBrain(Math.random, TITAN, TITAN_MOVES, BAG);
  const G = {
    brain, group: holder, ready: false, radius: TITAN.radius, height: TITAN_HEIGHT, name: TITAN.name,
    x: 0, y: 0, z: 0, face: 0, vx: 0, vz: 0, post: { x: env.post.x, z: env.post.z, face: 0 },
    get alive() { return brain.alive; }, get aggro() { return brain.aggro; }, get hp() { return brain.hp; }, get maxHp() { return TITAN.maxHp; }
  };
  let t = 0, walkT = 0, walkW = 0, hitT = 0, hitDur = 0.3, flash = 0, fade = 0, spinAng = 0;

  // sparks when he is hit
  const c = document.createElement('canvas'); c.width = c.height = 64;
  { const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,200,120,.9)'); gr.addColorStop(1, 'rgba(255,90,30,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }
  const spTex = new THREE.CanvasTexture(c), sparks = [];
  for (let i = 0; i < 6; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })); s.visible = false; scene.add(s); sparks.push({ s, t: 0, big: 1 }); }
  G.spark = (x, y, z, big = 1) => { const sp = sparks.find(q => q.t <= 0) || sparks[0]; sp.t = 0.2; sp.big = big; sp.s.position.set(x, y, z); sp.s.visible = true; };

  function place() {
    G.x = G.post.x; G.z = G.post.z; G.y = env.groundAt(G.x, G.z); G.face = G.post.face;
    holder.position.set(G.x, G.y, G.z); holder.rotation.y = G.face; holder.visible = true; G.ready = true;
  }
  place();
  const setColor = (r, g, b) => { for (const m of mats) m.color.setRGB(r, g, b); };

  function pose() {
    body.position.set(0, 0, 0); body.rotation.set(0, 0, 0);
    const st = brain.striker, m = brain.cur;
    let tel = 0;
    const attacking = brain.state === 'attack' && st.move && m;
    if (!brain.alive) {
      const f = smooth(brain.t / 1.1);
      body.rotation.x = -Math.PI / 2 * f; body.position.y = 0.5 * f; body.position.z = -0.6 * f;
    } else if (attacking) {
      const p = st.p, hp = st.hitP;
      if (p < hp) {
        const e = smooth(p / hp); tel = e;
        body.rotation.x = -0.18 * e; body.position.z = -0.3 * e;
        if (m.kind === 'sweep') body.rotation.y = TAU * e;
      } else {
        const f = smooth(1 - (p - hp) / (1 - hp));
        body.rotation.x = (m.kind === 'smash' ? 0.3 : 0.12) * f; body.position.z = (m.kind === 'thrust' ? 1.2 : 0.8) * f;
        if (m.kind === 'sweep') body.rotation.y = TAU * (1 + 0.6 * (1 - f));
      }
    } else if (brain.state === 'stagger' || hitT > 0) {
      const f = hitDur > 0 ? Math.max(0, hitT / hitDur) : 0;
      body.rotation.x = -0.2 * f; body.position.z = -0.3 * f;
    } else {
      body.position.y = 0.03 * Math.sin(t * 1.8) + Math.abs(Math.sin(walkT)) * 0.13 * walkW;
      body.rotation.x = 0.07 * walkW;
    }
    poseTitan(rig, {
      t, walkT, walkW, state: !brain.alive ? 'dead' : attacking ? 'attack' : (brain.state === 'stagger' || hitT > 0) ? 'stagger' : 'idle',
      move: m, p: st.p, hitP: st.hitP, hitF: hitDur > 0 ? Math.max(0, hitT / hitDur) : 0
    });
    if (flash > 0) setColor(3.2, 1.1, 0.9);
    else setColor(1.25 + 1.2 * tel, 1.25 - 0.4 * tel, 1.25 - 0.8 * tel);   // glows orange while winding up
  }

  G.hurt = function (dmg, move, px, pz) {
    if (!G.ready) return null;
    const res = brain.hurt(dmg, move);
    if (!res) return null;
    const dx = G.x - px, dz = G.z - pz, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    flash = 0.14;
    G.spark(G.x - ux * 1.2, G.y + 2.6, G.z - uz * 1.2, res.killed ? 2.2 : 1.4);
    if (res.staggered) { const push = res.killed ? 5 : 2.5; G.vx = ux * push; G.vz = uz * push; hitDur = res.killed ? 1 : 0.3; hitT = hitDur; }
    return res;
  };
  G.inReach = (px, pz, range) => G.ready && brain.alive && Math.hypot(px - G.x, pz - G.z) - G.radius <= range + 0.5;
  G.blocksShot = p => G.ready && brain.alive && Math.hypot(p.x - G.x, p.z - G.z) < G.radius + 0.3 && p.y > G.y && p.y < G.y + TITAN_HEIGHT;
  G.collide = function (player) {   // solid: the player is pushed out of his body
    if (!G.ready || !brain.alive || Math.abs(player.y - G.y) > 3) return;
    const dx = player.x - G.x, dz = player.z - G.z, d = Math.hypot(dx, dz), min = G.radius + 0.45;
    if (d >= min) return;
    const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0;
    const nx = G.x + ux * min, nz = G.z + uz * min;
    if (env.canStand(nx, nz)) { player.x = nx; player.z = nz; }
    else { const bx = player.x - ux * min, bz = player.z - uz * min; if (env.canStand(bx, bz)) { G.x = bx; G.z = bz; G.vx = G.vz = 0; } }
  };
  G.reset = function (grace = 0) {
    brain.reset(grace); hitT = 0; flash = 0; fade = 0; G.vx = G.vz = 0;
    for (const m of [...mats, ...wmats]) { m.transparent = false; m.opacity = 1; }
    place();
  };

  G.update = function (dt, player) {
    t += dt;
    for (const sp of sparks) {
      if (sp.t <= 0) continue;
      sp.t -= dt; const f = Math.max(0, sp.t / 0.2);
      sp.s.scale.setScalar((1.8 - f) * sp.big * 1.4); sp.s.material.opacity = f; sp.s.visible = sp.t > 0;
    }
    flash = Math.max(0, flash - dt); hitT = Math.max(0, hitT - dt);
    const out = { hit: null };
    if (!G.ready) return out;
    const far = Math.hypot(player.x - G.x, player.z - G.z);
    holder.visible = far < 260 && (brain.alive || fade < 1);

    if (!brain.alive) {
      brain.update(dt, 99);
      const kx = G.x + G.vx * dt, kz = G.z + G.vz * dt;
      if (env.canStand(kx, kz)) { G.x = kx; G.z = kz; }
      G.vx *= Math.exp(-6 * dt); G.vz *= Math.exp(-6 * dt);
      if (brain.t > 3) {
        fade = Math.min(1, (brain.t - 3) / 1.5);
        for (const m of [...mats, ...wmats]) { m.transparent = true; m.opacity = 1 - fade; }
        if (fade >= 1) holder.visible = false;
      }
      holder.position.set(G.x, G.y, G.z); pose();
      return out;
    }
    if (far > 200) { holder.position.set(G.x, G.y, G.z); return out; }   // far away: asleep, no animation

    const dx = player.x - G.x, dz = player.z - G.z, dist = Math.hypot(dx, dz) || 1e-3, ux = dx / dist, uz = dz / dist;
    const r = brain.update(dt, dist);
    out.hit = r.hit;
    let sp = 0, mx = ux, mz = uz;
    const enr = brain.enraged ? 1.25 : 1;
    if (r.act === 'chase') sp = TITAN.speed * enr;
    else if (r.act === 'lunge') sp = dist > 2 ? 3.8 : 0;
    else if (r.act === 'retreat') sp = -2.8;
    else if (r.act === 'home') { const hx = G.post.x - G.x, hz = G.post.z - G.z, hd = Math.hypot(hx, hz); if (hd > 0.4) { sp = 3.5; mx = hx / hd; mz = hz / hd; } }
    const moving = sp !== 0 && r.act !== 'lunge';
    walkW += ((moving ? 1 : 0) - walkW) * Math.min(1, dt * 8);
    if (moving) walkT += dt * 7;
    let nx = G.x + mx * sp * dt + G.vx * dt, nz = G.z + mz * sp * dt + G.vz * dt;
    G.vx *= Math.exp(-6 * dt); G.vz *= Math.exp(-6 * dt);
    const px = nx - G.post.x, pz = nz - G.post.z, pd = Math.hypot(px, pz);
    if (pd > TITAN.leash) { nx = G.post.x + px / pd * TITAN.leash; nz = G.post.z + pz / pd * TITAN.leash; }
    if (env.canStand(nx, nz)) { G.x = nx; G.z = nz; } else { G.vx = G.vz = 0; }
    G.y += (env.groundAt(G.x, G.z) - G.y) * Math.min(1, dt * 12);
    const idle = brain.state === 'idle' && !brain.aggro;
    G.face = angleLerp(G.face, idle ? G.post.face : Math.atan2(dx, dz), Math.min(1, dt * (brain.state === 'attack' ? 3 : 7)));
    holder.position.set(G.x, G.y, G.z); holder.rotation.y = G.face;
    pose();
    return out;
  };
  return G;
}
