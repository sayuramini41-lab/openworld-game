// Deer roam the grassy regions, flee from the player and can be hunted with any weapon.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { REGIONS, HALF, biomeAt, heightAt, findSpawn } from './world.js';
import { canWalk, BLEND_R, TEMPLE_BLOCK_R } from './sites.js';

const MODEL_HEIGHT = 1.7; // target deer height in game-world meters
const HERDS = 5;
const SHOW_R = 110, ACTIVE_R = 145;
const FLEE_R = 18, FLEE_R_SPRINT = 24, CALM_R = 34;
const HOME_R = 26;
const HABITATS = ['plains', 'forest', 'jungle'];
const BODY_RADIUS = 0.78;

export async function loadDeerTemplate() {
  const gltf = await new Promise((resolve, reject) =>
    new GLTFLoader().load('./models/deer.glb', resolve, undefined, reject)
  );
  const root = gltf.scene;
  root.traverse(object => {
    if (!object.isMesh && !object.isSkinnedMesh) return;
    object.frustumCulled = false;
    const material = object.material;
    object.material = new THREE.MeshLambertMaterial({
      map: material.map || null,
      color: material.map ? 0xffffff : material.color,
      emissive: 0x101010,
      side: THREE.DoubleSide
    });
  });

  // Center the supplied model over its feet so it sits correctly on uneven ground.
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const scale = MODEL_HEIGHT / Math.max(size.y, 0.001);
  root.scale.setScalar(scale);
  root.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
  return root;
}

const seededRandom = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function pickHerds(groundAt, sites) {
  const random = seededRandom(29173);
  const valid = (x, z) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 30) return false;
    if (heightAt(x, z) < 1.5) return false;
    if (sites.some(site => Math.hypot(site.x - x, site.z - z) < BLEND_R + 8)) return false;
    const y = groundAt(x, z);
    return [[6, 0], [-6, 0], [0, 6], [0, -6]]
      .every(([dx, dz]) => Math.abs(groundAt(x + dx, z + dz) - y) < 2);
  };

  const homes = [];
  const spawn = findSpawn();
  for (let attempt = 0; attempt < 500 && homes.length < 1; attempt++) {
    const angle = random() * Math.PI * 2;
    const distance = 24 + random() * 24;
    const x = spawn.x + Math.cos(angle) * distance;
    const z = spawn.z + Math.sin(angle) * distance;
    if (valid(x, z) && HABITATS.includes(REGIONS[biomeAt(x, z)].id)) homes.push({ x, z });
  }

  const regions = REGIONS.filter(region => HABITATS.includes(region.id));
  for (let attempt = 0; attempt < 7000 && homes.length < HERDS; attempt++) {
    const region = regions[Math.floor(random() * regions.length)];
    const x = region.cx + (random() * 2 - 1) * region.R;
    const z = region.cz + (random() * 2 - 1) * region.R;
    if (REGIONS[biomeAt(x, z)].id !== region.id || !valid(x, z)) continue;
    if (homes.some(home => Math.hypot(home.x - x, home.z - z) < 65)) continue;
    homes.push({ x, z });
  }
  return homes;
}

function segmentDistanceSquared(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const lengthSquared = dx * dx + dz * dz;
  const t = lengthSquared > 0
    ? THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / lengthSquared, 0, 1)
    : 0;
  const x = ax + dx * t, z = az + dz * t;
  return (px - x) ** 2 + (pz - z) ** 2;
}

export function spawnDeer(scene, template, env, onKill = () => {}) {
  const { groundAt, sites } = env;
  const random = seededRandom(67291);
  const deer = [];
  const homes = pickHerds(groundAt, sites);

  for (const home of homes) {
    const count = random() < 0.55 ? 2 : 1;
    for (let index = 0; index < count; index++) {
      const angle = random() * Math.PI * 2;
      const distance = random() * 5;
      const x = home.x + Math.cos(angle) * distance;
      const z = home.z + Math.sin(angle) * distance;
      const group = new THREE.Group();
      const model = template.clone(true);
      group.add(model);
      scene.add(group);

      const animal = {
        group, x, z, y: groundAt(x, z),
        homeX: home.x, homeZ: home.z,
        heading: random() * Math.PI * 2,
        wanderT: random() * 3,
        time: random() * 8,
        health: 50,
        fleeing: false,
        alive: true
      };
      group.position.set(x, animal.y, z);
      group.rotation.y = animal.heading;
      deer.push(animal);
    }
  }

  function reachable(animal, x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 12) return false;
    if (groundAt(x, z) < 0.5) return false;
    if (sites.some(site => Math.hypot(site.x - x, site.z - z) < TEMPLE_BLOCK_R + 4)) return false;
    const dx = x - animal.x, dz = z - animal.z, distance = Math.hypot(dx, dz) || 1;
    return canWalk(groundAt, sites, animal.x, animal.z, dx / distance, dz / distance, animal.y);
  }

  function tryMove(animal, heading, distance) {
    const x = animal.x + Math.sin(heading) * distance;
    const z = animal.z + Math.cos(heading) * distance;
    if (!reachable(animal, x, z)) return false;
    animal.x = x;
    animal.z = z;
    animal.y = groundAt(x, z);
    animal.heading = heading;
    return true;
  }

  function damage(animal, amount, playerX, playerZ) {
    if (!animal.alive) return null;
    animal.health -= Math.max(0, amount || 0);
    animal.fleeing = true;
    animal.wanderT = 0;
    animal.heading = Math.atan2(animal.x - playerX, animal.z - playerZ);
    if (animal.health > 0) return { hit: true, killed: false };

    animal.alive = false;
    scene.remove(animal.group);
    onKill({ x: animal.x, y: animal.y, z: animal.z });
    return { hit: true, killed: true };
  }

  function hitBullet(from, to, amount, playerX, playerZ) {
    let target = null, targetDistance = Infinity;
    for (const animal of deer) {
      if (!animal.alive) continue;
      const horizontal = segmentDistanceSquared(animal.x, animal.z, from.x, from.z, to.x, to.z);
      const vertical = Math.abs((from.y + to.y) * 0.5 - (animal.y + 0.9));
      if (horizontal <= BODY_RADIUS ** 2 && vertical <= 0.85 && horizontal < targetDistance) {
        target = animal;
        targetDistance = horizontal;
      }
    }
    return target ? damage(target, amount, playerX, playerZ) : null;
  }

  function hitMelee(playerX, playerZ, face, range, amount) {
    const fx = Math.sin(face), fz = Math.cos(face);
    let target = null, nearest = Infinity;
    for (const animal of deer) {
      if (!animal.alive) continue;
      const dx = animal.x - playerX, dz = animal.z - playerZ;
      const distance = Math.hypot(dx, dz);
      if (distance > range + BODY_RADIUS || distance < 0.1) continue;
      if ((dx * fx + dz * fz) / distance < 0.2) continue;
      if (distance < nearest) { target = animal; nearest = distance; }
    }
    return target ? damage(target, amount, playerX, playerZ) : null;
  }

  function update(dt, player, sprint = false) {
    for (const animal of deer) {
      if (!animal.alive) continue;
      const distance = Math.hypot(animal.x - player.x, animal.z - player.z);
      animal.group.visible = distance < SHOW_R;
      if (distance > ACTIVE_R) continue;
      animal.time += dt;

      if (!animal.fleeing && distance < (sprint ? FLEE_R_SPRINT : FLEE_R)) {
        animal.fleeing = true;
        animal.wanderT = 0;
      } else if (animal.fleeing && distance > CALM_R) {
        animal.fleeing = false;
        animal.wanderT = 1 + random() * 2;
      }

      let speed;
      if (animal.fleeing) {
        animal.heading = Math.atan2(animal.x - player.x, animal.z - player.z);
        speed = 16.0;
      } else {
        animal.wanderT -= dt;
        if (animal.wanderT <= 0) {
          const farFromHome = Math.hypot(animal.x - animal.homeX, animal.z - animal.homeZ) > HOME_R;
          animal.heading = farFromHome
            ? Math.atan2(animal.homeX - animal.x, animal.homeZ - animal.z)
            : random() * Math.PI * 2;
          animal.wanderT = 2 + random() * 4;
        }
        speed = 1.1;
      }

      const step = speed * dt;
      let moved = false;
      const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.5, -1.5];
      for (const offset of offsets) {
        const heading = animal.heading + offset;
        if (tryMove(animal, heading, step)) { moved = true; break; }
      }
      if (!moved) {
        animal.wanderT = 0;
        if (animal.fleeing) animal.heading += Math.PI * (0.65 + random() * 0.7);
      }

      // The model is a static mesh (no skeleton), so fake a gallop / graze with body motion.
      const gait = animal.time * 11;
      const bob = animal.fleeing ? Math.abs(Math.sin(gait)) * 0.16 : Math.sin(animal.time * 2.2) * 0.025;
      animal.group.position.set(animal.x, animal.y + bob, animal.z);
      animal.group.rotation.y = animal.heading;
      const body = animal.group.children[0];
      if (body) {
        body.rotation.x = animal.fleeing ? Math.sin(gait) * 0.12 - 0.05 : Math.sin(animal.time * 1.4) * 0.02;
        body.rotation.z = animal.fleeing ? Math.sin(gait * 0.5) * 0.07 : 0;
      }
    }
  }

  return { update, hitBullet, hitMelee, deer };
}

export async function addDeer(scene, env, onKill) {
  return spawnDeer(scene, await loadDeerTemplate(), env, onKill);
}
