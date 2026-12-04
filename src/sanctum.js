// The inside of the Monkey Temple: a fire gate on the temple's top platform leads to a round sanctum with burning
// braziers and the eagle statue. Touching the statue gives the player the eagle power (see eagle.js).
// The sanctum is a separate small room built high above the summit, so the temple model itself does not change.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SUMMIT, summitSurface } from './summit.js';

export const SANCT = { x: SUMMIT.x, y: 800, z: SUMMIT.z, R: 11, H: 8 };
export const STATUE = { x: SANCT.x, z: SANCT.z - 6.2, solidR: 2.4, touchR: 3.3 };
const GATE_MODEL = { x: 0, z: 2 };   // on the flat top platform of the temple (model units, walk-grid checked)
const COS = Math.cos(SUMMIT.yaw), SIN = Math.sin(SUMMIT.yaw);
export const GATE = {
  x: SUMMIT.x + (GATE_MODEL.x * COS + GATE_MODEL.z * SIN) * SUMMIT.scale,
  z: SUMMIT.z + (-GATE_MODEL.x * SIN + GATE_MODEL.z * COS) * SUMMIT.scale,
  y: SUMMIT.h + 2.5
};
export const GATE_DIR = { x: SIN, z: COS };   // points away from the gate, towards where the player arrives
export const GATE_OUT = { x: GATE.x + SIN * 2.8, z: GATE.z + COS * 2.8, face: SUMMIT.yaw };       // where the player stands after leaving
export const SANCT_IN = { x: SANCT.x, z: SANCT.z + SANCT.R - 3.6, y: SANCT.y };                    // where the player appears inside
const EXIT = { x: SANCT.x, z: SANCT.z + SANCT.R - 1.0 };

const stone = new THREE.MeshLambertMaterial({ color: 0x8a7d6e, side: THREE.DoubleSide });
const dark = new THREE.MeshLambertMaterial({ color: 0x4e443b, side: THREE.DoubleSide });
const gold = new THREE.MeshLambertMaterial({ color: 0xd9a43a, emissive: 0x4a3000 });
const red = new THREE.MeshLambertMaterial({ color: 0xa83a2a });

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,200,110,1)'); grad.addColorStop(0.35, 'rgba(255,130,40,.55)'); grad.addColorStop(1, 'rgba(255,90,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const GLOW = glowTexture();

// ---- fire: three stacked flame cones that flicker + a soft glow sprite (no real lights, so it stays cheap on phones) ----
const flameGeo = new THREE.ConeGeometry(0.42, 1.5, 8, 1, true).translate(0, 0.75, 0);
const flames = [];
export function makeFlame(scale = 1) {
  const g = new THREE.Group();
  const layers = [[0xff4a10, 1.0, 0.85], [0xff9a20, 0.72, 0.9], [0xffe070, 0.42, 0.95]];
  const parts = layers.map(([color, s, op], i) => {
    const m = new THREE.Mesh(flameGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    m.scale.set(s, s, s);
    g.add(m);
    return { m, s, ph: Math.random() * 10 + i };
  });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  glow.scale.set(3.6, 3.6, 1); glow.position.y = 0.9;
  g.add(glow);
  g.scale.setScalar(scale);
  flames.push({ parts, glow });
  return g;
}
function brazier(scale = 1) {
  const g = new THREE.Group();
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 1.0, 8), stone); stand.position.y = 0.5;
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.34, 0.4, 10), gold); bowl.position.y = 1.2;
  const coals = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.05, 10), new THREE.MeshBasicMaterial({ color: 0xff5a14 })); coals.position.y = 1.4;
  const fire = makeFlame(0.9); fire.position.y = 1.4;
  g.add(stand, bowl, coals, fire);
  g.scale.setScalar(scale);
  return g;
}
function updateFlames(t) {
  for (const f of flames) {
    for (const p of f.parts) {
      const a = Math.sin(t * 9 + p.ph) * 0.5 + Math.sin(t * 15.3 + p.ph * 2) * 0.5;
      p.m.scale.set(p.s * (1 + a * 0.12), p.s * (1 + a * 0.28), p.s * (1 + a * 0.12));
      p.m.rotation.y += 0.04;
    }
    f.glow.material.opacity = 0.75 + Math.sin(t * 11 + f.parts[0].ph) * 0.15;
  }
}

function frame(color, width, height, depth, mat) {   // a doorway frame facing +z
  const g = new THREE.Group();
  const pillar = new THREE.BoxGeometry(0.55, height, depth);
  const l = new THREE.Mesh(pillar, mat), r = new THREE.Mesh(pillar, mat);
  l.position.set(-width / 2, height / 2, 0); r.position.set(width / 2, height / 2, 0);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(width + 1.1, 0.6, depth * 1.2), mat); lintel.position.y = height + 0.3;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(width + 1.9, 0.22, depth * 1.8), red); roof.position.y = height + 0.72;
  const portal = new THREE.Mesh(new THREE.PlaneGeometry(width - 0.55, height), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  portal.position.y = height / 2;
  g.add(l, r, lintel, roof, portal);
  g.userData.portal = portal;
  return g;
}

export function addSanctum(scene) {
  // ---------- the fire gate on the temple platform ----------
  const gate = new THREE.Group();
  gate.position.set(GATE.x, GATE.y, GATE.z);
  gate.rotation.y = SUMMIT.yaw;
  const arch = frame(0xff8a2a, 3.0, 3.6, 0.6, stone);
  gate.add(arch);
  for (const sx of [-2.7, 2.7]) { const b = brazier(0.95); b.position.set(sx, 0, 0.3); gate.add(b); }
  scene.add(gate);
  let gateSet = false, sealed = false;   // sealed: the demon guardian is alive and the fire gate will not let the player in

  // ---------- the sanctum room ----------
  const room = new THREE.Group();
  room.position.set(SANCT.x, SANCT.y, SANCT.z);
  room.visible = false;
  scene.add(room);
  const { R, H } = SANCT;

  const floor = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.6, 40), dark); floor.position.y = -0.3;
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xe0a640 });
  const ring1 = new THREE.Mesh(new THREE.RingGeometry(3.5, 3.8, 48).rotateX(-Math.PI / 2), ringMat); ring1.position.y = 0.03;
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(R - 1.5, R - 1.25, 48).rotateX(-Math.PI / 2), ringMat); ring2.position.y = 0.03;
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 40, 1, true), dark); wall.position.y = H / 2;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), new THREE.MeshLambertMaterial({ color: 0x3b332d, side: THREE.DoubleSide }));
  dome.position.y = H;
  room.add(floor, ring1, ring2, wall, dome);

  const solids = [{ x: STATUE.x, z: STATUE.z, r: STATUE.solidR }];
  const colGeo = new THREE.CylinderGeometry(0.45, 0.52, H, 8);
  const pos = [];   // brazier spots
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 + 0.26;
    const px = Math.cos(a) * (R - 0.7), pz = Math.sin(a) * (R - 0.7);
    if (pz > R - 3.2) continue;   // keep the exit side free
    const col = new THREE.Mesh(colGeo, stone); col.position.set(px, H / 2, pz);
    room.add(col);
    if (k % 2 === 0) pos.push([Math.cos(a) * (R - 2.1), Math.sin(a) * (R - 2.1)]);
  }
  pos.push([-4.2, STATUE.z - SANCT.z + 0.6], [4.2, STATUE.z - SANCT.z + 0.6]);   // the two beside the statue
  for (const [bx, bz] of pos) {
    const b = brazier(1.15); b.position.set(bx, 0, bz); room.add(b);
    solids.push({ x: SANCT.x + bx, z: SANCT.z + bz, r: 0.75 });
  }
  // embers drifting up from the braziers
  const EMB = 9, emberBase = [], emberPh = [];
  const ePos = new Float32Array(pos.length * EMB * 3);
  pos.forEach(([bx, bz], i) => { for (let e = 0; e < EMB; e++) { emberBase.push([bx, bz]); emberPh.push(Math.random()); } });
  const eGeo = new THREE.BufferGeometry();
  eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  const embers = new THREE.Points(eGeo, new THREE.PointsMaterial({ color: 0xffb050, size: 0.14, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  embers.frustumCulled = false;
  room.add(embers);

  // exit door (blue-white light on the +z wall)
  const exitDoor = frame(0xa8dcff, 2.6, 3.4, 0.5, stone);
  exitDoor.position.set(0, 0, R - 0.55); exitDoor.rotation.y = Math.PI;
  room.add(exitDoor);

  // statue dais, glow ring and light beam
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.4, 0.5, 28), stone); dais.position.set(0, 0.25, STATUE.z - SANCT.z);
  const haloMat = new THREE.MeshBasicMaterial({ color: 0xffc860, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.07, 6, 40).rotateX(Math.PI / 2), haloMat); halo.position.set(0, 0.55, STATUE.z - SANCT.z);
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 2.2, H - 0.6, 24, 1, true), beamMat); beam.position.set(0, (H - 0.6) / 2 + 0.5, STATUE.z - SANCT.z);
  room.add(dais, halo, beam);

  // the eagle statue (uploaded sculpture: 200k tris / 6.7 MB -> 7.8k tris / 0.33 MB). Up = +y, the eagle looks toward +z.
  const SC = 0.15, SC_CENTER = [-5.08, -0.28, -18.5];
  new GLTFLoader().loadAsync('./models/eagle_statue.glb').then(gltf => {
    const model = gltf.scene;
    model.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material;
      o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x3a2a14, emissiveMap: m.map || null, side: THREE.DoubleSide });
    });
    const holder = new THREE.Group();
    model.position.set(-SC_CENTER[0], -SC_CENTER[1], -SC_CENTER[2]);
    holder.add(model);
    holder.scale.setScalar(SC);
    holder.position.set(0, 0.5, STATUE.z - SANCT.z);
    room.add(holder);
  }).catch(e => console.warn('eagle statue model failed', e));

  let t = 0, near = false, power = false, boost = 0;
  return {
    setInside(v) { room.visible = v; },
    setSealed(v) { sealed = v; arch.userData.portal.material.color.setHex(v ? 0xff2020 : 0xff8a2a); },
    gain() { power = true; boost = 1; },       // the statue lights up when its power is taken
    solids,
    update(dt, player, inside) {
      t += dt;
      const d2 = Math.hypot(player.x - SUMMIT.x, player.z - SUMMIT.z);
      gate.visible = d2 < 330 && !inside;
      if (!gateSet) {   // the walk grid loads after the first frames: then the gate sits exactly on the platform
        const y = summitSurface(GATE.x, GATE.z);
        if (y !== null && y !== Infinity) { GATE.y = y; gate.position.y = y; gateSet = true; }
      }
      updateFlames(t);
      boost = Math.max(0, boost - dt * 0.4);
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      arch.userData.portal.material.opacity = 0.45 + pulse * 0.3;
      if (inside) {
        exitDoor.userData.portal.material.opacity = 0.4 + pulse * 0.3;
        haloMat.opacity = (power ? 0.35 : 0.55) + pulse * 0.25 + boost * 0.3;
        beamMat.opacity = (power ? 0.06 : 0.1) + pulse * 0.04 + boost * 0.25;
        halo.rotation.y += dt * 0.6;
        const p = eGeo.attributes.position.array;
        for (let i = 0; i < emberBase.length; i++) {
          const ph = (emberPh[i] + t * (0.18 + (i % 4) * 0.04)) % 1;
          p[i * 3] = emberBase[i][0] + Math.sin(t * 2 + i) * 0.35 * ph;
          p[i * 3 + 1] = 1.5 + ph * (H - 2.5);
          p[i * 3 + 2] = emberBase[i][1] + Math.cos(t * 1.7 + i * 1.3) * 0.35 * ph;
        }
        eGeo.attributes.position.needsUpdate = true;
        if (Math.hypot(player.x - EXIT.x, player.z - EXIT.z) < 1.7) return 'exit';
        if (!power && Math.hypot(player.x - STATUE.x, player.z - STATUE.z) < STATUE.touchR) return 'statue';
        return null;
      }
      // outside: walking through the fire gate
      const dx = player.x - GATE.x, dz = player.z - GATE.z;
      const lx = dx * COS - dz * SIN, lz = dx * SIN + dz * COS;
      if (Math.abs(lx) < 1.4 && Math.abs(lz) < 0.6 && Math.abs(player.y - GATE.y) < 2.8) return sealed ? 'sealed' : 'enter';
      const isNear = Math.hypot(dx, dz) < 9;
      if (isNear && !near) { near = true; return 'near'; }
      if (!isNear && Math.hypot(dx, dz) > 14) near = false;
      return null;
    }
  };
}
