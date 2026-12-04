// Shrinks the zombie GLB (13 MB -> ~2 MB) without changing how it looks or how big it is in the game.
//   cd /tmp && npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//   node optimize.mjs <original zombie.glb> <output zombie.glb>
// - the game only uses the base-colour texture, so tangents, 4 spare UV sets and the normal / metal-rough / emissive
//   textures are dropped; the base colour stays 1024x1024 (webp)
// - same mesh, same rig, same animation (keyframes only resampled); positions quantised, meshopt-compressed
//   (the game loads it with MeshoptDecoder, see src/zombies.js)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, resample, quantize, meshopt, reorder, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const [src, dst] = process.argv.slice(2);
await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const root = doc.getRoot();
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
  for (const sem of p.listSemantics()) if (sem === 'TANGENT' || (sem.startsWith('TEXCOORD_') && sem !== 'TEXCOORD_0')) p.setAttribute(sem, null);
}
for (const mat of root.listMaterials()) {
  mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null).setOcclusionTexture(null).setEmissiveFactor([0, 0, 0]);
  for (const ext of mat.listExtensions()) ext.dispose();
}
await doc.transform(
  prune(),
  resample(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
  reorder({ encoder: MeshoptEncoder }),
  quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12, quantizeWeight: 8 }),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' })
);
await io.write(dst, doc);
