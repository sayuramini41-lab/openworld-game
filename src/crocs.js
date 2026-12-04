// Crocodiles live in two of the inland lakes (not in every water body). They cruise slowly, notice the player when he
// comes near the water, chase along the surface and bite anyone standing at the shore. They can be fought (punch,
// kick, any weapon). Model: "Nile Crocodile Swimming" by Monster (Sketchfab), CC BY-NC-ND 4.0.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { heightAt, SEA } from './world.js';

const LAKE_SEEDS = [                       // approximate lake centres; the exact water cells are found from the heightmap
  { name: 'Croc Lake', x: -97.6, z: 151.3, count: 3 },
  { name: 'Croc Pond', x: -2.8, z: -193.9, count: 1 }
];
const LENGTH = 4.6;                        // metres, nose to tail tip
const MODEL_LEN_AXIS = 'z';
const HP = 90, BITE_DMG = 14, BITE_R = 4.0, BITE_CD = 1.5;
const AGGRO_R = 26, CALM_R = 46, SHORE_R = 9;
const SHOW_R = 170, ANIM_R = 80;
const WET = -0.6;                          // below this height the cell is water deep enough to swim in
const STEP = 3;

const wet = (x, z) => heightAt(x, z) < WET;

// Find the water cells of each seed lake (flood fill on a 3 m grid) -> { name, cx, cz, cells:[{x,z}], count }
export function findCrocLakes() {
  return LAKE_SEEDS.map(seed => {
    let sx = Math.round(seed.x / STEP) * STEP, sz = Math.round(seed.z / STEP) * STEP, found = wet(sx, sz);
    for (let r = 1; !found && r < 30; r++) for (let a = 0; a < 16 && !found; a++) {
      const x = sx + Math.round(Math.cos(a * 0.3927) * r) * STEP, z = sz + Math.round(Math.sin(a * 0.3927) * r) * STEP;
      if (wet(x, z)) { sx = x; sz = z; found = true; }
    }
    const seen = new Set(), cells = [], q = [[sx, sz]];
    const key = (x, z) => x + ',' + z;
    seen.add(key(sx, sz));
    while (q.length && cells.length < 2500) {
      const [x, z] = q.pop(); cells.push({ x, z });
      for (const [dx, dz] of [[STEP, 0], [-STEP, 0], [0, STEP], [0, -STEP]]) {
        const nx = x + dx, nz = z + dz, k = key(nx, nz);
        if (!seen.has(k) && wet(nx, nz)) { seen.add(k); q.push([nx, nz]); }
      }
    }
    let cx = 0, cz = 0; cells.forEach(c => { cx += c.x; cz += c.z; });
    const use = cells;
    return { name: seed.name, count: seed.count, cx: cx / cells.length, cz: cz / cells.length, cells: use, size: cells.length };
  });
}

const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(4711);
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export async function addCrocs(scene, lakes, onKill) {
  const gltf = await new Promise((res, rej) => new GLTFLoader().load('./models/crocodile.glb', res, undefined, rej));
  const tpl = gltf.scene;
  tpl.traverse(o => {
    if (!o.isMesh && !o.isSkinnedMesh) return;
    o.frustumCulled = false;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x0d120d, side: THREE.DoubleSide });
  });
  tpl.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(tpl), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const sc = LENGTH / size[MODEL_LEN_AXIS];
  const clip = gltf.animations[0];

  const crocs = [];
  for (const lake of lakes) {
    for (let i = 0; i < lake.count; i++) {
      const root = cloneSkinned(tpl);
      const holder = new THREE.Group();                 // holder = position/heading; root = centred, scaled model
      root.scale.setScalar(sc);
      root.position.set(-ctr.x * sc, -box.min.y * sc, -ctr.z * sc);
      holder.add(root); holder.visible = false; scene.add(holder);
      const mixer = new THREE.AnimationMixer(root);
      const action = clip ? mixer.clipAction(clip) : null;
      if (action) { action.play(); action.time = rnd() * clip.duration; }
      const c = lake.cells[Math.floor(rnd() * lake.cells.length)];
      crocs.push({ lake, group: holder, mixer, action, x: c.x, z: c.z, y: SEA, heading: rnd() * 6.28, speed: 0, hp: HP, alive: true, chasing: false,
        target: c, biteCd: 1 + rnd(), t: rnd() * 10, deadT: 0, respawnT: 0, lungeT: 0, aimT: 0, hurtT: 0 });
    }
  }

  const nearestCell = (lake, x, z) => {
    let best = lake.cells[0], bd = Infinity;
    for (const c of lake.cells) { const d = (c.x - x) ** 2 + (c.z - z) ** 2; if (d < bd) { bd = d; best = c; } }
    return { cell: best, dist: Math.sqrt(bd) };
  };

  function damage(c, amount) {
    c.hp -= amount; c.hurtT = 0.4; c.chasing = true;
    if (c.hp > 0) return { hit: true, killed: false };
    c.alive = false; c.deadT = 0; c.respawnT = 90;
    onKill && onKill({ x: c.x, y: SEA, z: c.z });
    return { hit: true, killed: true };
  }
  const segDist2 = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
    return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2;
  };
  function hitBullet(from, to, amount) {
    let tgt = null, bd = Infinity;
    for (const c of crocs) {
      if (!c.alive || !c.group.visible) continue;
      const d2 = segDist2(c.x, c.z, from.x, from.z, to.x, to.z), vy = (from.y + to.y) / 2;
      if (d2 < 1.6 * 1.6 && vy > SEA - 0.6 && vy < SEA + 1.4 && d2 < bd) { tgt = c; bd = d2; }
    }
    return tgt ? damage(tgt, amount) : null;
  }
  function hitMelee(px, pz, face, range, amount) {
    const fx = Math.sin(face), fz = Math.cos(face);
    let tgt = null, nd = Infinity;
    for (const c of crocs) {
      if (!c.alive || !c.group.visible) continue;
      const dx = c.x - px, dz = c.z - pz, d = Math.hypot(dx, dz);
      if (d > range + 2.3 || d < 0.1 || (dx * fx + dz * fz) / d < 0.1) continue;
      if (d < nd) { tgt = c; nd = d; }
    }
    return tgt ? damage(tgt, amount) : null;
  }

  const bites = [];
  function update(dt, player) {
    bites.length = 0;
    for (const c of crocs) {
      const dxp = player.x - c.x, dzp = player.z - c.z, dp = Math.hypot(dxp, dzp);
      c.group.visible = c.alive && dp < SHOW_R || (!c.alive && c.deadT < 4 && dp < SHOW_R);
      if (!c.alive) {                                      // floats belly-up, sinks, comes back later
        c.deadT += dt; c.respawnT -= dt;
        c.group.rotation.z = Math.min(Math.PI, c.deadT * 2); c.group.position.y = SEA - 0.1 - Math.max(0, c.deadT - 2) * 0.5;
        if (c.respawnT <= 0) { c.alive = true; c.hp = HP; c.chasing = false; c.group.rotation.z = 0; const n = c.lake.cells[Math.floor(rnd() * c.lake.cells.length)]; c.x = n.x; c.z = n.z; }
        continue;
      }
      if (dp > SHOW_R + 40) continue;
      c.t += dt; c.biteCd -= dt; c.lungeT -= dt; c.hurtT -= dt;
      // does it notice the player? (he has to be close to the water, or in it)
      c.aimT -= dt;
      if (c.aimT <= 0) {
        c.aimT = 0.25;
        const near = nearestCell(c.lake, player.x, player.z);
        c.playerNear = near;
        const atWater = near.dist < SHORE_R && player.y < SEA + 4;
        if (!c.chasing && dp < AGGRO_R && atWater) c.chasing = true;
        else if (c.chasing && (dp > CALM_R || !atWater) && c.hurtT < -3) c.chasing = false;
        if (c.chasing) c.target = near.cell;
        else if (Math.hypot(c.target.x - c.x, c.target.z - c.z) < 4 || rnd() < 0.03) c.target = c.lake.cells[Math.floor(rnd() * c.lake.cells.length)];
      }
      // steer
      let tx = c.target.x, tz = c.target.z;
      if (c.chasing && c.playerNear && c.playerNear.dist < 2.5) { tx = player.x; tz = player.z; }   // closing in on someone at the shore
      const want = Math.atan2(tx - c.x, tz - c.z);
      c.heading += angDiff(c.heading, want) * Math.min(1, dt * (c.chasing ? 3.2 : 1.4));
      const goal = c.chasing ? 4.4 : 1.2, dist = Math.hypot(tx - c.x, tz - c.z);
      c.speed += ((dist < 1.5 && c.chasing ? 0 : goal) - c.speed) * Math.min(1, dt * 2.5);
      const nx = c.x + Math.sin(c.heading) * c.speed * dt, nz = c.z + Math.cos(c.heading) * c.speed * dt;
      if (wet(nx, nz) && wet(nx + Math.sin(c.heading) * 1.0, nz + Math.cos(c.heading) * 1.0)) { c.x = nx; c.z = nz; }
      else { c.speed *= 0.5; c.heading += dt * 1.6; if (!c.chasing) c.target = c.lake.cells[Math.floor(rnd() * c.lake.cells.length)]; }
      // bite
      if (c.biteCd <= 0 && dp < BITE_R && player.y < SEA + 3.5) {
        c.biteCd = BITE_CD; c.lungeT = 0.35; bites.push({ x: c.x, z: c.z, dmg: BITE_DMG });
      }
      // pose
      const bob = Math.sin(c.t * 1.7) * 0.05;
      const lunge = c.lungeT > 0 ? Math.sin(c.lungeT / 0.35 * Math.PI) * 0.45 : 0;
      c.group.position.set(c.x + Math.sin(c.heading) * lunge, SEA - 0.16 + bob, c.z + Math.cos(c.heading) * lunge);
      c.group.rotation.y = c.heading + (MODEL_FACE || 0);
      c.group.rotation.z = Math.sin(c.t * 1.1) * 0.03;
      if (c.action && dp < ANIM_R) {
        c.action.timeScale = c.chasing ? 1.7 : 0.55 + c.speed * 0.2;
        c.mixer.update(dt);
      }
    }
    return bites;
  }
  return { update, hitBullet, hitMelee, crocs };
}
let MODEL_FACE = 0;
export const setModelFace = v => { MODEL_FACE = v; };
