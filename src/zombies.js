// Zombies: big, slow-looking but dangerous undead that roam Dark Island in packs. They notice the player from far away,
// chase him almost as fast as he walks, and hit hard (the health bar goes down). They can be fought with everything
// the player has (punch / kick, katana, hammer, any gun). Each dead zombie drops a coin.
// Model: "Zombie" by David Glynch (Sketchfab, Standard licence). The GLB was shrunk from 13 MB to 1.3 MB (scripts/zombie/optimize.mjs); same mesh, rig, animation and size.
// The game loads zombie_low.glb (about 14k triangles instead of 108k, scripts/zombie/lod.mjs) so a horde runs on a phone.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const ZOMBIE = {
  scale: 1,                 // 1 = the size of the GLB (about 3.7 m tall - a giant next to the 1.8 m hero)
  hp: 150, dmg: 20,         // a hit takes 20 of the hero's 100 HP
  reach: 3.4, windup: 0.55, atkCd: 1.25,
  sight: 42, lose: 80, wander: 1.3, chase: 7.2,   // metres / metres per second (the hero walks 8, sprints 14)
  radius: 1.1, bodyH: 3.4, headY: 2.7,
  packs: 8, packMin: 4, packMax: 5, packSep: 20,   // 32-40 zombies, all on Dark Island
  maxShown: 18,             // only the nearest ones are drawn (phone frame rate)
  respawn: 100, respawnFar: 45,
  showR: 120, aiR: 150, animR: 70
};

const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(9091);
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const segDist2 = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2;
};

// The zombies live on ONE island only. Flood-fill the land (height > 0.5) from the given spot on a 3 m grid.
// -> { cx, cz, size, inside(x, z) }  (inside = is this point on that island?)
export function findIsland(heightAt, sx, sz) {
  const STEP = 3, LAND = 0.5, key = (i, j) => i * 4096 + j;
  const ci = Math.round(sx / STEP), cj = Math.round(sz / STEP);
  let start = null;
  for (let r = 0; r < 40 && !start; r++) for (let a = -r; a <= r && !start; a++) for (let b = -r; b <= r; b++) {
    if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue;
    if (heightAt((ci + a) * STEP, (cj + b) * STEP) > LAND) { start = [ci + a, cj + b]; break; }
  }
  const cells = new Set(); let sumX = 0, sumZ = 0;
  if (start) {
    const q = [start]; cells.add(key(start[0], start[1]));
    while (q.length && cells.size < 20000) {
      const [i, j] = q.pop(); sumX += i; sumZ += j;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = i + di, nj = j + dj, k = key(ni, nj);
        if (!cells.has(k) && heightAt(ni * STEP, nj * STEP) > LAND) { cells.add(k); q.push([ni, nj]); }
      }
    }
  }
  const n = Math.max(1, cells.size);
  return { cx: sumX / n * STEP, cz: sumZ / n * STEP, size: cells.size, inside: (x, z) => cells.has(key(Math.round(x / STEP), Math.round(z / STEP))) };
}

export async function loadZombieTemplate() {
  const gltf = await new Promise((res, rej) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('./models/zombie_low.glb', res, undefined, rej));
  const tpl = gltf.scene;
  tpl.traverse(o => {
    if (!o.isMesh && !o.isSkinnedMesh) return;
    o.frustumCulled = false;
    const m = o.material;
    o.material = new THREE.MeshLambertMaterial({ map: m.map || null, color: m.map ? 0xffffff : m.color, emissive: 0x10140e, side: THREE.DoubleSide });
  });
  return { tpl, clip: gltf.animations[0] || null, footY: measureFootY(tpl, gltf.animations[0]) };
}

// height of the lowest point of the skinned mesh in the first frame of the animation (the bind pose is not reliable once
// the file is quantised), so the feet can be put on the ground
export function measureFootY(tpl, clip) {
  const mixer = new THREE.AnimationMixer(tpl);
  if (clip) { mixer.clipAction(clip).play(); mixer.setTime(0); }
  tpl.updateMatrixWorld(true);
  let minY = Infinity; const v = new THREE.Vector3();
  tpl.traverse(o => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) { o.applyBoneTransform(i, v.fromBufferAttribute(p, i)); v.applyMatrix4(o.matrixWorld); if (v.y < minY) minY = v.y; }
  });
  mixer.stopAllAction(); mixer.uncacheRoot(tpl);
  return isFinite(minY) ? minY : 0;
}

// env: { groundAt(x,z), sites:[{x,z}], half, avoid:[{x,z,r}], inside(x,z) -> bool (the zombie island), blocked(x,z) -> bool, walk(x,z,dx,dz,y) -> bool }
// cfg: the numbers of ZOMBIE by default; goblins.js passes its own. template.clips ({ idle, walk, run }) switches the
// animation with what the creature is doing; without it the single clip is only speeded up and slowed down.
export function createZombies(scene, template, env, onKill = () => {}, cfg = ZOMBIE) {
  const Z = cfg, S = Z.scale;
  const { tpl, clip, clips, footY } = template;
  const zombies = [];

  const slopeOk = (x, z) => {
    const h = env.groundAt(x, z);
    return h > 2 && Math.abs(env.groundAt(x + 4, z) - h) < 1.4 && Math.abs(env.groundAt(x, z + 4) - h) < 1.4 && Math.abs(env.groundAt(x, z + 4) - env.groundAt(x, z - 4)) < 2.4;
  };
  const free = (x, z) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > env.half - 30 || !slopeOk(x, z)) return false;
    if (env.inside && !env.inside(x, z)) return false;
    if (env.avoid.some(a => Math.hypot(a.x - x, a.z - z) < a.r)) return false;
    return !(env.blocked && env.blocked(x, z));
  };
  function pickHome(far) {   // a random open spot on the island; `far` = a point to stay away from
    const R = env.radius || (env.half - 40), cx = env.cx || 0, cz = env.cz || 0;
    for (let i = 0; i < 600; i++) {
      const x = cx + (rnd() * 2 - 1) * R, z = cz + (rnd() * 2 - 1) * R;
      if (far && Math.hypot(far.x - x, far.z - z) < Z.respawnFar) continue;
      if (free(x, z)) return { x, z };
    }
    return null;
  }

  // health bar above the head (only drawn once the zombie has been hurt)
  function makeBar() {
    const cv = document.createElement('canvas'); cv.width = 64; cv.height = 10;
    const tex = new THREE.CanvasTexture(cv);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    spr.scale.set(Z.barW || 1.8, 0.28, 1); spr.renderOrder = 10; spr.visible = false;
    return { cv, tex, spr, last: -1 };
  }
  function drawBar(b, frac) {
    const q = Math.round(frac * 32); if (q === b.last) return; b.last = q;
    const c = b.cv.getContext('2d');
    c.clearRect(0, 0, 64, 10); c.fillStyle = 'rgba(0,0,0,.75)'; c.fillRect(0, 0, 64, 10);
    c.fillStyle = frac > 0.4 ? '#7bd13a' : '#e63946'; c.fillRect(2, 2, 60 * frac, 6);
    b.tex.needsUpdate = true;
  }

  function spawn(home, i) {
    const root = cloneSkinned(tpl);
    const holder = new THREE.Group(); holder.rotation.order = 'YXZ';
    root.scale.setScalar(S); root.position.y = -footY * S;
    holder.add(root); holder.visible = false; scene.add(holder);
    const mixer = new THREE.AnimationMixer(root);
    let actions = null, action = clip ? mixer.clipAction(clip) : null;
    if (clips) {
      actions = {}; for (const k in clips) actions[k] = mixer.clipAction(clips[k]);
      action = actions.idle || Object.values(actions)[0];
      action.play(); action.time = rnd() * action.getClip().duration;
    } else if (action) { action.play(); action.time = rnd() * clip.duration; }
    const bar = makeBar(); holder.add(bar.spr); bar.spr.position.y = Z.bodyH * S + 0.5;
    const a = rnd() * 6.28, d = 1.5 + rnd() * 4;
    const x = home.x + Math.cos(a) * d, z = home.z + Math.sin(a) * d;
    const zb = { group: holder, mixer, action, actions, cur: action, bar, homeX: home.x, homeZ: home.z, x, z, y: env.groundAt(x, z),
      heading: rnd() * 6.28, speed: 0, hp: Z.hp, alive: true, state: 'wander', t: rnd() * 10, wanderT: rnd() * 3,
      atkCd: 1 + rnd(), atkT: 0, hurtT: 0, deadT: 0, respawnT: 0, lean: 0, lunge: 0, pack: home.pack };
    holder.position.set(zb.x, zb.y, zb.z);
    zombies.push(zb);
    return zb;
  }
  const avoidAll = env.avoid, avoidBase = avoidAll.length;
  for (let p = 0; p < Z.packs; p++) {
    const home = pickHome(null); if (!home) continue;
    const n = Z.packMin + Math.floor(rnd() * (Z.packMax - Z.packMin + 1));
    home.pack = p; avoidAll.push({ x: home.x, z: home.z, r: Z.packSep }); // keep the packs spread out
    for (let i = 0; i < n; i++) spawn(home, i);
  }
  avoidAll.length = avoidBase;

  function alertPack(zb) {
    zb.state = zb.state === 'wander' ? 'chase' : zb.state;
    for (const o of zombies) if (o.alive && o !== zb && o.state === 'wander' && Math.hypot(o.x - zb.x, o.z - zb.z) < 35) o.state = 'chase';
  }

  function damage(zb, amount, fromX, fromZ, head) {
    if (!zb.alive) return null;
    zb.hp -= amount;
    zb.hurtT = Math.max(zb.hurtT, Math.min(0.9, 0.12 + amount / 90));
    if (amount >= 45 && zb.state === 'windup') { zb.state = 'chase'; zb.atkT = 0; zb.atkCd = 0.6; }   // heavy blows break the attack
    if (amount >= 45 && fromX !== undefined) {   // only heavy blows (hammer, axe) knock him back
      const dx = zb.x - fromX, dz = zb.z - fromZ, k = Math.min(1.8, amount / 40);
      tryMove(zb, Math.atan2(dx, dz), k, true);
    }
    alertPack(zb); zb.state = zb.state === 'wander' ? 'chase' : zb.state;
    if (zb.hp > 0) return { hit: true, killed: false, head };
    zb.hp = 0; zb.alive = false; zb.deadT = 0; zb.respawnT = Z.respawn; zb.state = 'dead';
    onKill({ x: zb.x, y: zb.y, z: zb.z });
    return { hit: true, killed: true, head };
  }

  function hitBullet(from, to, amount) {
    let tgt = null, bd = Infinity;
    for (const zb of zombies) {
      if (!zb.alive || !zb.group.visible) continue;
      const d2 = segDist2(zb.x, zb.z, from.x, from.z, to.x, to.z), vy = (from.y + to.y) / 2 - zb.y;
      if (d2 < Z.radius * Z.radius * S * S && vy > 0 && vy < Z.bodyH * S && d2 < bd) { tgt = zb; bd = d2; }
    }
    if (!tgt) return null;
    const head = (from.y + to.y) / 2 - tgt.y > Z.headY * S;
    return damage(tgt, head ? amount * 1.5 : amount, from.x, from.z, head);
  }
  function hitMelee(px, pz, face, range, amount) {
    const fx = Math.sin(face), fz = Math.cos(face);
    let tgt = null, nd = Infinity;
    for (const zb of zombies) {
      if (!zb.alive || !zb.group.visible) continue;
      const dx = zb.x - px, dz = zb.z - pz, d = Math.hypot(dx, dz);
      if (d > range + Z.radius * S + 0.6) continue;
      if (d > 1.8 && (dx * fx + dz * fz) / d < 0.1) continue;   // has to be in front (unless right on top of him)
      if (d < nd) { tgt = zb; nd = d; }
    }
    return tgt ? damage(tgt, amount, px, pz, false) : null;
  }

  function reachable(zb, x, z) {
    if (Math.max(Math.abs(x), Math.abs(z)) > env.half - 12) return false;
    if (env.groundAt(x, z) < 0.5) return false;
    if (env.inside && !env.inside(x, z)) return false;   // never leaves the island
    if (env.blocked && env.blocked(x, z)) return false;
    const dx = x - zb.x, dz = z - zb.z, d = Math.hypot(dx, dz) || 1;
    return env.walk ? env.walk(zb.x, zb.z, dx / d, dz / d, zb.y) : true;
  }
  function tryMove(zb, heading, dist, force) {
    for (const off of force ? [0] : [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6]) {   // slide around obstacles
      const h = heading + off, x = zb.x + Math.sin(h) * dist, z = zb.z + Math.cos(h) * dist;
      if (!reachable(zb, x, z)) continue;
      zb.x = x; zb.z = z; zb.y = env.groundAt(x, z);
      return h;
    }
    return null;
  }

  const hits = [];
  // player: { x, y, z }. active = false while the player is somewhere the zombies cannot reach (inside a temple, a cave ...)
  function update(dt, player, camera, active = true) {
    hits.length = 0;
    for (const zb of zombies) {
      const dxp = player.x - zb.x, dzp = player.z - zb.z, dp = Math.hypot(dxp, dzp);
      const near = dp < Z.showR;
      zb.group.visible = near && (zb.alive || zb.deadT < 6);
      if (!zb.alive) {
        zb.deadT += dt; zb.respawnT -= dt;
        zb.lean = Math.min(1.45, zb.deadT * 2.6);                      // falls on his back
        zb.group.rotation.x = -zb.lean;
        zb.group.position.y = zb.y - Math.max(0, zb.deadT - 4) * 0.5;  // then sinks
        zb.bar.spr.visible = false;
        if (zb.respawnT <= 0 && active) {
          const h = pickHome(player);
          if (h) { zb.alive = true; zb.hp = Z.hp; zb.state = 'wander'; zb.homeX = h.x; zb.homeZ = h.z; zb.x = h.x; zb.z = h.z; zb.y = env.groundAt(h.x, h.z);
            zb.group.rotation.x = 0; zb.lean = 0; zb.bar.last = -1; zb.group.position.set(zb.x, zb.y, zb.z); }
          else zb.respawnT = 10;
        }
        continue;
      }
      if (dp > Z.aiR) { if (zb.state !== 'wander') { zb.state = 'wander'; zb.atkT = 0; zb.speed = 0; } continue; }   // far away: forget the player
      zb.t += dt; zb.atkCd -= dt; zb.hurtT -= dt;
      const dy = Math.abs(player.y - zb.y);
      const reachableP = active && dy < 6;      // an eagle high in the sky is out of reach
      // notice / lose the player
      if (zb.state === 'wander' && reachableP && dp < Z.sight) { zb.state = 'chase'; alertPack(zb); }
      else if ((zb.state === 'chase' || zb.state === 'windup') && (!reachableP || dp > Z.lose)) { zb.state = 'wander'; zb.atkT = 0; }

      let want = zb.heading, goal = 0;
      if (zb.hurtT > 0) { goal = 0; }
      else if (zb.state === 'wander') {
        zb.wanderT -= dt;
        if (zb.wanderT <= 0) { zb.wanderT = 3 + rnd() * 5; zb.wanderH = rnd() < 0.35 ? Math.atan2(zb.homeX - zb.x, zb.homeZ - zb.z) : rnd() * 6.28; zb.wanderGo = rnd() < 0.7; }
        want = zb.wanderH ?? zb.heading; goal = zb.wanderGo ? Z.wander : 0;
      } else if (zb.state === 'chase') {
        want = Math.atan2(dxp, dzp); goal = Z.chase;
        if (dp < Z.reach - 0.8) goal = 0;     // close enough: stop and hit
        if (dp < Z.reach - 0.4 && zb.atkCd <= 0 && dy < 3) { zb.state = 'windup'; zb.atkT = Z.windup; }
      } else if (zb.state === 'windup') {
        want = Math.atan2(dxp, dzp); goal = 0;
        if (zb.hurtT <= 0) zb.atkT -= dt;
        if (zb.atkT <= 0) {
          zb.state = 'chase'; zb.atkCd = Z.atkCd;
          if (dp < Z.reach + 0.5 && dy < 3.2) hits.push({ x: zb.x, z: zb.z, dmg: Z.dmg, zb });
        }
      }
      zb.heading += angDiff(zb.heading, want) * Math.min(1, dt * (zb.state === 'wander' ? 1.5 : 6));
      zb.speed += (goal - zb.speed) * Math.min(1, dt * 4);
      if (zb.speed > 0.05) {
        const ok = tryMove(zb, zb.heading, zb.speed * dt);
        if (ok === null) { zb.speed *= 0.5; if (zb.state === 'wander') zb.wanderT = 0; }
      }
      zb.lunge = zb.state === 'windup' ? Math.min(1, zb.lunge + dt * 4) : Math.max(0, zb.lunge - dt * 5);
    }
    // keep the pack from standing inside each other
    for (let i = 0; i < zombies.length; i++) {
      const a = zombies[i]; if (!a.alive || !a.group.visible) continue;
      for (let j = i + 1; j < zombies.length; j++) {
        const b = zombies[j]; if (!b.alive || !b.group.visible) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = Z.sep || 2.2 * S;
        if (d < min && d > 0.001) { const k = (min - d) * 0.5 * Math.min(1, dt * 6) / d; const ax = a.x - dx * k, az = a.z - dz * k, bx = b.x + dx * k, bz = b.z + dz * k;
          if (reachable(a, ax, az)) { a.x = ax; a.z = az; a.y = env.groundAt(ax, az); }
          if (reachable(b, bx, bz)) { b.x = bx; b.z = bz; b.y = env.groundAt(bx, bz); } }
      }
    }
    // draw only the nearest maxShown of them
    const shown = zombies.filter(z => z.group.visible);
    if (shown.length > Z.maxShown) {
      shown.sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z));
      for (let i = Z.maxShown; i < shown.length; i++) shown[i].group.visible = false;
    }
    // pose + animation
    for (const zb of zombies) {
      if (!zb.alive || !zb.group.visible) continue;
      const dp = Math.hypot(player.x - zb.x, player.z - zb.z);
      const lean = zb.lunge * 0.5 + (zb.state === 'chase' ? 0.12 : 0);
      zb.group.position.set(zb.x + Math.sin(zb.heading) * zb.lunge * 0.5, zb.y, zb.z + Math.cos(zb.heading) * zb.lunge * 0.5);
      zb.group.rotation.y = zb.heading;
      zb.group.rotation.x = lean;
      if (zb.actions && dp < Z.animR) {   // idle / walk / run clips (goblins)
        const want = zb.state === 'chase' ? 'run' : zb.state === 'windup' ? 'idle' : zb.speed > 0.4 ? 'walk' : 'idle';
        const next = zb.actions[want] || zb.cur;
        if (next !== zb.cur) { next.reset().fadeIn(0.2).play(); zb.cur.fadeOut(0.2); zb.cur = next; }
        zb.cur.timeScale = zb.hurtT > 0 ? 0.15 : zb.state === 'windup' ? 3 : want === 'run' ? 1.15 : want === 'walk' ? 0.7 + zb.speed * 0.12 : 1;
        zb.mixer.update(dt);
      } else if (zb.action && !zb.actions && dp < Z.animR) {
        zb.action.timeScale = zb.hurtT > 0 ? 0.15 : zb.state === 'chase' ? 1.9 : zb.state === 'windup' ? 0.4 : 0.5 + zb.speed * 0.3;
        zb.mixer.update(dt);
      }
      // health bar
      const hurt = zb.hp < Z.hp;
      zb.bar.spr.visible = hurt && dp < 45;
      if (zb.bar.spr.visible) drawBar(zb.bar, zb.hp / Z.hp);
    }
    return hits;
  }

  // everybody forgets the player (after he was knocked out and woke up somewhere else)
  function calmAll() { for (const zb of zombies) if (zb.alive) { zb.state = 'wander'; zb.atkT = 0; zb.speed = 0; } }
  function nearest(x, z) { let best = Infinity; for (const zb of zombies) if (zb.alive) best = Math.min(best, Math.hypot(zb.x - x, zb.z - z)); return best; }

  return { update, hitBullet, hitMelee, calmAll, nearest, zombies };
}

// load the model and spawn the packs
export async function addZombies(scene, env, onKill) {
  return createZombies(scene, await loadZombieTemplate(), env, onKill);
}
