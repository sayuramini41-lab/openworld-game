// A temple in each of the 8 regions, each holding one weapon in front of its stairs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPONS, makeWeapon } from './weapons.js';
import { SUMMIT, SUMMIT_PLATEAU, setSummitWalk } from './summit.js';

const SCALE = 0.7;
const COURT_Y = -0.8, CX = 0.2, CZ = 0.4; // courtyard height and tower centre inside the model
const PEDESTAL_DIST = 9, PICK_R = 2.2, DRAW_DIST = 330, SUMMIT_DRAW_DIST = 480;

export function addTemples(scene, sites) {
  const temples = [];
  const pickups = [];
  for (const [id, w] of Object.entries(WEAPONS)) {
    const s = sites.find(t => t.id === w.temple);
    if (!s) continue;
    const g = new THREE.Group();
    g.position.set(s.x, s.h, s.z + PEDESTAL_DIST);
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 0.7, 8), new THREE.MeshLambertMaterial({ color: 0x8d8478 }));
    stand.position.y = 0.35;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.05, 6, 24), new THREE.MeshBasicMaterial({ color: 0xffd84a }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.75;
    const weapon = makeWeapon(id);
    weapon.position.y = 1.35;
    weapon.scale.setScalar(1.25);
    g.add(stand, ring, weapon);
    scene.add(g);
    pickups.push({ id, x: s.x, z: s.z + PEDESTAL_DIST, y: s.h, weapon, ring, taken: false });
  }

  new GLTFLoader().loadAsync('./models/pagoda.glb').then(gltf => {
    const model = gltf.scene;
    model.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.computeVertexNormals();
      o.material = new THREE.MeshLambertMaterial({ map: o.material.map, side: THREE.DoubleSide, emissive: 0x333333, emissiveMap: o.material.map });
    });
    for (const s of sites) {
      const holder = new THREE.Group();
      const m = model.clone(); // geometry and textures are shared between all 8
      m.scale.setScalar(SCALE);
      m.position.set(-CX * SCALE, -COURT_Y * SCALE + 0.03, -CZ * SCALE);
      holder.add(m);
      holder.position.set(s.x, s.h, s.z);
      scene.add(holder);
      temples.push(holder);
    }
  }).catch(e => console.warn('temple model failed', e));

  // the Monkey Temple on the highest peak (the model is 40k triangles, so it is only drawn when near)
  let summit = null;
  fetch('./models/monkey_walk.bin').then(r => r.arrayBuffer()).then(b => setSummitWalk(new Uint8Array(b)))
    .catch(e => console.warn('monkey temple walk grid failed', e));
  new GLTFLoader().loadAsync('./models/monkey_temple.glb').then(gltf => {
    const model = gltf.scene;
    model.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material;
      o.material = new THREE.MeshLambertMaterial({ map: m.map, color: m.color, side: THREE.DoubleSide, emissive: 0x333333, emissiveMap: m.map });
    });
    summit = new THREE.Group();
    summit.add(model);
    summit.scale.setScalar(SUMMIT.scale);
    summit.rotation.y = SUMMIT.yaw;
    summit.position.set(SUMMIT.x, SUMMIT.h - SUMMIT_PLATEAU * SUMMIT.scale - 0.1, SUMMIT.z);   // the dome top sits on the pad
    scene.add(summit);
  }).catch(e => console.warn('monkey temple model failed', e));

  let spin = 0;
  return {
    takenIds() { return pickups.filter(p => p.taken).map(p => p.id); },                       // for saving
    restore(ids) { for (const p of pickups) if (ids.includes(p.id)) { p.taken = true; p.weapon.visible = false; p.ring.visible = false; } },
    // returns the id of a weapon the player has just picked up, or null
    update(dt, player) {
      spin += dt;
      for (const t of temples) t.visible = Math.hypot(t.position.x - player.x, t.position.z - player.z) < DRAW_DIST;
      if (summit) summit.visible = Math.hypot(SUMMIT.x - player.x, SUMMIT.z - player.z) < SUMMIT_DRAW_DIST;
      let got = null;
      for (const p of pickups) {
        if (p.taken) continue;
        p.weapon.rotation.y = spin * 1.5;
        p.weapon.position.y = 1.35 + Math.sin(spin * 2) * 0.08;
        if (Math.hypot(p.x - player.x, p.z - player.z) < PICK_R && Math.abs(player.y - p.y) < 2) {
          p.taken = true; p.weapon.visible = false; p.ring.visible = false; got = p.id;
        }
      }
      return got;
    }
  };
}
