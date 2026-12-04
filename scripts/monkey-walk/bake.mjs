// Bakes the walkable surface of monkey_temple.glb from vertical ray columns (see ray.py).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
import { steepSamples } from './tris.mjs';
const d = JSON.parse(fs.readFileSync(path.join(HERE, 'cols.json')));
const { N, R: RR, CELL: C0, cols } = d;           // source columns: 1 model unit per cell, +-100
const USE = 66;                                    // grid half extent in model units (world ~ 20 m)
const HEAD = 5.6;                                  // head clearance (model units, = 1.7 m at scale 0.3)
const STEP_UP = 1.65;                              // max step up per cell (0.5 m)
const MAX_DROP = 12;                               // max drop per cell
const PLATEAU = -6;
const M = 2 * USE;
const OFF = RR - USE;                              // index offset into the source grid
const wall = await steepSamples(path.join(HERE, 'monkey_temple_opt.glb'), USE);
const cand = new Array(M * M), anyHit = new Uint8Array(M * M);
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
  const hits = cols[(j + OFF) * N + (i + OFF)].filter(h => !h[2]);    // sorted top -> bottom, roots ignored
  const c = [];
  hits.forEach(([y, up], k) => {
    if (!up) return;
    const gap = k === 0 ? Infinity : hits[k - 1][0] - y;
    if (gap >= HEAD) c.push(y);
  });
  cand[j * M + i] = c; anyHit[j * M + i] = hits.length ? 1 : 0;
}
// BFS over (cell, candidate)
const seen = cand.map(c => new Uint8Array(c.length));
const q = [];
for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
  const x = i - USE + .5, z = j - USE + .5;
  if (Math.hypot(x, z) < 30 || z < 10) continue;
  cand[j * M + i].forEach((y, k) => { if (y > PLATEAU - 1.5 && y < PLATEAU + 1.5) { seen[j * M + i][k] = 1; q.push([i, j, k]); } });
}
console.log('seeds', q.length);
const NB = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
for (let h = 0; h < q.length; h++) {
  const [i, j, k] = q[h]; const y = cand[j * M + i][k];
  for (const [dx, dz] of NB) {
    const ni = i + dx, nj = j + dz; if (ni < 0 || nj < 0 || ni >= M || nj >= M) continue;
    const c = cand[nj * M + ni];
    for (let kk = 0; kk < c.length; kk++) {
      if (seen[nj * M + ni][kk]) continue;
      const dy = c[kk] - y;
      if (dy > STEP_UP || dy < -MAX_DROP) continue;
      const w = wall[nj * M + ni];                       // a wall face crossing the body band blocks the cell
      if (w && w.some(wy => wy > c[kk] + 2 && wy < c[kk] + 5.4)) continue;
      seen[nj * M + ni][kk] = 1; q.push([ni, nj, kk]);
    }
  }
}
const OUT = new Uint8Array(M * M);
let free = 0, blocked = 0, floors = 0, maxY = -99;
const Y0 = -46.5, QS = 0.55;
for (let n = 0; n < M * M; n++) {
  let best = null;
  cand[n].forEach((y, k) => { if (seen[n][k] && (best === null || y > best)) best = y; });
  if (best !== null) { OUT[n] = Math.max(1, Math.min(254, 1 + Math.round((best - Y0) / QS))); floors++; maxY = Math.max(maxY, best); }
  else if (anyHit[n] || wall[n]) { OUT[n] = 255; blocked++; }
  else { OUT[n] = 0; free++; }
}
console.log({ cells: M * M, floors, blocked, free, maxReachableY: maxY, reachedStates: q.length });
fs.writeFileSync(path.join(HERE, '../../public/models/monkey_walk.bin'), OUT);
// ascii preview: every 3rd cell; '#' blocked, '.' none, digit = floor rel to plateau (m*10/3 -> char)
let s = '';
for (let j = 0; j < M; j += 3) { for (let i = 0; i < M; i += 2) { const v = OUT[j * M + i]; s += v === 255 ? '#' : v === 0 ? '.' : String.fromCharCode(48 + Math.min(40, Math.max(0, Math.round(((v - 1) * QS + Y0 - PLATEAU) * 0.3 / 0.3 + 8)))); } s += '\n'; }
console.log(s);
