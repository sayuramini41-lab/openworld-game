// Sky Island: where it floats and where you can stand on it. Pure JS (no three.js) so it can be tested in node.
// It is only reachable by flying there in eagle form. Heights come from skyGrid.js (baked from the model).
import G from './skyGrid.js';

export const SKY_ISLE = { name: 'Sky Island', x: 70, z: 50, y: 120, scale: 0.6 };
const THICK = 34;   // how far the rock reaches below the ground (metres)

// ground height of the island at (x, z), or null when (x, z) is not over it
export function skyHeight(x, z) {
  const i = (x - SKY_ISLE.x) / SKY_ISLE.scale, j = (z - SKY_ISLE.z) / SKY_ISLE.scale;
  const fx = (i - G.X0) / G.STEP, fz = (j - G.Z0) / G.STEP, ix = Math.round(fx), iz = Math.round(fz);
  if (ix < 0 || iz < 0 || ix >= G.NX || iz >= G.NZ) return null;
  const h = G.h[iz * G.NX + ix];
  return h === null ? null : SKY_ISLE.y + h * SKY_ISLE.scale;
}
// floor under someone at height y: only counts when he is already above the island (so it never lifts anyone from below)
export function skyFloorAt(x, z, y) {
  const h = skyHeight(x, z);
  return h !== null && y >= h - 1.6 ? h : null;
}
// inside the rock under the island? (a flying eagle must go round and over it, not through it)
export function inSkyRock(x, z, y) {
  const h = skyHeight(x, z);
  return h !== null && y < h - 1.6 && y > h - THICK;
}
// can someone on foot at height y step from here towards (x, z)? Not off the edge, and not up a wall higher than
// skyFloorAt() still counts as "above" (otherwise he would slip inside the rock and fall)
export function skyCanStep(x, z, y) {
  const h = skyHeight(x, z);
  return h !== null && h - y < 1.4;
}
