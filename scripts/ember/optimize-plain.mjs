import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { simplify, weld, textureCompress, dedup, prune, flatten, resample } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [,, inp, out, ratio, tex] = process.argv;
const doc = await io.read(inp);
await doc.transform(
  weld(),
  ratio < 1 ? simplify({ simplifier: MeshoptSimplifier, ratio: +ratio, error: 0.02 }) : (d)=>d,
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+tex, +tex], quality: 80 }),
  dedup(), prune()
);
await io.write(out, doc);
