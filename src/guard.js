// The demon guardian of the Monkey Temple's fire gate (public/models/demon.glb, 11.6k tris).
// The model has no skeleton and no animation clips, so demonRig.js builds a skeleton for him (auto-rig: every vertex is
// skinned to the nearest bones) and animates real arms and legs: breathing, walking / running, jab, hook, kick,
// spin kick, hit reaction, fall. On top of that the whole body leans, lunges and spins here. What he *does* is decided
// in combat.js (GuardBrain).
//
// SIZE: the raw model is ~520 units tall (Sketchfab / FBX centimetres) so it is measured with a Box3 when it loads
// and scaled to GUARD_HEIGHT metres, feet on the ground, centred on his post. Change GUARD_HEIGHT to resize him.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GuardBrain, GUARD } from './combat.js';
import { rigDemon, poseDemon } from './demonRig.js';
import { GATE, GATE_DIR, GATE_OUT } from './sanctum.js';

export const GUARD_HEIGHT = 2.9;   // metres. The hero is ~1.8 m, so the demon towers over him.
const FRONT_FIX = 0;               // the model faces +Z like the hero; set Math.PI here if it ever faces backwards
const COLOR = 1.6;                 // texture brightness (the demon textures are very dark)

const TAU = Math.PI * 2;
const smooth = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
function angleLerp(a, b, t) {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return a + d * t;
}

function sparkTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.3, 'rgba(255,220,140,.9)'); grad.addColorStop(1, 'rgba(255,120,40,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export async function addGuard(scene, env) {
  // env: { surfaceAt(x, z) -> null | Infinity | floor height (temple walk grid),  floorAt(x, z, y) -> floor height }
  const gltf = await new GLTFLoader().loadAsync('./models/demon.glb');
  const model = gltf.scene;
  const mats = [];
  model.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    const mat = new THREE.MeshLambertMaterial({
      map: m.map || null, color: new THREE.Color(COLOR, COLOR, COLOR),
      emissive: m.emissiveMap ? 0xffffff : 0x2a1610, emissiveMap: m.emissiveMap || null,   // glowing eyes / veins
      side: THREE.DoubleSide, alphaTest: m.name === 'Others' ? 0.5 : 0                      // horns, hood and skirt have cut-out edges
    });
    o.material = mat; o.frustumCulled = false; mats.push(mat);
  });

  const rig = rigDemon(model);   // skeleton + skinning (src/demonRig.js)

  // ---- fit: measure, scale to GUARD_HEIGHT, stand on y = 0 in the middle ----
  model.rotation.y = FRONT_FIX;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
  if (!(size.y > 0) || !isFinite(size.y)) throw new Error('demon model has no size');
  const k = GUARD_HEIGHT / size.y;
  const fit = new THREE.Group();
  fit.scale.setScalar(k);
  fit.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
  fit.add(model);
  const body = new THREE.Group();     // procedural animation
  body.add(fit);
  const holder = new THREE.Group();   // world position + yaw
  holder.add(body);
  holder.visible = false;
  scene.add(holder);

  // ---- impact sparks ----
  const spTex = sparkTexture();
  const sparks = [];
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    s.visible = false; scene.add(s); sparks.push({ s, t: 0, big: 1 });
  }

  // ---- state ----
  const brain = new GuardBrain();
  const G = {
    brain, group: holder, ready: false, radius: GUARD.radius, height: GUARD_HEIGHT,
    x: 0, y: 0, z: 0, face: 0, vx: 0, vz: 0,
    post: { x: 0, z: 0, y: 0, face: GATE_OUT.face },
    get alive() { return brain.alive; }, get aggro() { return brain.aggro; },
    get hp() { return brain.hp; }, get maxHp() { return GUARD.maxHp; }
  };
  let t = 0, walkT = 0, walkW = 0, hitT = 0, hitDur = 0.3, air = 0, flash = 0, tryT = 0, fade = 0;
  let atkSide = -1, wasAttack = false;   // which arm / leg he uses: alternates from one attack to the next

  // The post: in front of the fire gate, on the temple's top platform. Needs the temple walk grid (loads a moment
  // after start) so he never stands inside a wall or in mid-air.
  function tryReady(dt) {
    tryT += dt;
    if (env.surfaceAt(GATE.x, GATE.z) === null && tryT < 8) return;      // grid not loaded yet
    const ok = (x, z, y) => { const s = env.surfaceAt(x, z); return s !== null && isFinite(s) && Math.abs(s - y) < 0.9; };
    let post = null;
    for (const d of [3.9, 3.4, 4.4, 3.0, 5.0, 2.6]) {
      const x = GATE.x + GATE_DIR.x * d, z = GATE.z + GATE_DIR.z * d, y = env.surfaceAt(x, z);
      if (y !== null && isFinite(y) && Math.abs(y - GATE.y) < 0.9 &&
          [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([ox, oz]) => ok(x + ox, z + oz, y))) { post = { x, z, y }; break; }
    }
    if (!post) post = { x: GATE_OUT.x, z: GATE_OUT.z, y: GATE.y };
    G.post = { ...post, face: GATE_OUT.face };
    G.x = post.x; G.z = post.z; G.y = post.y; G.face = G.post.face;
    holder.position.set(G.x, G.y, G.z); holder.rotation.y = G.face;
    holder.visible = true; G.ready = true;
  }
  const canStand = (x, z) => { const s = env.surfaceAt(x, z); return s !== null && isFinite(s) && Math.abs(s - G.y) < 0.8; };

  function setColor(r, g, b) { for (const m of mats) m.color.setRGB(r, g, b); }

  // ---- procedural pose ----
  function pose() {
    body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); body.scale.set(1, 1, 1);
    const st = brain.striker, m = brain.cur;
    let tel = 0;
    if (!brain.alive) {
      const f = smooth(brain.t / 0.9);                              // topples over backwards
      body.rotation.x = -Math.PI / 2 * f; body.position.y = 0.32 * f; body.position.z = -0.4 * f;
    } else if (brain.state === 'attack' && st.move && m) {
      const p = st.p, hp = st.hitP, kick = m.kind === 'kick';
      if (p < hp) {                                                  // wind-up: lean back, coil
        const e = smooth(p / hp);
        body.rotation.x = -(kick ? 0.5 : 0.35) * e; body.position.z = -0.25 * e; body.position.y = (kick ? 0.12 : 0) * e;
        if (m.spin) body.rotation.y = TAU * e;
        tel = e;
      } else {                                                       // strike: lunge forward, recover
        const f = smooth(1 - (p - hp) / (1 - hp));
        body.rotation.x = (kick ? -0.25 : 0.4) * f; body.position.z = (kick ? 0.55 : 0.75) * f; body.position.y = (kick ? 0.2 : 0) * f;
        body.rotation.z = (m.aim && m.aim[0] ? -0.25 : 0) * f;      // the hook swings in from the side
      }
    } else if (brain.state === 'stagger' || hitT > 0) {
      const f = hitDur > 0 ? Math.max(0, hitT / hitDur) : 0;
      body.rotation.x = -(air > 0 ? 0.6 : 0.35) * f; body.position.z = -0.3 * f;
      if (air > 0) body.position.y = 0.9 * Math.sin(Math.PI * (1 - air / 0.85));
    } else {
      const b = Math.sin(t * 2.1);                                   // breathing
      body.position.y = 0.02 * b; body.scale.y = 1 + 0.012 * b; body.rotation.z = 0.025 * Math.sin(t * 1.1);
      body.position.y += Math.abs(Math.sin(walkT)) * 0.11 * walkW;   // walking bob + lean
      body.rotation.x += 0.1 * walkW; body.rotation.z += Math.sin(walkT) * 0.07 * walkW;
    }
    // limbs (arms, legs, head, torso twist) on the skeleton
    const attacking = brain.state === 'attack' && st.move && m;
    if (attacking && !wasAttack) atkSide = m.aim && Math.abs(m.aim[0]) > 0.3 ? -1 : -atkSide;   // a hook comes from his right, others alternate
    wasAttack = !!attacking;
    poseDemon(rig, {
      t, walkT, walkW,
      state: !brain.alive ? 'dead' : attacking ? 'attack' : (brain.state === 'stagger' || hitT > 0) ? 'stagger' : 'idle',
      move: m, p: st.p, hitP: st.hitP, side: atkSide,
      hitF: hitDur > 0 ? Math.max(0, hitT / hitDur) : 0, air
    });
    // colour: red flash when hit, orange glow while winding up an attack (so the player can see it coming)
    if (flash > 0) setColor(3.2, 1.0, 0.9);
    else setColor(COLOR + 1.3 * tel, COLOR - 0.5 * tel, COLOR - 0.9 * tel);
  }

  G.hurt = function (dmg, move, px, pz) {
    if (!G.ready) return null;
    const res = brain.hurt(dmg, move);
    if (!res) return null;
    const dx = G.x - px, dz = G.z - pz, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    flash = 0.14;
    G.spark(G.x - ux * 0.5, G.y + 1.7, G.z - uz * 0.5, res.launched || res.killed ? 1.7 : 1);
    if (res.staggered) {
      const push = res.killed ? 6 : res.launched ? 9 : 5;
      G.vx = ux * push; G.vz = uz * push;
      hitDur = res.launched || res.killed ? 0.85 : 0.3; hitT = hitDur; air = res.launched && !res.killed ? 0.85 : 0;
    }
    return res;
  };
  G.spark = function (x, y, z, big = 1) {
    const sp = sparks.find(s => s.t <= 0) || sparks[0];
    sp.t = 0.2; sp.big = big; sp.s.position.set(x, y, z); sp.s.visible = true;
  };
  G.blocksShot = p => G.ready && brain.alive && Math.hypot(p.x - G.x, p.z - G.z) < G.radius + 0.4 && p.y > G.y && p.y < G.y + GUARD_HEIGHT;
  G.inReach = (px, pz, range) => G.ready && brain.alive && Math.hypot(px - G.x, pz - G.z) - G.radius <= range + 0.5;
  // he is solid: push the player out of his body. The push must never shove the player into a wall, the railing or
  // off the platform (that is what used to wedge the player in the temple): if the player has no room, the demon
  // gives way instead, and if neither can move they simply overlap for a moment rather than get stuck.
  const standable = (x, z, y) => { const s = env.surfaceAt(x, z); return s !== null && isFinite(s) && Math.abs(s - y) < 0.9; };
  G.collide = function (player) {
    if (!G.ready || !brain.alive || Math.abs(player.y - G.y) > 2) return;
    const dx = player.x - G.x, dz = player.z - G.z, d = Math.hypot(dx, dz), min = G.radius + 0.45;
    if (d >= min) return;
    const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0;
    const tx = -uz, tz = ux;                                   // sideways, to slide round him
    const tries = [[ux, uz], [ux * 0.7 + tx * 0.7, uz * 0.7 + tz * 0.7], [ux * 0.7 - tx * 0.7, uz * 0.7 - tz * 0.7], [tx, tz], [-tx, -tz]];
    for (const [ax, az] of tries) {                            // 1. move the player
      const nx = G.x + ax * min, nz = G.z + az * min;
      if (standable(nx, nz, player.y) && standable(nx + ax * 0.3, nz + az * 0.3, player.y)) { player.x = nx; player.z = nz; return; }
    }
    for (const [ax, az] of tries) {                            // 2. no room for the player: the demon steps back
      const nx = player.x - ax * min, nz = player.z - az * min;
      if (canStand(nx, nz)) { G.x = nx; G.z = nz; G.vx = G.vz = 0; return; }
    }
  };
  G.reset = function (grace = 0) {
    brain.reset(grace);
    hitT = 0; air = 0; flash = 0; fade = 0; G.vx = G.vz = 0;
    for (const m of mats) { m.transparent = false; m.opacity = 1; }
    if (G.ready) { G.x = G.post.x; G.z = G.post.z; G.y = G.post.y; G.face = G.post.face; holder.visible = true; }
  };

  G.update = function (dt, player) {
    t += dt;
    for (const sp of sparks) {
      if (sp.t <= 0) continue;
      sp.t -= dt;
      const f = Math.max(0, sp.t / 0.2);
      sp.s.scale.setScalar((1.8 - 1.0 * f) * sp.big * 1.1); sp.s.material.opacity = f; sp.s.visible = sp.t > 0;
    }
    flash = Math.max(0, flash - dt); hitT = Math.max(0, hitT - dt); air = Math.max(0, air - dt);
    const out = { hit: null };
    if (!G.ready) { tryReady(dt); return out; }

    if (!brain.alive) {                                              // fall over, lie there, fade out
      brain.update(dt, 99);
      const kx = G.x + G.vx * dt, kz = G.z + G.vz * dt;
      if (canStand(kx, kz)) { G.x = kx; G.z = kz; }
      G.vx *= Math.exp(-6 * dt); G.vz *= Math.exp(-6 * dt);
      if (brain.t > 2.5) {
        fade = Math.min(1, (brain.t - 2.5) / 1.5);
        for (const m of mats) { m.transparent = true; m.opacity = 1 - fade; }
        if (fade >= 1) holder.visible = false;
      }
      holder.position.set(G.x, G.y, G.z);
      pose();
      return out;
    }

    const dx = player.x - G.x, dz = player.z - G.z, dist = Math.hypot(dx, dz) || 1e-3;
    const ux = dx / dist, uz = dz / dist;
    const r = brain.update(dt, dist);
    out.hit = r.hit;

    let sp = 0, mx = ux, mz = uz;
    const enr = brain.enraged ? 1.25 : 1;
    if (r.act === 'chase') sp = GUARD.speed * enr;
    else if (r.act === 'lunge') sp = dist > 1.4 ? 3.4 : 0;
    else if (r.act === 'retreat') sp = -2.6;
    else if (r.act === 'home') {
      const hx = G.post.x - G.x, hz = G.post.z - G.z, hd = Math.hypot(hx, hz);
      if (hd > 0.25) { sp = 3; mx = hx / hd; mz = hz / hd; }
    }
    const moving = sp !== 0 && r.act !== 'lunge';
    walkW += ((moving ? 1 : 0) - walkW) * Math.min(1, dt * 8);
    if (moving) walkT += dt * 9;

    let nx = G.x + mx * sp * dt + G.vx * dt, nz = G.z + mz * sp * dt + G.vz * dt;
    G.vx *= Math.exp(-6 * dt); G.vz *= Math.exp(-6 * dt);
    const px = nx - G.post.x, pz = nz - G.post.z, pd = Math.hypot(px, pz);
    if (pd > GUARD.leash) { nx = G.post.x + px / pd * GUARD.leash; nz = G.post.z + pz / pd * GUARD.leash; }   // stays near the gate
    if (canStand(nx, nz)) { G.x = nx; G.z = nz; }
    else { G.vx = G.vz = 0; }
    const fy = env.floorAt(G.x, G.z, G.y);
    G.y += (fy - G.y) * Math.min(1, dt * 14);

    const idle = brain.state === 'idle' && !brain.aggro;
    const want = idle ? G.post.face : Math.atan2(dx, dz);
    G.face = angleLerp(G.face, want, Math.min(1, dt * (brain.state === 'attack' ? 3 : 8)));
    holder.position.set(G.x, G.y, G.z);
    holder.rotation.y = G.face;
    pose();
    return out;
  };

  return G;
}
