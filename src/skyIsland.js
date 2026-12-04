// The floating island itself. Model: "Fantasy Island" by xCosmic_Void (Sketchfab, CC BY 4.0), see scripts/sky-island.mjs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { SKY_ISLE } from './skyFloor.js';

export async function addSkyIsland(scene) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('./models/sky_island.glb');
  const model = gltf.scene;
  model.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, emissive: m.emissive, emissiveMap: m.emissiveMap,
      transparent: m.transparent, opacity: m.opacity, depthWrite: !m.transparent, side: THREE.DoubleSide });
  });
  model.scale.setScalar(SKY_ISLE.scale);
  model.position.set(SKY_ISLE.x, SKY_ISLE.y, SKY_ISLE.z);
  scene.add(model);
  return model;
}
