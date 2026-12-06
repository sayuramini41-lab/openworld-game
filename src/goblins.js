// Goblins: the warband of Emberpeak (public/models/goblin.glb, 8k triangles, with Idle / Walk / Run clips).
// They are zombies.js creatures with their own numbers: small, quick and fierce, they hunt in packs around the Sith Temple,
// run at the player when they see him, and each dead goblin drops a coin. The model faces +Z; the GLB is ~150 units tall,
// so it is scaled to GOBLIN_HEIGHT metres when it loads.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createZombies, measureFootY } from './zombies.js';

export const GOBLIN_HEIGHT = 1.55;   // metres

export const GOBLIN = {
  hp: 70, dmg: 9,
  reach: 2.0, windup: 0.4, atkCd: 0.9,
  sight: 38, lose: 75, wander: 1.5, chase: 7.4,   // the hero walks 8 and sprints 14
  sep: 1.2,
  packs: 5, packMin: 4, packMax: 6, packSep: 16,
  maxShown: 22, respawn: 90, respawnFar: 40,
  showR: 130, aiR: 150, animR: 70, barW: 1.3
};

export async function loadGoblinTemplate() {
  const gltf = await new GLTFLoader().loadAsync('./models/goblin.glb');
  const tpl = gltf.scene;
  tpl.traverse(o => {
    if (!o.isMesh && !o.isSkinnedMesh) return;
    o.frustumCulled = false;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x14100a, side: THREE.DoubleSide, alphaTest: m.transparent ? 0.4 : 0 });
  });
  const find = re => gltf.animations.find(a => re.test(a.name)) || null;
  const clips = { idle: find(/idle/i), walk: find(/walk/i), run: find(/run/i) };
  for (const k in clips) if (!clips[k]) delete clips[k];
  const first = gltf.animations[0] || null;
  tpl.updateMatrixWorld(true);
  const h = new THREE.Box3().setFromObject(tpl).getSize(new THREE.Vector3()).y;
  const scale = h > 0 && isFinite(h) ? GOBLIN_HEIGHT / h : 0.01;
  return { tpl, clips: Object.keys(clips).length ? clips : null, clip: first, footY: measureFootY(tpl, clips.idle || first), scale };
}

// env: the same as for zombies (groundAt, half, avoid, inside, cx, cz, radius, blocked, walk)
export function createGoblins(scene, template, env, onKill) {
  const S = template.scale;
  // zombies.js counts radius / body height in template units (they are multiplied by the scale), so convert from metres
  const cfg = { ...GOBLIN, scale: S, radius: 0.55 / S, bodyH: GOBLIN_HEIGHT / S, headY: GOBLIN_HEIGHT * 0.78 / S };
  return createZombies(scene, template, env, onKill, cfg);
}
