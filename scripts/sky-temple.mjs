// Shrinks the Sky Island temple: node sky-temple.mjs sky_temple.glb   (input: japanese_temple.glb renamed to jt.glb)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { metalRough, dedup, flatten, join, weld, prune, meshopt, textureCompress, simplify, getBounds } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read('jt.glb');
const tri = () => doc.getRoot().listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((s, p) => s + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0), 0);
await doc.transform(metalRough(), dedup(), flatten(), join(), weld(), prune());
if (tri() > 30000) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: 30000 / tri(), error: 0.01 }));
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512] }), meshopt({ encoder: MeshoptEncoder }));
await io.write(process.argv[2], doc);
console.log('tris', tri(), getBounds(doc.getRoot().listScenes()[0]));
