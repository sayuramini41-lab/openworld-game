// The floating island itself. Model: "Fantasy Island" by xCosmic_Void (Sketchfab, CC BY 4.0), see scripts/sky-island.mjs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { SKY_ISLE, SKY_TEMPLE } from './skyFloor.js';

// Temple: "Japanese Temple" by Jainesh Pathak (Sketchfab, CC BY 4.0), see scripts/sky-temple.mjs.
async function load(url) {
  const model = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url)).scene;
  model.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, emissive: m.emissive, emissiveMap: m.emissiveMap,
      transparent: m.transparent, opacity: m.opacity, depthWrite: !m.transparent, side: THREE.DoubleSide });
  });
  return model;
}

export async function addSkyIsland(scene) {
  const island = await load('./models/sky_island.glb');
  island.scale.setScalar(SKY_ISLE.scale);
  island.position.set(SKY_ISLE.x, SKY_ISLE.y, SKY_ISLE.z);
  scene.add(island);

  const temple = await load('./models/sky_temple.glb');
  const box = new THREE.Box3().setFromObject(temple);
  temple.position.set(0, -box.min.y, 0);               // base on the ground, centred on its square base (the stairs stick out in +z)
  temple.traverse(o => { if (o.isMesh) { o.material.emissive.set(0x666666); o.material.emissiveMap = o.material.map; } });   // its textures are very dark
  const holder = new THREE.Group();
  holder.add(temple);
  holder.scale.setScalar(SKY_TEMPLE.half / box.max.x);  // box.max.x = half width of the base in model units
  holder.rotation.y = -Math.PI / 2;                     // stairs face the middle of the island
  holder.position.set(SKY_TEMPLE.x, SKY_TEMPLE.y, SKY_TEMPLE.z);
  scene.add(holder);
}
