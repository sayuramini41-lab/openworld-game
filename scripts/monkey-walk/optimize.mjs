import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { flatten, join, weld, simplify, textureCompress, prune, dedup, getBounds, resample } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(process.argv[3] || 'monkey_temple.glb');
const root = doc.getRoot();
// drop the inverted-hull "Outline" and pure black helper meshes
const drop = new Set(['Outline']);
for (const mesh of root.listMeshes()) {
  for (const p of mesh.listPrimitives()) if (drop.has(p.getMaterial()?.getName())) p.dispose();
  if (!mesh.listPrimitives().length) mesh.dispose();
}
const ratio = +process.argv[2] || 0.12;
await doc.transform(
  prune(), flatten(), join(), weld(),
  simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: false }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 80 }),
  prune()
);
for (const t of root.listTextures()) t.setURI(''); 
await io.write('monkey_temple_opt.glb', doc);
let v=0,tr=0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()){v+=p.getAttribute('POSITION').getCount(); tr+=(p.getIndices()?.getCount()||0)/3;}
const b = getBounds(doc.getRoot().listScenes()[0]);
console.log('meshes',root.listMeshes().length,'verts',v,'tris',tr|0,'bounds',b.min.map(x=>+x.toFixed(1)),b.max.map(x=>+x.toFixed(1)));
