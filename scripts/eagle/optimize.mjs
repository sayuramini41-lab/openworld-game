import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { metalRough, flatten, join, weld, simplify, textureCompress, prune, dedup, getBounds, resample } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const stat = (doc, tag) => {
  const root = doc.getRoot(); let v = 0, tr = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { v += p.getAttribute('POSITION').getCount(); tr += (p.getIndices()?.getCount() || 0) / 3; }
  const b = getBounds(root.listScenes()[0]);
  console.log(tag, 'verts', v, 'tris', tr | 0, 'min', b.min.map(x => +x.toFixed(2)), 'max', b.max.map(x => +x.toFixed(2)));
};
// 1) sculpture: 200k tris -> ~7k, 512px webp texture
{
  const doc = await io.read('/mnt/user-data/uploads/eagle_sculpture.glb');
  await doc.transform(metalRough(), prune(), flatten(), join(), weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.035, error: 0.01, lockBorder: false }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 78 }), prune());
  stat(doc, 'sculpture');
  await io.write('eagle_statue.glb', doc);
}
// 2) animated eagle (skinned): keep rig, shrink texture, resample keyframes
{
  const doc = await io.read('/mnt/user-data/uploads/animated_eagle.glb');
  for (const t of doc.getRoot().listTextures()) { const s = await sharp(Buffer.from(t.getImage())).metadata(); console.log('anim tex', s.width, s.height, s.format); }
  await doc.transform(resample(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 80 }), prune());
  stat(doc, 'animated');
  const root = doc.getRoot();
  console.log('anims', root.listAnimations().map(a => a.getName() + ':' + a.listChannels().length));
  await io.write('eagle_fly.glb', doc);
}
