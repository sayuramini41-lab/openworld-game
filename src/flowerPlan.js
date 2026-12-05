// Pure JS (no three.js, testable in node): where the flowers and magnolia trees grow, all over the land.
import { HALF, REGIONS, sample, isDark } from './world.js';

// per region: chance of a flower patch in a cell, chance of a magnolia in a (bigger) cell, flower kinds (0 = garden flower, 1-3 = bell flowers)
const GROW = {
  plains:  { flower: 0.55, tree: 0.32, kinds: [0, 0, 1, 2, 3] },
  forest:  { flower: 0.45, tree: 0.18, kinds: [0, 1, 2, 3] },
  jungle:  { flower: 0.45, tree: 0.16, kinds: [0, 0, 3] },
  swamp:   { flower: 0.25, tree: 0.03, kinds: [1, 2] },
  isle:    { flower: 0.35, tree: 0.06, kinds: [0, 3] },
  snow:    { flower: 0.20, tree: 0.04, kinds: [1, 2] },
  desert:  { flower: 0.08, tree: 0.01, kinds: [0, 3] },
  volcano: { flower: 0.07, tree: 0.00, kinds: [0] }
};

// groundAt: terrain height. clear(x, z, r): false where nothing may grow (temples, water features).
export function planFlora(groundAt, clear = () => true) {
  let seed = 9001;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const o = { h: 0, biome: 0 };
  const spot = (x, z, r, maxStep) => {
    if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4 || isDark(x, z) || !clear(x, z, r)) return null;
    const y = groundAt(x, z);
    if (y < 1.7 || y > 30) return null;                     // not in water, not on the high peaks
    for (const [dx, dz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (Math.abs(groundAt(x + dx, z + dz) - y) > maxStep) return null;
    return y;
  };
  const cells = (size, fn) => {
    for (let gz = -HALF; gz < HALF; gz += size) for (let gx = -HALF; gx < HALF; gx += size) {
      const x = gx + rnd() * size, z = gz + rnd() * size;
      sample(x, z, o, false);
      fn(x, z, GROW[REGIONS[o.biome].id]);
    }
  };
  const flowers = [], trees = [];
  cells(9, (x, z, g) => {
    if (rnd() > g.flower) return;
    const kind = g.kinds[Math.floor(rnd() * g.kinds.length)];
    for (let i = 0, n = 2 + Math.floor(rnd() * 5); i < n; i++) {
      const px = x + (rnd() - 0.5) * 5, pz = z + (rnd() - 0.5) * 5, y = spot(px, pz, 1, 1.1);
      if (y !== null) flowers.push({ x: px, y, z: pz, kind, s: 0.75 + rnd() * 0.5, rot: rnd() * 6.283 });
    }
  });
  cells(17, (x, z, g) => {
    if (rnd() > g.tree || Math.hypot(x, z + 20) < 14) return;
    const y = spot(x, z, 4, 1.2);
    if (y !== null) trees.push({ x, y, z, s: 0.8 + rnd() * 0.45, rot: rnd() * 6.283 });
  });
  return { flowers, trees };
}
