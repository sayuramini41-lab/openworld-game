// Pure JS (no three.js): temple locations, ground flattening and the walking rule.
import { WORLD, HALF, REGIONS, sample, findSpawn } from './world.js';
import { templeSurface, BLOCKED } from './templeWalk.js';
import { SUMMIT, SUMMIT_FLAT_R, SUMMIT_BLEND_R } from './summit.js';

export const FLAT_R = 17, BLEND_R = 28;   // flat pad under a temple, then blend into the terrain
export const TEMPLE_BLOCK_R = 6.2;        // the temple itself is solid
export const MAX_SLOPE = 1.2;             // about 50 degrees: steep volcano / mountain sides can be climbed, cliffs cannot
export const MAX_ALT = Infinity;          // no height limit: every summit can be reached
export const MAX_DOWN = 2.6;               // steepest slope the player may walk down (about 69 degrees)
export const STEP_UP = 0.55;

// ---------- Emberpeak boss arena: the Sith Temple (public/models/sith_temple.glb) ----------
// A second temple on the volcano island, on its own flat pad away from the normal temple. The boss (Thor, thor.js) and a
// goblin warband (goblins.js) live around it. The temple is a solid stepped pyramid: nobody walks through it.
export const EMBER_SCALE = 13;          // the model is +-1 wide; scaled it is 26 m across and ~24 m tall
export const EMBER_FLAT_R = 26, EMBER_BLEND_R = 42;
export const EMBER_BLOCK_R = 11.5;      // walking / shooting stops inside this radius
let EMBER = null;
export function emberSite() {
  if (EMBER) return EMBER;
  const o = { h: 0, biome: 0 };
  const h = (x, z) => sample(x, z, o, false).h;
  const r = REGIONS.findIndex(q => q.id === 'volcano'), R = REGIONS[r];
  const temple = templeSites().find(t => t.id === 'volcano');
  let best = null;
  for (let dz = -R.R; dz <= R.R; dz += 6) {
    for (let dx = -R.R; dx <= R.R; dx += 6) {
      const x = R.cx + dx, z = R.cz + dz;
      if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 70) continue;
      if (temple && Math.hypot(x - temple.x, z - temple.z) < 80) continue;
      const centre = h(x, z);
      if (o.biome !== r || centre < 3 || centre > 22) continue;
      let lo = centre, hi = centre;
      for (const d of [12, 24, 36, 46]) for (let a = 0; a < 6.28; a += 0.45) {
        const v = h(x + Math.cos(a) * d, z + Math.sin(a) * d);
        lo = Math.min(lo, v); hi = Math.max(hi, v);
      }
      const score = (hi - lo) + centre * 0.3 + Math.hypot(dx, dz) * 0.03 + (lo < 0.8 ? 25 : 0);
      if (!best || score < best.score) best = { x, z, h: centre, score };
    }
  }
  best ||= { x: R.cx, z: R.cz, h: Math.max(3, h(R.cx, R.cz)), score: 0 };
  EMBER = { id: 'ember', name: 'Sith Temple', x: best.x, z: best.z, h: Math.max(2.5, best.h) };
  return EMBER;
}              // highest step the player can walk up (temple stairs are ~0.3)

// Walkable path to the island temple, which the sea cuts off.
export const PATHS = [
  { x1: 288, z1: 229, x2: 308, z2: 332 }            // sandbar to Palm Isle
];
const PATH_FLAT = 6, PATH_BLEND = 14;
let pathH = null;
function pathEnds() {
  const o = { h: 0, biome: 0 };
  const h = (x, z) => Math.max(0.7, sample(x, z, o, false).h);
  return PATHS.map(p => ({ ...p, h1: h(p.x1, p.z1), h2: h(p.x2, p.z2) }));
}

export function templeSites() {
  const o = { h: 0, biome: 0 };
  const h = (x, z) => sample(x, z, o, false).h;
  const spawn = findSpawn();
  return REGIONS.map((r, biome) => {
    if (r.id === 'plains') {              // the first temple is right in front of the spawn point
      const x = spawn.x, z = spawn.z - 38;
      return { id: r.id, name: r.name, x, z, h: h(x, z) };
    }
    if (r.id === 'snow') {                // low valley at the foot of Frostpeak, walkable from spawn
      return { id: r.id, name: r.name, x: -48, z: -214, h: h(-48, -214) };
    }
    let best = null;
    for (let dz = -r.R; dz <= r.R; dz += 8) {
      for (let dx = -r.R; dx <= r.R; dx += 8) {
        const x = r.cx + dx, z = r.cz + dz;
        if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 40) continue;
        const centre = h(x, z);
        if (o.biome !== biome || centre < 1 || centre > 22) continue;
        let lo = centre, hi = centre;
        for (const d of [9, 18, 26]) for (let a = 0; a < 6.28; a += 0.52) {
          const v = h(x + Math.cos(a) * d, z + Math.sin(a) * d);
          lo = Math.min(lo, v); hi = Math.max(hi, v);
        }
        // prefer level, low, dry ground near the middle of the region
        const score = (hi - lo) + centre * 0.4 + Math.hypot(dx, dz) * 0.02 + (lo < 0.5 ? 12 : 0);
        if (!best || score < best.score) best = { id: r.id, name: r.name, x, z, h: Math.max(1.6, centre), score };
      }
    }
    return best;
  }).filter(Boolean);
}

// height of the terrain vertex at (x, z) once temple pads are flattened
export function flatten(sites, x, z, y) {
  pathH ||= pathEnds();
  for (const p of pathH) {
    const dx = p.x2 - p.x1, dz = p.z2 - p.z1;
    const u = Math.max(0, Math.min(1, ((x - p.x1) * dx + (z - p.z1) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - p.x1 - dx * u, z - p.z1 - dz * u);
    if (d >= PATH_BLEND) continue;
    let t = Math.min(1, (PATH_BLEND - d) / (PATH_BLEND - PATH_FLAT));
    t = t * t * (3 - 2 * t);
    y += (p.h1 + (p.h2 - p.h1) * u - y) * t;
  }
  for (const s of sites) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d >= BLEND_R) continue;
    let t = Math.min(1, (BLEND_R - d) / (BLEND_R - FLAT_R));
    t = t * t * (3 - 2 * t);
    y += (s.h - y) * t;
  }
  {   // the Sith Temple on Emberpeak
    const e = emberSite(), d = Math.hypot(x - e.x, z - e.z);
    if (d < EMBER_BLEND_R) {
      let t = Math.min(1, (EMBER_BLEND_R - d) / (EMBER_BLEND_R - EMBER_FLAT_R));
      t = t * t * (3 - 2 * t);
      y += (e.h - y) * t;
    }
  }
  {   // the Monkey Temple on the highest peak: a big flat pad on the summit
    const d = Math.hypot(x - SUMMIT.x, z - SUMMIT.z);
    if (d < SUMMIT_BLEND_R) {
      let t = Math.min(1, (SUMMIT_BLEND_R - d) / (SUMMIT_BLEND_R - SUMMIT_FLAT_R));
      t = t * t * (3 - 2 * t);
      y += (SUMMIT.h - y) * t;
    }
  }
  return y;
}

// may the player walk from (x, z) one step towards the unit direction (dx, dz)?  py = player height
export function canWalk(groundAt, sites, x, z, dx, dz, py = -Infinity) {
  {   // the Sith Temple is solid: you may walk out of it, never into it
    const e = emberSite(), dn = Math.hypot(x + dx * 0.6 - e.x, z + dz * 0.6 - e.z);
    if (dn < EMBER_BLOCK_R && dn < Math.hypot(x - e.x, z - e.z)) return false;
  }
  // on a temple (stairs, courtyard, railing, tower): the baked walk grid decides, not the terrain slope
  const there = templeSurface(sites, x + dx * 0.6, z + dz * 0.6), here = templeSurface(sites, x, z);
  if (there !== null || here !== null) {
    if (there === BLOCKED) return false;
    if (there !== null) return there - py <= STEP_UP;
    return groundAt(x + dx * 0.6, z + dz * 0.6) - py <= STEP_UP;   // stepping off the temple
  }
  const PROBE = 1.5;
  const h0 = groundAt(x, z), h1 = groundAt(x + dx * PROBE, z + dz * PROBE);
  const slope = (h1 - h0) / PROBE;
  if (h1 < -1.0 && slope <= 0) return false;                 // deep water
  if (slope > MAX_SLOPE) return false;                       // cliffs going up
  if (slope < -MAX_DOWN) return false;                       // sheer drops (a steep slope DOWN is allowed, so the player can never be trapped on a mountain side)
  if (h1 > MAX_ALT && slope > 0) return false;               // high mountains
  return true;
}
