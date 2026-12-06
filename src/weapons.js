// The 8 temple weapons. Katana, hammer, bow and rifle are GLB models; the others are small meshes built here.
// Every model has its grip at the origin and points along +Y.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

// melee: range (m). ranged: speed (m/s). cd = seconds between attacks. cut = biggest tree scale it can chop down.
export const WEAPONS = {
  katana:   { name: 'KATANA',   temple: 'plains',  melee: true, range: 2.6, dmg: 34, cd: 0.45, cut: 1.2 },
  spear:    { name: 'SPEAR',    temple: 'forest',  melee: true, range: 3.6, dmg: 25, cd: 0.55 },
  axe:      { name: 'AXE',      temple: 'snow',    melee: true, range: 2.3, dmg: 45, cd: 0.8 },
  hammer:   { name: 'HAMMER',   temple: 'volcano', melee: true, range: 2.5, dmg: 60, cd: 1.1, smash: true },  // smash: breaks rocks
  trident:  { name: 'TRIDENT',  temple: 'isle',    melee: true, range: 3.3, dmg: 35, cd: 0.6 },
  bow:      { name: 'BOW',      temple: 'jungle',  speed: 60,  dmg: 30, cd: 0.7,  color: 0x9a6a30, arrow: true, life: 1.6 },
  shuriken: { name: 'SHURIKEN', temple: 'swamp',   speed: 40,  dmg: 15, cd: 0.25, color: 0xbfc8d0 },
  rifle:    { name: 'RIFLE',    temple: 'desert',  speed: 110, dmg: 18, cd: 0.1,  color: 0xff9a20, tracer: true }
};
// the pistol the character starts with
export const PISTOL = { name: 'PISTOL', speed: 70, dmg: 10, cd: 0.16 };

const lam = c => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
const WOOD = 0x7a4a24, STEEL = 0xc9d1d9, DARK = 0x2b2b30, GOLD = 0xd9a520;
function part(g, geo, color, x = 0, y = 0, z = 0, rz = 0) {
  const m = new THREE.Mesh(geo, lam(color));
  m.position.set(x, y, z); m.rotation.z = rz; g.add(m);
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const rod = (r, h) => new THREE.CylinderGeometry(r, r, h, 6);
const tip = (r, h) => new THREE.ConeGeometry(r, h, 4);

const build = {
  spear(g) { part(g, rod(0.03, 1.9), WOOD, 0, 0.45); part(g, tip(0.09, 0.35), STEEL, 0, 1.57); part(g, rod(0.05, 0.08), 0xc03028, 0, 1.38); },
  axe(g) { part(g, rod(0.035, 1.0), WOOD, 0, 0.35); part(g, box(0.34, 0.26, 0.05), STEEL, 0.16, 0.74); part(g, box(0.06, 0.38, 0.04), STEEL, 0.34, 0.74); },
  hammer(g) { part(g, rod(0.04, 1.0), WOOD, 0, 0.35); part(g, box(0.5, 0.26, 0.26), 0x6b6f78, 0, 0.92); part(g, box(0.1, 0.3, 0.3), GOLD, 0, 0.92); },
  trident(g) {
    part(g, rod(0.03, 1.6), GOLD, 0, 0.35); part(g, box(0.42, 0.06, 0.06), GOLD, 0, 1.15);
    for (const x of [-0.18, 0, 0.18]) part(g, tip(0.05, 0.36), STEEL, x, 1.36);
  },
  bow(g) {
    const arc = part(g, new THREE.TorusGeometry(0.6, 0.025, 5, 16, Math.PI * 0.8), WOOD, -0.52, 0, 0, -Math.PI * 0.4);
    arc.rotation.order = 'ZYX';
    part(g, rod(0.006, 1.14), 0xffffff, -0.335, 0);
  },
  shuriken(g) {
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2;
      part(g, tip(0.06, 0.22), STEEL, Math.sin(a) * 0.11, Math.cos(a) * 0.11, 0, -a);
    }
    part(g, box(0.1, 0.1, 0.03), DARK);
  },
  rifle(g) { part(g, box(0.09, 0.75, 0.13), DARK, 0, 0.18); part(g, rod(0.025, 0.45), 0x555a60, 0, 0.75); part(g, box(0.08, 0.28, 0.1), WOOD, 0, -0.3); part(g, box(0.06, 0.1, 0.24), DARK, 0, 0.2, -0.13); }
};

// GLB weapons are pre-scaled (metres) with the grip at the origin, pointing along +Y (guns: top is -Z, bow: opening faces +Z).
// The procedural mesh is shown straight away and swapped for the model once it has loaded.
const glbCache = {};
function glbWeapon(g, file, emissive = 0x222222) {
  glbCache[file] ||= new GLTFLoader().loadAsync('./models/' + file).then(gltf => {
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material;
      o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive, side: THREE.DoubleSide });
    });
    return gltf.scene;
  });
  glbCache[file].then(model => {
    for (const c of [...g.children]) g.remove(c);
    g.add(model.clone());
  }).catch(e => console.warn(file + ' failed', e));
}

let katanaP = null;
function katana(g) {
  katanaP ||= new GLTFLoader().loadAsync('./models/katana.glb').then(gltf => {
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.computeVertexNormals();
      o.material = new THREE.MeshLambertMaterial({ map: o.material.map, color: o.material.map ? 0xffffff : o.material.color, emissive: 0x222222, side: THREE.DoubleSide });
    });
    return gltf.scene;
  });
  katanaP.then(model => {
    const m = model.clone();
    const SC = 1.35 / 487;           // 1.35 m long
    m.scale.setScalar(SC);
    m.position.set(0, -70 * SC, 0);  // grip in the middle of the handle
    g.add(m);
  }).catch(e => console.warn('katana model failed', e));
}

const GLB = { hammer: 'hammer.glb', bow: 'bow.glb', rifle: 'rifle.glb' };

export function makeWeapon(id) {
  const g = new THREE.Group();
  if (id === 'katana') katana(g);
  else { build[id]?.(g); if (GLB[id]) glbWeapon(g, GLB[id]); }
  return g;
}

// keep a weapon model in the right hand of a character. swing: 0..1 progress, or -1 when not attacking
const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
export function holdWeapon(mesh, parent, rig, id, swing, bladeDir) {
  const hand = rig?.bones?.RightHand;
  if (hand) { hand.getWorldPosition(_p); parent.worldToLocal(_p); mesh.position.copy(_p); }
  else mesh.position.set(-0.45, 0.95, 0.15);
  if (bladeDir) {   // sword fighting: the blade points along the pose direction (hero space: x left, y up, z forward)
    _d.set(bladeDir[0], bladeDir[1], bladeDir[2]).normalize();
    mesh.quaternion.setFromUnitVectors(_up, _d);
    return;
  }
  mesh.quaternion.identity();
  const w = WEAPONS[id];
  let tilt = 0.9;                                          // resting: pointing forward and up
  if (w && !w.melee) tilt = id === 'bow' ? 0 : 1.57;        // bow upright, guns level
  else if (swing >= 0) tilt = -0.5 + swing * 2.6;           // from over the shoulder to in front
  mesh.rotation.set(tilt, 0, 0);
}
