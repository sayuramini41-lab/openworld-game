// Shrinks the outfit models for mobile:  node scripts/clothes/optimize.mjs <in.glb> <out.glb> [texSize]
// Needs (not saved in package.json): npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// Keeps the mesh (names, materials) as-is, drops tangents, resizes textures to webp and compresses with meshopt.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, meshopt, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready;
const [inp, out, size = '512'] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(inp);
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  p.getAttribute('TANGENT') && p.setAttribute('TANGENT', null);
}
for (const mat of doc.getRoot().listMaterials()) {            // flat shading looks fine, normal/ORM maps only cost memory
  mat.setNormalTexture(null); mat.setOcclusionTexture(null); mat.setMetallicRoughnessTexture(null); mat.setEmissiveTexture(null);
}
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+size, +size] }), meshopt({ encoder: MeshoptEncoder }));
await io.write(out, doc);
console.log(out);
