// Emberpeak boss arena: the Sith Temple (public/models/sith_temple.glb) on the volcano island, Thor the Fire Titan (thor.js)
// standing guard in front of it with the Blades of Exile, and a goblin warband (goblins.js) roaming round it.
// Everything is put together here so that main.js only has to call update() / hitMelee() / hitBullet() like it does for zombies.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { emberSite, EMBER_SCALE, EMBER_BLOCK_R } from './sites.js';
import { loadGoblinTemplate, createGoblins } from './goblins.js';
import { addTitan, TITAN } from './thor.js';

export const WARBAND_R = 70;   // the goblins stay within this distance of the temple

const segDist2 = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2;
};

// env: { groundAt, half, avoid:[{x,z,r}], walk(x,z,dx,dz,y) }   cb: { onGoblinKill(pos), onTitanKill(pos) }
export async function addEmberpeak(scene, env, cb = {}) {
  const site = emberSite();

  // ---- the temple ----
  const gltf = await new GLTFLoader().loadAsync('./models/sith_temple.glb');
  const temple = gltf.scene;
  temple.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: new THREE.Color(1.35, 1.25, 1.2), emissive: m.emissiveMap ? 0xffffff : 0x000000, emissiveMap: m.emissiveMap || null, side: THREE.DoubleSide });
    o.frustumCulled = false;
  });
  temple.updateMatrixWorld(true);
  const tb = new THREE.Box3().setFromObject(temple);
  const holder = new THREE.Group();
  holder.add(temple);
  holder.scale.setScalar(EMBER_SCALE);
  holder.position.set(site.x, site.h - tb.min.y * EMBER_SCALE - 0.4, site.z);   // the base sinks a little into the pad
  scene.add(holder);

  // ---- Thor, in front of the temple (south side) ----
  const post = { x: site.x, z: site.z + EMBER_BLOCK_R + 8 };
  const canStand = (x, z) => Math.hypot(x - site.x, z - site.z) > EMBER_BLOCK_R + TITAN.radius + 0.5 && env.groundAt(x, z) > 1 && Math.abs(env.groundAt(x, z) - site.h) < 7;
  const titan = await addTitan(scene, { groundAt: env.groundAt, canStand, post });
  titan.fighting = false;

  // ---- the goblin warband ----
  const goblinEnv = {
    groundAt: env.groundAt, half: env.half, cx: site.x, cz: site.z, radius: WARBAND_R,
    inside: (x, z) => Math.hypot(x - site.x, z - site.z) < WARBAND_R,
    avoid: [{ x: site.x, z: site.z, r: EMBER_BLOCK_R + 4 }, { x: post.x, z: post.z, r: 8 }, ...(env.avoid || [])],
    blocked: (x, z) => Math.hypot(x - site.x, z - site.z) < EMBER_BLOCK_R + 1.5,
    walk: env.walk
  };
  const goblins = createGoblins(scene, await loadGoblinTemplate(), goblinEnv, pos => cb.onGoblinKill && cb.onGoblinKill(pos));

  let titanDead = false;
  const killed = () => { if (!titanDead) { titanDead = true; cb.onTitanKill && cb.onTitanKill({ x: titan.x, y: titan.y, z: titan.z }); } };

  const E = {
    site, titan, goblins, temple: holder,
    // every living target close to the arena (for the lion's pounce / aim assist)
    enemies() { return [...goblins.zombies, ...(titan.ready && titan.alive ? [titan] : [])]; },
    hitMelee(px, pz, face, range, dmg, move) {
      if (titan.ready && titan.alive && titan.inReach(px, pz, range)) {
        const dx = titan.x - px, dz = titan.z - pz, d = Math.hypot(dx, dz) || 1;
        if (d - titan.radius < 1.8 || (dx * Math.sin(face) + dz * Math.cos(face)) / d > 0.1) {
          const res = titan.hurt(dmg, move || {}, px, pz);
          if (res) { if (res.killed) killed(); return { hit: true, killed: res.killed, boss: true }; }
        }
      }
      const g = goblins.hitMelee(px, pz, face, range, dmg);
      return g ? { ...g, boss: false } : null;
    },
    hitBullet(from, to, dmg) {
      if (titan.ready && titan.alive) {
        const my = (from.y + to.y) / 2 - titan.y;
        if (my > 0 && my < titan.height && segDist2(titan.x, titan.z, from.x, from.z, to.x, to.z) < (titan.radius + 0.25) ** 2) {
          const head = my > titan.height * 0.82, res = titan.hurt(head ? dmg * 1.5 : dmg, {}, from.x, from.z);
          if (res) { if (res.killed) killed(); return { hit: true, killed: res.killed, head, boss: true }; }
        }
      }
      const g = goblins.hitBullet(from, to, dmg);
      return g ? { ...g, boss: false } : null;
    },
    // player: { x, y, z }; active = false while the player is inside a temple / cave or fading. -> hits on the player
    update(dt, player, camera, active = true) {
      const hits = [];
      for (const h of goblins.update(dt, player, camera, active)) hits.push({ x: h.x, z: h.z, dmg: h.dmg, src: 'goblin', label: 'GOBLIN HIT!' });
      if (active) {
        titan.collide(player);
        const r = titan.update(dt, player);
        if (r.hit && Math.abs(player.y - titan.y) < 3.2) hits.push({ x: titan.x, z: titan.z, dmg: r.hit.dmg, src: 'titan', label: r.hit.name + '!' });
        if (!titan.alive) killed();
      } else if (titan.aggro && titan.alive) titan.reset(2);
      titan.fighting = titan.ready && titan.alive && titan.aggro && active;
      return hits;
    },
    nearest(x, z) { return Math.min(goblins.nearest(x, z), titan.alive ? Math.hypot(titan.x - x, titan.z - z) - 20 : Infinity); },
    calmAll() { goblins.calmAll(); titan.reset(3); }
  };
  return E;
}
