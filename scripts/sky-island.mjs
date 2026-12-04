// Bakes public/models/sky_island.glb and src/skyGrid.js (needs @gltf-transform/{core,extensions,functions}, meshoptimizer, sharp):
//   node sky-island.mjs fantasy_island.glb sky_island.glb skyGrid.js
import { writeFileSync } from 'node:fs';
// (three r160 cannot read KHR_materials_pbrSpecularGlossiness, so the material is converted to metal-rough)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { metalRough, dedup, flatten, join, weld, prune, meshopt, textureCompress, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
const [src, dst, gridOut] = process.argv.slice(2);
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
// walkable height grid (model units), baked from the ground meshes only - not the dragon, trees or clouds
const STEP = 2, X0 = -60, Z0 = -66, NX = 66, NZ = 60;
const grid = new Array(NX * NZ).fill(null);
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh || !/^(Base|Hill|Stairs|Stones_tempel|Plate)/.test(node.getParentNode()?.getName() || '')) continue;
  const M = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
    const v = k => { const p = pos.getElement(idx.getScalar(k), []); return [0, 1, 2].map(r => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]); };
    for (let t = 0; t < idx.getCount(); t += 3) {
      const [a, b, c] = [v(t), v(t + 1), v(t + 2)];
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-6) continue;
      for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
        const x = X0 + i * STEP, z = Z0 + j * STEP;
        const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
        if (u < -1e-4 || w < -1e-4 || u + w > 1.0001) continue;
        const y = u * a[1] + w * b[1] + (1 - u - w) * c[1];
        if (grid[j * NX + i] === null || y > grid[j * NX + i]) grid[j * NX + i] = Math.round(y * 10) / 10;
      }
    }
  }
}
writeFileSync(gridOut, `// baked by scripts/sky-island.mjs - do not edit\nexport default ${JSON.stringify({ STEP, X0, Z0, NX, NZ, h: grid })};\n`);
for (let j = 0; j < NZ; j += 2) console.log(grid.slice(j * NX, (j + 1) * NX).map(h => h === null ? '.' : h < -8 ? '-' : String.fromCharCode(97 + Math.min(25, Math.max(0, Math.floor((h + 8) / 2))))).join(''));

// the model's own temple is left out: the game puts the Japanese temple there instead (src/skyIsland.js)
for (const node of doc.getRoot().listNodes()) if (/^(Tempel_|Windows_Plane|Door_Temple|Zaun_)/.test(node.getParentNode()?.getName() || '')) node.setMesh(null);

await doc.transform(metalRough(), dedup(), flatten(), join(), weld(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp' }), meshopt({ encoder: MeshoptEncoder }));
await io.write(dst, doc);
console.log(getBounds(doc.getRoot().listScenes()[0]), doc.getRoot().listMeshes().length);
