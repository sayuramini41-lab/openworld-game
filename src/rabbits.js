// Wild rabbits: small warrens in the grassy regions. They graze, wander in short hops and
// bolt away when the player gets close (further away when sprinting).
// rabbit.glb is a rigged model with no clips, so the hop (arc, pitch, landing squash) is procedural.
// Model faces +Z. Rabbits that are far away are hidden and frozen to keep phones fast.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { REGIONS, HALF, biomeAt, heightAt, findSpawn } from './world.js';
import { canWalk, BLEND_R, TEMPLE_BLOCK_R } from './sites.js';

const MODEL_SCALE = 0.14;      // model is ~4 units long -> ~0.55 m rabbit
const GROUPS = 5, PER_GROUP = [3, 4];
const HOME_R = 22;             // wander radius around the warren
const SHOW_R = 110, ACTIVE_R = 140;
const FLEE_R = 12, FLEE_R_SPRINT = 19, CALM_R = 22;   // CALM_R: a spooked rabbit keeps running until this far away
const HABITATS = ['plains', 'forest', 'jungle'];

export async function loadRabbitTemplate() {
  const gltf = await new Promise((res, rej) => new GLTFLoader().load('./models/rabbit.glb', res, undefined, rej));
  const root = gltf.scene;
  root.traverse(o => {
    if (o.isMesh || o.isSkinnedMesh) {
      o.frustumCulled = false;
      const m = o.material;
      o.material = new THREE.MeshLambertMaterial({
        map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x1a1a1a, side: THREE.DoubleSide
      });
    }
  });
  return root;
}

const rndSeed = s => () => (s = (s * 16807) % 2147483647) / 2147483647;

// pick spawn points for the warrens: dry, fairly flat grass away from temples
function pickWarrens(groundAt, sites) {
  const rnd = rndSeed(777);
  const ok = (x, z) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 30) return false;
    if (heightAt(x, z) < 1.5) return false;
    if (sites.some(s => Math.hypot(s.x - x, s.z - z) < BLEND_R + 6)) return false;
    const h = groundAt(x, z);
    return [[6, 0], [-6, 0], [0, 6], [0, -6]].every(([dx, dz]) => Math.abs(groundAt(x + dx, z + dz) - h) < 1.6);
  };
  const out = [];
  // first warren close to the spawn point so the player sees rabbits straight away
  const sp = findSpawn();
  for (let i = 0; i < 400 && out.length < 1; i++) {
    const a = rnd() * 6.283, d = 22 + rnd() * 18, x = sp.x + Math.cos(a) * d, z = sp.z + Math.sin(a) * d;
    if (ok(x, z)) out.push({ x, z });
  }
  const regs = REGIONS.map((r, i) => ({ r, i })).filter(({ r }) => HABITATS.includes(r.id));
  for (let tries = 0; tries < 6000 && out.length < GROUPS; tries++) {
    const { r, i } = regs[Math.floor(rnd() * regs.length)];
    const x = r.cx + (rnd() * 2 - 1) * r.R, z = r.cz + (rnd() * 2 - 1) * r.R;
    if (biomeAt(x, z) !== i || !ok(x, z)) continue;
    if (out.some(p => Math.hypot(p.x - x, p.z - z) < 60)) continue;
    out.push({ x, z });
  }
  return out;
}

const angleLerp = (a, b, t) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

// env: { groundAt, sites }.  template: the loaded rabbit scene.
export function spawnRabbits(scene, template, env) {
  const { groundAt, sites } = env;
  const rnd = rndSeed(31337);
  const rabbits = [];

  for (const w of pickWarrens(groundAt, sites)) {
    const n = PER_GROUP[0] + Math.floor(rnd() * (PER_GROUP[1] - PER_GROUP[0] + 1));
    for (let k = 0; k < n; k++) {
      const x = w.x + (rnd() * 2 - 1) * 6, z = w.z + (rnd() * 2 - 1) * 6;
      const g = new THREE.Group(), body = new THREE.Group(), model = cloneSkinned(template);
      const s = MODEL_SCALE * (0.85 + rnd() * 0.3);
      model.scale.setScalar(s);
      body.add(model); g.add(body); scene.add(g);
      const r = {
        g, body, x, z, y: groundAt(x, z), yaw: rnd() * 6.283, hx: w.x, hz: w.z,
        hop: null, hopsLeft: 0, idleT: rnd() * 3, land: 0, graze: rnd() < 0.5, t: rnd() * 10, fleeing: false
      };
      g.position.set(r.x, r.y, r.z); g.rotation.y = r.yaw;
      rabbits.push(r);
    }
  }

  // can a rabbit stand at (x, z) and reach it from (r.x, r.z)?
  function reachable(r, x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 12) return false;
    if (groundAt(x, z) < 0.5) return false;                                           // water / shore
    if (sites.some(s => Math.hypot(s.x - x, s.z - z) < TEMPLE_BLOCK_R + 4)) return false;
    const dx = x - r.x, dz = z - r.z, d = Math.hypot(dx, dz) || 1;
    return canWalk(groundAt, sites, r.x, r.z, dx / d, dz / d, r.y);
  }

  // start one hop of `len` metres towards heading `ang`; false if that way is blocked
  function startHop(r, ang, len, dur, h) {
    const tx = r.x + Math.sin(ang) * len, tz = r.z + Math.cos(ang) * len;
    if (!reachable(r, tx, tz)) return false;
    r.hop = { sx: r.x, sz: r.z, sy: r.y, tx, tz, ty: groundAt(tx, tz), t: 0, dur, h };
    r.ang = ang;
    return true;
  }

  function think(r, px, pz, sprint, dist) {
    const flee = dist < (r.fleeing ? CALM_R : sprint ? FLEE_R_SPRINT : FLEE_R);
    if (flee) {
      r.fleeing = true; r.hopsLeft = 0;
      const away = Math.atan2(r.x - px, r.z - pz);
      for (const off of [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6]) {       // try straight away first, then sidestep
        if (startHop(r, away + off + (Math.random() - 0.5) * 0.3, 3.2, 0.26, 0.6)) return;
      }
      r.idleT = 0.3;                                                    // cornered: freeze for a moment
      return;
    }
    r.fleeing = false;
    if (r.hopsLeft > 0) {                                               // continue a wander
      r.hopsLeft--;
      if (!startHop(r, r.ang + (Math.random() - 0.5) * 0.5, 1.1, 0.34, 0.28)) r.hopsLeft = 0;
      if (r.hopsLeft === 0 && !r.hop) r.idleT = 1 + Math.random() * 2;
      return;
    }
    if (r.idleT > 0) return;
    // new wander: drift back towards the warren when too far from it
    const far = Math.hypot(r.x - r.hx, r.z - r.hz) > HOME_R;
    const base = far ? Math.atan2(r.hx - r.x, r.hz - r.z) : Math.random() * 6.283;
    r.hopsLeft = Math.floor(Math.random() * 3);
    if (!startHop(r, base, 1.1, 0.34, 0.28)) { r.hopsLeft = 0; r.idleT = 0.8; return; }
    r.graze = Math.random() < 0.5;
  }

  function update(dt, player, sprint = false) {
    for (const r of rabbits) {
      const dist = Math.hypot(r.x - player.x, r.z - player.z);
      r.g.visible = dist < SHOW_R;
      if (dist > ACTIVE_R) continue;
      r.t += dt;

      if (r.hop) {
        const h = r.hop;
        h.t += dt;
        const u = Math.min(1, h.t / h.dur);
        r.x = h.sx + (h.tx - h.sx) * u;
        r.z = h.sz + (h.tz - h.sz) * u;
        r.y = h.sy + (h.ty - h.sy) * u + Math.sin(Math.PI * u) * h.h;
        r.body.rotation.x = -Math.cos(Math.PI * u) * 0.45;              // nose up on take-off, down on landing
        r.body.scale.set(1, 1 + Math.sin(Math.PI * u) * 0.08, 1);
        if (u >= 1) { r.hop = null; r.land = 0.14; r.y = h.ty; if (r.hopsLeft === 0 && !r.fleeing) r.idleT = 1.5 + Math.random() * 4; }
      } else {
        r.y = groundAt(r.x, r.z);
        r.idleT -= dt;
        think(r, player.x, player.z, sprint, dist);
        if (r.land > 0) {                                                // landing squash
          r.land -= dt;
          const k = Math.max(0, r.land / 0.14);
          r.body.scale.set(1 + 0.12 * k, 1 - 0.2 * k, 1 + 0.12 * k);
          r.body.rotation.x *= 0.7;
        } else if (!r.hop) {                                             // sitting: breathe, or graze with the head down
          const breathe = 1 + Math.sin(r.t * 3.2) * 0.015;
          r.body.scale.set(1, breathe, 1);
          const target = r.fleeing ? -0.15 : r.graze ? 0.12 + Math.max(0, Math.sin(r.t * 1.3)) * 0.25 : -0.08;
          r.body.rotation.x += (target - r.body.rotation.x) * Math.min(1, dt * 6);
        }
      }

      if (r.ang !== undefined) r.yaw = angleLerp(r.yaw, r.ang, Math.min(1, dt * (r.fleeing ? 18 : 10)));
      r.g.position.set(r.x, r.y, r.z);
      r.g.rotation.y = r.yaw;
    }
  }

  return { update, rabbits };
}

export async function addRabbits(scene, env) {
  return spawnRabbits(scene, await loadRabbitTemplate(), env);
}
