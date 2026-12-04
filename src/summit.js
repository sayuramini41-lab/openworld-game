// The Monkey Temple on the highest peak (Frostpeak summit). Pure JS (no three.js).
// The walk grid in public/models/monkey_walk.bin is baked from monkey_temple.glb (see scripts/monkey-walk/):
// one byte per 1-model-unit cell over +-66 units: 0 = no temple here (use terrain), 255 = solid (wall, statue,
// pillar), else the reachable floor height = (code - 1) * 0.55 - 46.5 (model units).
export const SUMMIT = { id: 'summit', name: 'Monkey Temple', x: -240, z: -181.5, h: 60, yaw: 0.99, scale: 0.3 };
export const SUMMIT_FLAT_R = 20, SUMMIT_BLEND_R = 36;   // flat pad on the peak, then blend into the mountain
export const SUMMIT_PLATEAU = -6;                       // model height that sits on the pad height (the dome top)

const USE = 66, M = 2 * USE, Y0 = -46.5, QS = 0.55;
const COS = Math.cos(SUMMIT.yaw), SIN = Math.sin(SUMMIT.yaw);
const REACH = USE * SUMMIT.scale * 1.5;
let GRID = null;

export function setSummitWalk(bytes) { GRID = bytes; }

// null = not on the temple, Infinity = solid, else the floor height in world units
export function summitSurface(x, z) {
  if (!GRID) return null;
  const dx = x - SUMMIT.x, dz = z - SUMMIT.z;
  if (Math.abs(dx) > REACH || Math.abs(dz) > REACH) return null;
  const mx = (dx * COS - dz * SIN) / SUMMIT.scale, mz = (dx * SIN + dz * COS) / SUMMIT.scale;   // world -> model
  const i = Math.floor(mx + USE), j = Math.floor(mz + USE);
  if (i < 0 || j < 0 || i >= M || j >= M) return null;
  const c = GRID[j * M + i];
  if (c === 0) return null;
  if (c === 255) return Infinity;
  return SUMMIT.h + ((c - 1) * QS + Y0 - SUMMIT_PLATEAU) * SUMMIT.scale;
}
