// The hidden cave behind the waterfall. At the foot of the fall a dark cave mouth is framed by rocks and hidden behind a
// thin veil of falling water. Walking through the veil fades into the cavern (a separate round room built high above the
// map, like the temple sanctum): glowing crystals, a still pool, dripping stalactites and a treasure chest.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { streakTexture } from './waterfall.js';

export const CAVE = { x: -96, y: 900, z: -120, R: 10.5, H: 7.5 };
export const CAVE_IN = { x: CAVE.x, z: CAVE.z + CAVE.R - 3.8, y: CAVE.y };       // where the player appears inside
const EXIT = { x: CAVE.x, z: CAVE.z + CAVE.R - 1.1 };
const CHEST = { x: CAVE.x - 3.6, z: CAVE.z - 5.4, touchR: 1.9 };
const STATUE = { x: CAVE.x + 0.5, z: CAVE.z - 5.8, solidR: 1.35, touchR: 2.4 };   // the lion statue at the back: touch it
const POOL = { x: CAVE.x + 3.2, z: CAVE.z - 1.2, r: 3.4 };

function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export function addCave(scene, plan, groundAt) {
  const { lip, ax, az, sx, sz, Hw } = plan;
  const P = (u, lat) => [lip.x + ax * u + sx * lat, lip.z + az * u + sz * lat];
  const floorY = Hw + 0.4;
  // the foot of the cliff in the middle of the fall: where the ramp has come down to the gravel floor
  let u0 = 4;
  for (let u = 2; u < 9; u += 0.1) { const [x, z] = P(u, 0); if (groundAt(x, z) < floorY + 0.35) { u0 = u; break; } }
  const yaw = Math.atan2(ax, az);                          // the way the player faces when walking out of the cave
  const outside = (() => { const [x, z] = P(u0 + 3.4, 0); return { x, z, face: yaw, y: groundAt(x, z) }; })();

  // ================= the entrance, at the waterfall =================
  const door = new THREE.Group();
  { const [dx0, dz0] = P(u0, 0); door.position.set(dx0, floorY, dz0); }
  door.rotation.y = Math.atan2(ax, az);                    // local +z = downstream (towards the player), local x = across
  scene.add(door);
  const AW = 2.1, AH = 2.5;                                // half width of the mouth, height of the straight part
  const arch = new THREE.Shape();
  arch.moveTo(-AW, 0); arch.lineTo(-AW, AH); arch.absarc(0, AH, AW, Math.PI, 0, true); arch.lineTo(AW, 0); arch.lineTo(-AW, 0);
  const mouth = new THREE.Mesh(new THREE.ShapeGeometry(arch, 16), new THREE.MeshBasicMaterial({ color: 0x03060a, side: THREE.DoubleSide, transparent: true, opacity: 0 }));
  mouth.position.z = 0.05; door.add(mouth);
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMats = [0x3b3c3f, 0x4b4b4e, 0x2f3032, 0x585650].map(c => new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
  // (no rock frame: the entrance stays hidden, only the falling water shows from outside)
  // the water veil in front of the mouth (same look as the waterfall's own layers)
  const veilGeo = new THREE.PlaneGeometry(AW * 2 + 1.6, AH + AW + 1.2, 1, 1);
  const veilDefs = [
    { seed: 21, speed: 1.4, color: 0xdceaf8, opacity: 0.9, tex: { base: 'rgba(170,205,236,0.55)', streaks: 70, bright: 0.85 } },
    { seed: 23, speed: 2.8, color: 0xffffff, opacity: 0.6, tex: { base: null, streaks: 80, bright: 1 } },
  ];
  const veil = veilDefs.map((L, i) => {
    const tex = streakTexture(L.seed * 1311, L.tex);
    const m = new THREE.Mesh(veilGeo, new THREE.MeshBasicMaterial({ map: tex, color: L.color, transparent: true, opacity: L.opacity, side: THREE.DoubleSide, depthWrite: false }));
    m.position.set(0, (AH + AW + 1.2) / 2, 0.95 + i * 0.08); m.renderOrder = 5 + i; door.add(m);
    return { tex, speed: L.speed };
  });

  // ================= the cavern =================
  const room = new THREE.Group();
  room.position.set(CAVE.x, CAVE.y, CAVE.z); room.visible = false; scene.add(room);
  const R = CAVE.R, H = CAVE.H;
  const r2 = rng(7);
  const rockMat = new THREE.MeshLambertMaterial({ color: 0x7a838f, flatShading: true, side: THREE.DoubleSide });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x5b626c }));
  room.add(floor);
  const wallGeo = new THREE.CylinderGeometry(R, R, H, 28, 4, true);   // lumpy rock wall
  { const p = wallGeo.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + (r2() - 0.5) * 0.16, y = p.getY(i); if (y > -H / 2 + 0.01) { p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } }
    wallGeo.computeVertexNormals(); }
  const wall = new THREE.Mesh(wallGeo, rockMat); wall.position.y = H / 2; room.add(wall);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(R, 24, 8, 0, Math.PI * 2, 0, Math.PI / 3).scale(1, 0.55, 1), rockMat);
  dome.position.y = H - 0.2; room.add(dome);
  const ceilY = H - 0.2 + R * 0.55 * Math.cos(Math.PI / 3);
  // stalactites
  const coneGeo = new THREE.ConeGeometry(1, 1, 6).rotateX(Math.PI);
  for (let i = 0; i < 26; i++) {
    const a = r2() * 6.283, d = Math.sqrt(r2()) * (R - 1.5), len = 0.8 + r2() * 1.9;
    const m = new THREE.Mesh(coneGeo, rockMat);
    m.scale.set(0.25 + r2() * 0.3, len, 0.25 + r2() * 0.3);
    m.position.set(Math.cos(a) * d, Math.min(ceilY, H + 1) - len / 2 + 0.2 - Math.hypot(Math.cos(a) * d, Math.sin(a) * d) * 0.12, Math.sin(a) * d); room.add(m);
  }
  // boulders round the edge
  for (let i = 0; i < 14; i++) {
    const a = Math.PI * (0.1 + 1.0 * r2()) + Math.PI * 0.5 * 0, m = new THREE.Mesh(rockGeo, rockMats[i % 4]);
    const ang = r2() * 6.283, d = R - 1.1 - r2() * 0.8;
    if (Math.abs(ang - Math.PI / 2) < 0.45) continue;      // keep the way out clear
    m.scale.setScalar(0.5 + r2() * 0.7); m.position.set(Math.cos(ang) * d, 0.3, Math.sin(ang) * d); m.rotation.set(r2() * 3, r2() * 3, r2() * 3); room.add(m);
  }
  // crystals (glowing) + a cool light
  const crystalCols = [0x35e0d0, 0x7f6bff, 0x4fb4ff];
  const crystals = [];
  const cGeo = new THREE.OctahedronGeometry(1, 0);
  const clusters = [[-6.5, -4.2], [6.6, -3.6], [0.5, -8.4], [-7.6, 2.6], [7.4, 3.8]];
  clusters.forEach(([cx, cz], ci) => {
    const col = crystalCols[ci % 3];
    for (let k = 0; k < 5; k++) {
      const m = new THREE.Mesh(cGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 }));
      const h = 0.7 + r2() * 1.4; m.scale.set(0.28 + r2() * 0.18, h, 0.28 + r2() * 0.18);
      m.position.set(cx + (r2() - 0.5) * 1.4, h * 0.9, cz + (r2() - 0.5) * 1.4); m.rotation.set((r2() - 0.5) * 0.5, r2() * 3, (r2() - 0.5) * 0.5);
      room.add(m); crystals.push({ m, ph: r2() * 6.283 });
    }
    const l = new THREE.PointLight(col, 1.6, 12); l.position.set(cx, 1.6, cz); room.add(l);
  });
  // still pool in the middle
  const pool = new THREE.Mesh(new THREE.CircleGeometry(POOL.r, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x2a8fc8, transparent: true, opacity: 0.8 }));
  pool.position.set(POOL.x - CAVE.x, 0.05, POOL.z - CAVE.z); room.add(pool);
  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false }));
  ripple.position.set(pool.position.x, 0.08, pool.position.z); room.add(ripple);
  // treasure chest
  const chest = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x7a4a22 }), gold = new THREE.MeshLambertMaterial({ color: 0xe0b040, emissive: 0x4a3000 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.8, 0.95), wood); base.position.y = 0.4; chest.add(base);
  const lidPivot = new THREE.Group(); lidPivot.position.set(0, 0.8, -0.47); chest.add(lidPivot);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 1.5, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), wood); lid.position.set(0, 0, 0.47); lidPivot.add(lid);
  const band = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.12, 1.0), gold); band.position.y = 0.55; chest.add(band);
  chest.position.set(CHEST.x - CAVE.x, 0, CHEST.z - CAVE.z); chest.rotation.y = 0.5; room.add(chest);
  const chestGlow = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false }));
  chestGlow.position.set(chest.position.x, 1.0, chest.position.z); room.add(chestGlow);
  // the way out: a glowing arch on the far (+z) side, where the player arrives
  const exitArch = new THREE.Mesh(new THREE.ShapeGeometry(arch, 12), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  exitArch.scale.set(0.8, 0.9, 1); exitArch.position.set(0, 0, R - 0.55); exitArch.rotation.y = Math.PI; room.add(exitArch);

  // the lion statue (public/models/lion_statue.glb): a golden aura while its power is still waiting
  const statue = new THREE.Group(); statue.position.set(STATUE.x - CAVE.x, 0, STATUE.z - CAVE.z); room.add(statue);
  new GLTFLoader().load('./models/lion_statue.glb', g => {
    g.scene.traverse(o => { if (o.isMesh) o.material = new THREE.MeshLambertMaterial({ map: o.material.map, side: THREE.DoubleSide, emissive: 0x1a1408 }); });
    g.scene.rotation.y = Math.PI; g.scene.scale.setScalar(0.95);          // the file faces -z: turn it to face the way in
    statue.add(g.scene);
  }, undefined, e => console.warn('lion statue failed', e));
  const auraMat = new THREE.MeshBasicMaterial({ color: 0xffc040, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const aura = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.75, 4.4, 24, 1, true), auraMat); aura.position.y = 2.2; statue.add(aura);
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.75, 2.1, 40).rotateX(-Math.PI / 2), auraMat); ring.position.y = 0.07; statue.add(ring);
  const lionLight = new THREE.PointLight(0xffe0b0, 7, 14, 1.4); lionLight.position.set(0, 3.2, 2.2); statue.add(lionLight);
  let gained = false;

  // solid things the player walks round (world coordinates)
  const solids = [{ x: CHEST.x, z: CHEST.z, r: 1.1 }, { x: STATUE.x, z: STATUE.z, r: STATUE.solidR }];
  for (const [cx, cz] of clusters) solids.push({ x: CAVE.x + cx, z: CAVE.z + cz, r: 1.0 });

  let t = 0, near = false, opened = false, openT = 0;
  return {
    solids, outside, floorY, door,
    setInside(v) { room.visible = v; },
    gain(v = true) { gained = v; aura.visible = ring.visible = !v; lionLight.intensity = v ? 4 : 7; },
    update(dt, player, inside) {
      t += dt;
      for (const v of veil) v.tex.offset.y -= dt * v.speed;
      const dn = Math.hypot(player.x - door.position.x, player.z - door.position.z);
      door.visible = dn < 260;
      mouth.material.opacity = Math.max(0, Math.min(1, (7 - dn) / 3));   // the dark opening only shows up when you are right at the water
      if (inside) {
        crystals.forEach(c => { c.m.material.opacity = 0.7 + 0.25 * Math.sin(t * 1.6 + c.ph); });
        ripple.scale.setScalar(0.4 + ((t * 0.35) % 1) * (POOL.r - 0.6)); ripple.material.opacity = 0.4 * (1 - (t * 0.35) % 1);
        if (opened) { openT = Math.min(1, openT + dt * 1.6); lidPivot.rotation.x = -1.9 * openT; chestGlow.visible = openT < 1 ? true : chestGlow.visible; }
        auraMat.opacity = 0.09 + 0.05 * Math.sin(t * 3);
        if (!gained && Math.hypot(player.x - STATUE.x, player.z - STATUE.z) < STATUE.touchR) return 'lion';
        exitArch.material.opacity = 0.4 + 0.2 * Math.sin(t * 2.4);
        if (!opened && Math.hypot(player.x - CHEST.x, player.z - CHEST.z) < CHEST.touchR) { opened = true; chestGlow.material.opacity = 0.08; return 'chest'; }
        if (Math.hypot(player.x - EXIT.x, player.z - EXIT.z) < 1.8) return 'exit';
        return null;
      }
      // outside: walk through the water veil into the cave mouth
      const dx = player.x - door.position.x, dz = player.z - door.position.z;
      const u = dx * ax + dz * az - 0, lat = dx * sx + dz * sz;      // measured from the door: u>0 is downstream
      if (Math.abs(lat) < 2.0 && u > 0.5 && u < 1.9 && Math.abs(player.y - floorY) < 1.6) return 'enter';
      const isNear = dn < 8;
      if (isNear && !near) { near = true; return 'near'; }
      if (!isNear && dn > 14) near = false;
      return null;
    }
  };
}
