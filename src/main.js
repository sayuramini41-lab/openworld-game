import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WORLD, HALF, REGIONS, sample, heightAt, findSpawn, scatter, DARK, isDark } from './world.js';
import { useRealPalms, addPineClumps, useRealTrees } from './models.js';
import { loadHero } from './character.js';
import { addCoop } from './coop.js';
import { FLAG } from './netState.js';
import { createWardrobe, OUTFITS } from './clothes.js';
import { templeSites, flatten, canWalk, TEMPLE_BLOCK_R, BLEND_R, FLAT_R, emberSite, EMBER_BLOCK_R, EMBER_BLEND_R, EMBER_FLAT_R } from './sites.js';
import { addEmberpeak } from './emberpeak.js';
import { templeSurface, BLOCKED } from './templeWalk.js';
import { addTemples } from './temples.js';
import { SUMMIT, SUMMIT_BLEND_R, SUMMIT_FLAT_R } from './summit.js';
import { WEAPONS, PISTOL, makeWeapon, holdWeapon } from './weapons.js';
import { addRabbits } from './rabbits.js';
import { addDeer } from './deer.js';
import { addElephants } from './elephants.js';
import { addWaterfall, planWaterfall, carvePool, fallTint } from './waterfall.js';
import { addClouds } from './clouds.js';
import { loadEagle } from './eagle.js';
import { addSanctum, SANCT, SANCT_IN, GATE_OUT } from './sanctum.js';
import { addCave, CAVE, CAVE_IN } from './cave.js';
import { addCrocs, findCrocLakes } from './crocs.js';
import { addZombies } from './zombies.js';
import { addDarkIsland } from './darkIsland.js';
import { addSkyIsland } from './skyIsland.js';
import { SKY_ISLE, skyHeight, skyFloorAt, inSkyRock, skyCanStep } from './skyFloor.js';
import { stickDir, pickMove, pickKickTechnique, KickSequence, GRAB_AND_KICK, STICK_DEAD, Striker, Combo } from './combat.js';
import { addGuard } from './guard.js';
import { SwordCombo, SWORD_TECHNIQUES, swordPose, lungeSpeed } from './swordCombat.js';
import { createSlashTrail } from './slashTrail.js';
import { AdaptiveRes, MODES } from './quality.js';
import { addFlora } from './flowers.js';
import { loadLion, LION } from './lion.js';
import { createRpg, createStamina } from './rpg.js';
import { addHeroPanel } from './heroPanel.js';
import { listSaves, addSave, deleteSave, nextName } from './saves.js';
import { createAudio } from './audio.js';

// ---------- Renderer / Scene ----------
const SKY = 0x87ceeb;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 60, 260);

const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 330);

const renderer = new THREE.WebGLRenderer({ antialias: false });
// graphics quality: AUTO lowers the 3D resolution only while the frame rate is low (see quality.js); HIGH / LOW pin it. Saved on the phone.
let gfxSaved = 'auto'; try { gfxSaved = localStorage.getItem('gfx') || 'auto'; } catch (e) {}
const gfx = new AdaptiveRes(devicePixelRatio, gfxSaved);
renderer.setPixelRatio(gfx.ratio);
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const clouds = addClouds(scene);
const hemi = new THREE.HemisphereLight(0xffffff, 0x446644, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(60, 100, 30);
scene.add(sun);

// ---------- Terrain ----------
const SEG = 200;
const SITES = templeSites();
const WF_PLAN = planWaterfall(heightAt);   // stream + pool, planned before the terrain so the pool basin can be carved
const terrainGeo = new THREE.PlaneGeometry(WORLD, WORLD, SEG, SEG);
terrainGeo.rotateX(-Math.PI / 2);
{
  const pos = terrainGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const o = { h: 0, biome: 0, r: 0, g: 0, b: 0 };
  for (let i = 0; i < pos.count; i++) {
    sample(pos.getX(i), pos.getZ(i), o, true);
    const y = carvePool(WF_PLAN, pos.getX(i), pos.getZ(i), flatten(SITES, pos.getX(i), pos.getZ(i), o.h));
    pos.setY(i, y);
    const sand = o.h < 0.4 && y > 0.4; // sandbar raised out of the sea
    colors[i * 3] = sand ? 0.9 : o.r; colors[i * 3 + 1] = sand ? 0.82 : o.g; colors[i * 3 + 2] = sand ? 0.56 : o.b;
    const tint = fallTint(WF_PLAN, pos.getX(i), pos.getZ(i), y);   // dark gravel / mossy cliff round the waterfall
    if (tint) for (let c = 0; c < 3; c++) colors[i * 3 + c] += (tint[c] - colors[i * 3 + c]) * tint[3];
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
}
scene.add(new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ vertexColors: true })));

// Exact height of the *rendered* terrain triangles (heightAt() is the smooth function, the mesh is
// piecewise linear, so using it made feet sink / float on slopes).
const CELL = WORLD / SEG, GX = SEG + 1, TPOS = terrainGeo.attributes.position;
function groundAt(x, z) {
  const fx = Math.min(SEG - 1e-4, Math.max(0, (x + HALF) / CELL)), fz = Math.min(SEG - 1e-4, Math.max(0, (z + HALF) / CELL));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const ha = TPOS.getY(iz * GX + ix), hb = TPOS.getY((iz + 1) * GX + ix);
  const hc = TPOS.getY((iz + 1) * GX + ix + 1), hd = TPOS.getY(iz * GX + ix + 1);
  return tx + tz <= 1 ? ha + (hd - ha) * tx + (hb - ha) * tz : hc + (hb - hc) * (1 - tx) + (hd - hc) * (1 - tz);
}

// height the player stands on: the terrain, or a temple stair / courtyard floor when it is within step reach
function floorAt(x, z, py) {
  const sky = skyFloorAt(x, z, py);
  if (sky !== null) return sky;
  const g = groundAt(x, z), t = templeSurface(SITES, x, z);
  return t !== null && t !== BLOCKED && t > g && t <= py + 0.6 ? t : g;
}

const water = new THREE.Mesh(
  new THREE.PlaneGeometry(WORLD * 4, WORLD * 4).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: 0x3aa0d0, transparent: true, opacity: 0.6 })
);
water.position.y = 0;
scene.add(water);

// ---------- Vegetation / rocks (instanced) ----------
const wf = addWaterfall(scene, groundAt, WF_PLAN);   // the waterfall (Heartland hill)
const T = scatter();
// sit every tree / rock exactly on the rendered ground
// no trees or rocks growing through a temple
for (const k in T) T[k] = T[k].filter(t => !SITES.some(s => Math.hypot(t.x - s.x, t.z - s.z) < BLEND_R - 6) && Math.hypot(t.x - SUMMIT.x, t.z - SUMMIT.z) > SUMMIT_BLEND_R && Math.hypot(t.x - emberSite().x, t.z - emberSite().z) > EMBER_BLEND_R - 6 && !wf.near(t.x, t.z, 4));
for (const k in T) T[k].forEach(t => { t.y = groundAt(t.x, t.z); });
const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();

function inst(list, parts, opts = {}) {
  const meshes = parts.map(p => new THREE.InstancedMesh(
    p.geo, new THREE.MeshLambertMaterial({ color: p.color ?? 0xffffff }), Math.max(1, list.length)));
  list.forEach((t, i) => {
    const lean = (opts.lean || 0) * (Math.sin(i * 12.9898) * 0.5);
    E.set(lean, t.rot, lean * 0.7, 'YXZ');
    Q.setFromEuler(E);
    P.set(t.x, t.y + (opts.yoff || 0) * t.s, t.z);
    S.set(t.s * (opts.sx || 1), t.s * (opts.sy || 1), t.s * (opts.sz || 1));
    Mx.compose(P, Q, S);
    meshes.forEach((m, pi) => {
      m.setMatrixAt(i, Mx);
      if (parts[pi].perInstance) m.setColorAt(i, C.setHex(t.col));
    });
  });
  meshes.forEach(m => {
    m.count = list.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    scene.add(m);
  });
  return meshes;
}

const pineMeshes = inst(T.pine, [
  { geo: new THREE.CylinderGeometry(0.25, 0.35, 2, 5).translate(0, 1, 0), color: 0x6b4423 },
  { geo: new THREE.ConeGeometry(1.6, 4, 6).translate(0, 4, 0), perInstance: true }
]);
const palmMeshes = inst(T.palm, [
  { geo: new THREE.CylinderGeometry(0.16, 0.26, 5, 5).translate(0, 2.5, 0), color: 0x8a6a3c },
  { geo: new THREE.SphereGeometry(1, 6, 4).scale(2.6, 0.7, 2.6).translate(0, 5.3, 0), perInstance: true }
], { lean: 0.5 });
// real 3D models (optimized GLB); if loading fails the low-poly shapes stay
useRealPalms(scene, T.palm, palmMeshes).catch(e => console.warn('palm model failed', e));
addPineClumps(scene, 10, SITES).catch(e => console.warn('pine model failed', e));
// real mango/jasmine tree replaces the cone trees near the player (LOD)
// flowers and magnolia trees all over the land (not on temple pads, the summit or the waterfall)
const flora = addFlora(scene, groundAt, (x, z, r) => !SITES.some(s => Math.hypot(x - s.x, z - s.z) < FLAT_R + r) && Math.hypot(x - SUMMIT.x, z - SUMMIT.z) > SUMMIT_FLAT_R + r && Math.hypot(x - emberSite().x, z - emberSite().z) > EMBER_FLAT_R + r && !wf.near(x, z, r + 2));
let treeLOD = null;
useRealTrees(scene, T.pine, pineMeshes).then(fn => { fn.warm(renderer, camera, () => { treeLOD = fn; treeLOD(player.x, player.z, true); }); }).catch(e => console.warn('tree model failed', e));
inst(T.cactus, [
  { geo: new THREE.CylinderGeometry(0.35, 0.4, 3.2, 6).translate(0, 1.6, 0), perInstance: true },
  { geo: new THREE.CylinderGeometry(0.18, 0.2, 1.4, 5).translate(0.65, 2.0, 0), perInstance: true },
  { geo: new THREE.CylinderGeometry(0.18, 0.18, 0.7, 5).rotateZ(Math.PI / 2).translate(0.35, 1.5, 0), perInstance: true }
]);
inst(T.dead, [
  { geo: new THREE.CylinderGeometry(0.12, 0.3, 3.4, 5).translate(0, 1.7, 0), perInstance: true },
  { geo: new THREE.CylinderGeometry(0.05, 0.1, 1.5, 4).rotateZ(-1.0).translate(0.55, 2.7, 0), perInstance: true }
], { lean: 0.6 });
const rockMesh = inst(T.rock, [
  { geo: new THREE.IcosahedronGeometry(1, 0).scale(1, 0.7, 1), perInstance: true }
], { yoff: 0.2 })[0];

const darkIsland = addDarkIsland(scene, groundAt, { hemi, sun, water, sky: SKY });

addSkyIsland(scene).catch(e => console.warn('sky island model failed', e));
const onSkyIsland = () => player.y > SKY_ISLE.y - 20 && skyHeight(player.x, player.z) !== null;

// ---------- Character (low-poly, faces +Z) ----------
function box(w, h, d, color) {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
}
function limb(w, h, d, color, px, py) {
  const g = new THREE.Group();
  g.position.set(px, py, 0);
  const mesh = box(w, h, d, color);
  mesh.position.y = -h / 2;
  g.add(mesh);
  return g;
}
const hero = new THREE.Group();
const torso = box(0.7, 0.8, 0.4, 0x2fae3a); torso.position.y = 1.2; hero.add(torso);
const head = box(0.42, 0.42, 0.42, 0xe0b090); head.position.y = 1.83; hero.add(head);
const legL = limb(0.3, 0.8, 0.34, 0xb5b5a5, -0.18, 0.8);
const legR = limb(0.3, 0.8, 0.34, 0xb5b5a5, 0.18, 0.8);
const armL = limb(0.22, 0.7, 0.24, 0x2fae3a, -0.47, 1.58);
const armR = limb(0.22, 0.7, 0.24, 0x2fae3a, 0.47, 1.58);
const gun = box(0.1, 0.14, 0.5, 0x222222); gun.position.set(0, -0.62, 0.28); armR.add(gun);
hero.add(legL, legR, armL, armR);
scene.add(hero);
// animated 3D character (falls back to the box hero if the model can't load)
let rig = null;
// The box hero is hidden until we know the real model failed, so the player never sees a blocky stand-in swap to the
// real character a few seconds later. PLAY waits ("LOADING...") until the model is ready (or has failed).
const boxParts = [torso, head, legL, legR, armL, armR];
boxParts.forEach(m => (m.visible = false));
let heroReady = false;
const playBtn = document.getElementById('home-play');
if (playBtn) playBtn.textContent = 'LOADING...';
const heroDone = () => { heroReady = true; if (playBtn) playBtn.textContent = 'PLAY'; };
let wardrobe = null;
loadHero(hero).then(async r => {
  rig = r;
  try {   // the clothes the player wore last time
    wardrobe = createWardrobe(r);
    const saved = localStorage.getItem('owg_outfit');
    if (saved && saved !== 'default') await wardrobe.wear(saved);
  } catch (e) { console.warn('outfit failed', e); }
  renderer.compile(scene, camera); requestAnimationFrame(() => requestAnimationFrame(heroDone));
})
  .catch(e => { console.warn('hero model failed', e); boxParts.forEach(m => (m.visible = true)); heroDone(); });
setTimeout(() => { if (!heroReady) heroDone(); }, 20000);   // never block the game forever on a slow connection

// ---------- Wildlife: rabbits ----------
let rabbits = null;
addRabbits(scene, { groundAt, sites: SITES }).then(r => { rabbits = r; }).catch(e => console.warn('rabbit model failed', e));
let deer = null;
let elephants = null;

// ---------- Player ----------
const sp = findSpawn();
const player = { x: sp.x, y: Math.max(groundAt(sp.x, sp.z), -1), z: sp.z, face: 0, vy: 0, onGround: true };
const cam = { yaw: 0, elev: 0.35, dist: 5.5 };
// elev: ELEV_MIN = looking almost straight up at the sky, ELEV_MAX = looking almost straight down on the player
const ELEV_MIN = -1.4, ELEV_MAX = 1.45, ELEV_LOW = 0.05;   // below ELEV_LOW the camera stays put and tilts upwards
const input = { mx: 0, mz: 0, jump: false, sprint: false, fire: false };
// sound (src/audio.js): browsers only start audio after a tap, so unlock it on the first touch / click / key
const audio = createAudio();
for (const ev of ['touchstart', 'pointerdown', 'click', 'keydown']) addEventListener(ev, () => audio.unlock(), { passive: true });

// ---------- Temple sanctum + eagle power ----------
let inSanctum = false, eaglePower = false, eagleForm = false, fading = false, eagle = null;
const sanctum = addSanctum(scene);
const cave = addCave(scene, WF_PLAN, groundAt);   // hidden cave behind the waterfall
let curRoom = SANCT;                              // the indoor room the player is in: SANCT or CAVE
loadEagle(scene).then(e => { eagle = e; }).catch(e => console.warn('eagle model failed', e));
let lionPower = false, lionForm = false, lion = null, biteCd = 0, bite = null, pounces = 0;
loadLion(scene).then(l => { lion = l; if (lionForm) l.show(true); }).catch(e => console.warn('lion model failed', e));
const fadeEl = document.getElementById('fade'), eagleBtn = document.getElementById('btn-eagle');
const bagPowers = document.getElementById('bag-powers');
function say(text, secs) { banner.textContent = text; banner.style.opacity = 1; bannerT = secs; }
function showPowers() {
  const list = [eaglePower && 'EAGLE FORM', lionPower && 'LION FORM'].filter(Boolean);
  bagPowers.textContent = 'POWERS: ' + (list.join(', ') || '-');
}
function setLion(on) {
  if (!lion || on === lionForm) return;
  if (on && eagleForm) setEagle(false);
  lionForm = on; bite = null;
  if (eagle) eagle.burst(player.x, player.y + 0.8, player.z, 0xffc860);
  lion.show(on);
  updateFormBtn();
  striker.cancel(); swordCombo.cancel();
  if (on) say('LION FORM  -  RUN to hunt, PUNCH / KICK / FIRE to attack', 2.6);
}
function gainLion() {
  lionPower = true; cave.gain(); gainXp('power');
  updateFormBtn(); eagleBtn.classList.add('pulse');
  showPowers(); bagPulse();
  say('LION POWER!  leave the cave, then tap the FORM button (top right)', 4);
}
// the lion pounces: it turns to the nearest prey or enemy, leaps at it and strikes with its claws
function lionAttack() {
  if (!lionForm || fading || inSanctum || biteCd > 0 || !lion) return;
  biteCd = LION.cooldown;
  const targets = [...(deer ? deer.deer : []), ...(zombies ? zombies.zombies : []), ...(crocs ? crocs.crocs : []), ...(ember ? ember.enemies() : []), ...(guard && guard.ready && guard.alive ? [guard] : [])];
  let best = null, bd = LION.hunt;
  const fx = Math.sin(player.face), fz = Math.cos(player.face);
  for (const a of targets) {
    if (a.alive === false || Math.abs((a.y ?? player.y) - player.y) > 4) continue;
    const dx = a.x - player.x, dz = a.z - player.z, d = Math.hypot(dx, dz);
    if (d > 4 && (dx * fx + dz * fz) / d < 0.2) continue;                  // far ones must be ahead
    if (d < bd) { bd = d; best = a; }
  }
  if (best) player.face = Math.atan2(best.x - player.x, best.z - player.z);
  bite = { t: 0.2, target: best }; pounces++;
  audio.play('roar', 0.3);
  lion.attack();
}
function lionStep(dt) {
  biteCd -= dt;
  if (!bite) return;
  const a = bite.target;
  if (a) {   // the leap: close in on the target, but never through a cliff
    const dx = a.x - player.x, dz = a.z - player.z, d = Math.hypot(dx, dz), step = Math.min(34 * dt, d - 1.8);
    if (step > 0 && canWalk(groundAt, SITES, player.x, player.z, dx / d, dz / d, player.y)) { player.x += dx / d * step; player.z += dz / d * step; }
  }
  bite.t -= dt;
  if (bite.t > 0) return;
  bite = null;
  const prey = deer && deer.hitMelee(player.x, player.z, player.face, LION.range, LION.dmg * rpg.power());
  if (prey) { say(prey.killed ? 'THE LION CATCHES A DEER' : 'DEER HIT', 1.2); return; }
  const claw = pickMove('punch', 'fwd'), demon = guard && guard.alive && guard.inReach(player.x, player.z, LION.range);
  resolveStrike({ ...claw, name: 'LION CLAW', dmg: demon ? claw.dmg * 1.8 : LION.dmg, range: LION.range });
}
function setEagle(on) {
  if (!eagle || on === eagleForm) return;
  if (on && lionForm) setLion(false);
  eagleForm = on;
  eagle.burst(player.x, player.y + 0.8, player.z, on ? 0xfff2c0 : 0xffd080);
  eagle.show(on);
  updateFormBtn();
  player.vy = 0;
  if (on) say('EAGLE FORM  -  hold JUMP to fly', 2.2);
}
// ONE button switches between every form you own: HUMAN -> EAGLE -> LION -> HUMAN (forms you have not unlocked are skipped).
// The label always names the form the next tap gives you.
const FORMS = () => ['human', eaglePower && 'eagle', lionPower && 'lion'].filter(Boolean);
const curForm = () => eagleForm ? 'eagle' : lionForm ? 'lion' : 'human';
function nextForm() { const f = FORMS(); return f[(f.indexOf(curForm()) + 1) % f.length]; }
function updateFormBtn() {
  const any = eaglePower || lionPower;
  eagleBtn.style.display = any ? 'block' : 'none';
  eagleBtn.textContent = nextForm().toUpperCase() + ' \u21c4';
  eagleBtn.classList.toggle('on', curForm() !== 'human');
}
function cycleForm() {
  if (inSanctum || fading || FORMS().length < 2) return;
  const to = nextForm();
  audio.play(to === 'eagle' ? 'screech' : to === 'lion' ? 'roar' : 'form', 0.3);
  if (to === 'eagle') setEagle(true);          // (switching into a form turns the other one off)
  else if (to === 'lion') setLion(true);
  else { setEagle(false); setLion(false); }
  updateFormBtn();
}
eagleBtn.addEventListener('touchstart', e => { e.preventDefault(); cycleForm(); }, { passive: false });
eagleBtn.addEventListener('click', cycleForm);
// fade to black, switch place, fade back
function teleport(fn) {
  fading = true; fadeEl.style.opacity = 1;
  setTimeout(() => { fn(); fadeEl.style.opacity = 0; setTimeout(() => { fading = false; }, 350); }, 380);
}
function enterSanctum() {
  teleport(() => {
    if (eagleForm) setEagle(false);
    if (lionForm) setLion(false);
    inSanctum = true; sanctum.setInside(true);
    player.x = SANCT_IN.x; player.z = SANCT_IN.z; player.y = SANCT_IN.y; player.vy = 0; player.face = Math.PI; cam.yaw = 0; cam.elev = 0.3;
    hemi.color.set(0xffb878); hemi.groundColor.set(0x5a3010); hemi.intensity = 1.0; sun.intensity = 0.1;
    say('MONKEY TEMPLE  -  INNER SANCTUM', 2.6);
  });
}
function leaveSanctum() {
  teleport(() => {
    inSanctum = false; sanctum.setInside(false);
    player.x = GATE_OUT.x; player.z = GATE_OUT.z; player.face = GATE_OUT.face; cam.yaw = GATE_OUT.face + Math.PI;
    player.y = Math.max(groundAt(player.x, player.z), floorAt(player.x, player.z, player.y + 3)); player.vy = 0;
    hemi.color.set(0xffffff); hemi.groundColor.set(0x446644); hemi.intensity = 1.1; sun.intensity = 1.2;
  });
}
function enterCave() {
  teleport(() => {
    if (eagleForm) setEagle(false);
    if (lionForm) setLion(false);
    inSanctum = true; curRoom = CAVE; cave.setInside(true);
    player.x = CAVE_IN.x; player.z = CAVE_IN.z; player.y = CAVE_IN.y; player.vy = 0; player.face = Math.PI; cam.yaw = 0; cam.elev = 0.3;
    hemi.color.set(0x8fd8e8); hemi.groundColor.set(0x1c3a46); hemi.intensity = 2.0; sun.intensity = 0.15;
    setHp(MAX_HP);
    say(lionPower ? 'THE HIDDEN CAVE  -  YOU REST HERE' : 'THE HIDDEN CAVE  -  TOUCH THE LION STATUE', 2.8);
  });
}
function leaveCave() {
  teleport(() => {
    inSanctum = false; curRoom = SANCT; cave.setInside(false);
    const o = cave.outside;
    player.x = o.x; player.z = o.z; player.face = o.face; cam.yaw = o.face + Math.PI;
    player.y = Math.max(groundAt(o.x, o.z), cave.floorY); player.vy = 0;
    hemi.color.set(0xffffff); hemi.groundColor.set(0x446644); hemi.intensity = 1.1; sun.intensity = 1.2;
  });
}
let cavePrizeTaken = false;
function openCaveChest() {
  if (cavePrizeTaken) return;
  cavePrizeTaken = true; gainXp('chest');
  stone += 8; stoneEl.textContent = 'STONE: ' + stone; bagPulse();
  say('TREASURE FOUND!  +8 STONE', 3.2);
}
function gainEagle() {
  eaglePower = true; sanctum.gain(); gainXp('power');
  updateFormBtn(); eagleBtn.classList.add('pulse');
  showPowers();
  bagPulse();
  say('EAGLE POWER!  transform and fly up to the Sky Island', 4);
}

// ---------- Fight: punch / kick, player health, the demon guardian of the fire gate ----------
// The guardian stands in front of the fire gate (the way into the sanctum with the eagle power) and the gate stays
// sealed until he is beaten. He only yields to hand-to-hand moves: shots and weapons do nothing to him.
// PUNCH / KICK + the joystick direction pick one of 8 punches / 8 kicks (see combat.js). Hits that follow each other build a combo.
const hpEl = document.getElementById('hp'), hpFill = document.getElementById('hp-fill'), hurtEl = document.getElementById('hurt'), comboEl = document.getElementById('combo');
const bossEl = document.getElementById('boss'), bossFill = document.getElementById('boss-fill'), bossName = document.getElementById('boss-name');
// level, experience and stats (rpg.js); running costs stamina
const rpg = createRpg(), stamina = createStamina();
let MAX_HP = rpg.maxHp(), running = false;
const stEl = document.getElementById('stamina'), stFill = document.getElementById('stamina-fill'), toastEl = document.getElementById('level-toast');
const heroUi = addHeroPanel(rpg, () => [eaglePower && 'Eagle', lionPower && 'Lion'].filter(Boolean).join(', '), applyStats);
function applyStats() {   // after levelling up or spending points: more maximum HP is also added to the current HP
  const gain = rpg.maxHp() - MAX_HP;
  MAX_HP = rpg.maxHp();
  setHp(hp + Math.max(0, gain));
  heroUi.bars();
}
let toastT = 0;
function gainXp(kind, n = 1) {
  const up = rpg.reward(kind, n);
  if (up) {
    audio.play('levelup');
    applyStats(); setHp(MAX_HP); stamina.value = rpg.maxStamina();
    toastEl.textContent = 'LEVEL UP!  Lv ' + rpg.level + '   +' + up * 3 + ' STAT POINTS';
    toastEl.style.opacity = 1; clearTimeout(toastT); toastT = setTimeout(() => { toastEl.style.opacity = 0; }, 2800);
  } else heroUi.bars();
}
let hp = MAX_HP, invT = 0, hpIdleT = 0, comboShow = 0, bossShown = false, guardTipShown = false, titanShown = false;
const striker = new Striker(), combo = new Combo(), kickSequence = new KickSequence();
const swordCombo = new SwordCombo(), slashTrail = createSlashTrail(scene);
let camShake = 0;   // camera shake strength (m), decays every frame
const _tb = new THREE.Vector3(), _tt = new THREE.Vector3();
let lastPunchAt = -Infinity;
let guard = null;
addGuard(scene, { surfaceAt: (x, z) => templeSurface(SITES, x, z), floorAt: (x, z, y) => floorAt(x, z, y) })
  .then(g => { guard = g; sanctum.setSealed(true); })
  .catch(e => console.warn('guard model failed', e));   // no guard model -> the gate simply stays open

// Safety net: if the player ever ends up inside a temple wall / railing / pillar (a knock-back, a squeeze against
// the demon, a jump), lift him to the nearest free floor spot so he can never be trapped.
let stuckT = 0, blockedT = 0;
function unstickPlayer() {
  const s = templeSurface(SITES, player.x, player.z);
  if (s === null || isFinite(s)) { stuckT = 0; return; }
  stuckT += 1;
  for (let r = 0.5; r <= 8; r += 0.5) {
    for (let a = 0; a < 6.28; a += 0.4) {
      const x = player.x + Math.cos(a) * r, z = player.z + Math.sin(a) * r, f = templeSurface(SITES, x, z);
      if (f !== null && isFinite(f) && Math.abs(f - player.y) < 1.5) {
        player.x = x; player.z = z; player.y = f; player.vy = 0; player.onGround = true; striker.cancel(); swordCombo.cancel(); stuckT = 0; return;
      }
    }
  }
}
function setHp(v) { hp = Math.max(0, Math.min(MAX_HP, v)); hpFill.style.width = (hp / MAX_HP * 100) + '%'; hpEl.classList.toggle('low', hp < MAX_HP * 0.3); }
heroUi.bars();
let lastHurtBy = 'guard';
function hurtPlayer(dmg, fx, fz, src = 'guard') {
  lastHurtBy = src;
  const taken = rpg.hurt(dmg);   // defense softens the blow, agility may dodge it
  if (!taken) { invT = 0.5; audio.play('dodge'); setTimeout(() => say('DODGED!', 0.8), 0); return; }
  audio.play('hurt');
  setHp(hp - taken); invT = 0.8; hpIdleT = 0;
  hurtEl.style.opacity = 1; setTimeout(() => { hurtEl.style.opacity = 0; }, 120);
  striker.cancel(); swordCombo.cancel(); combo.reset();
  const dx = player.x - fx, dz = player.z - fz, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
  if (canWalk(groundAt, SITES, player.x, player.z, ux, uz, player.y)) { player.x += ux * 1.2; player.z += uz * 1.2; }   // knocked back
  if (hp <= 0) { if (src === 'croc') defeatedByCroc(); else if (src === 'zombie') defeatedByZombie(); else if (src === 'goblin' || src === 'titan') defeatedByEmber(); else defeatedByGuard(); }
}
// last place the player stood that was dry, flat and well away from the crocodile lakes
const lastSafe = { x: player.x, z: player.z }; let safeT = 0;
function defeatedByCroc() {
  if (fading) return;
  audio.play('defeat');
  say('A CROCODILE GOT YOU  -  YOU WAKE UP ON SAFE GROUND', 3.2);
  teleport(() => {
    setHp(MAX_HP * 0.6); invT = 2; striker.cancel(); swordCombo.cancel(); combo.reset();
    player.x = lastSafe.x; player.z = lastSafe.z; player.vy = 0;
    player.y = Math.max(groundAt(player.x, player.z), 0.2);
  });
}
function defeatedByZombie() {
  if (fading) return;
  audio.play('defeat');
  say('THE ZOMBIES GOT YOU  -  YOU WAKE UP ON SAFE GROUND', 3.2);
  teleport(() => {
    setHp(MAX_HP * 0.6); invT = 2; striker.cancel(); swordCombo.cancel(); combo.reset();
    player.x = lastSafe.x; player.z = lastSafe.z; player.vy = 0;
    player.y = Math.max(groundAt(player.x, player.z), 0.2);
    if (zombies) zombies.calmAll();
  });
}
function defeatedByEmber() {
  if (fading) return;
  audio.play('defeat');
  say('THE EMBERPEAK WARBAND GOT YOU  -  YOU WAKE UP ON SAFE GROUND', 3.2);
  teleport(() => {
    setHp(MAX_HP * 0.6); invT = 2; striker.cancel(); swordCombo.cancel(); combo.reset();
    player.x = lastSafe.x; player.z = lastSafe.z; player.vy = 0;
    player.y = Math.max(groundAt(player.x, player.z), 0.2);
    if (ember) ember.calmAll();   // Thor heals and goes back to his post
  });
}
function defeatedByGuard() {
  if (fading) return;
  audio.play('defeat');
  say('DEFEATED  -  THE GUARDIAN HEALS', 3);
  teleport(() => {
    setHp(MAX_HP); invT = 2; striker.cancel(); swordCombo.cancel(); combo.reset();
    player.x = GATE_OUT.x; player.z = GATE_OUT.z; player.face = GATE_OUT.face; cam.yaw = GATE_OUT.face + Math.PI;
    player.y = Math.max(groundAt(player.x, player.z), floorAt(player.x, player.z, player.y + 3)); player.vy = 0;
    if (guard) guard.reset(3);
  });
}
function onGuardDefeated() {
  audio.play('victory');
  gainXp('guard');
  sanctum.setSealed(false);
  combo.reset();
  say('DEMON GUARDIAN DEFEATED  -  THE FIRE GATE IS OPEN', 4.5);
}
// the blow of a player move lands (called at the move's impact time)
function resolveStrike(move) {
  const blow = rpg.strike(move.dmg), crit = blow.crit ? 'CRITICAL!  ' : '';   // level, strength and mastery
  if (crocs && !(guard && guard.alive && guard.inReach(player.x, player.z, move.range))) {
    const ch = crocs.hitMelee(player.x, player.z, player.face, move.range, blow.dmg);
    if (ch) { striker.freeze(); audio.play(blow.crit ? 'crit' : 'hit'); say(crit + (ch.killed ? 'CROCODILE DOWN' : 'CROCODILE HIT'), 1); return; }
  }
  if (zombies && !(guard && guard.alive && guard.inReach(player.x, player.z, move.range))) {
    const zh = zombies.hitMelee(player.x, player.z, player.face, move.range, blow.dmg);
    if (zh) { striker.freeze(); audio.play(blow.crit ? 'crit' : 'hit'); say(crit + (zh.killed ? 'ZOMBIE DOWN  +1 COIN' : 'ZOMBIE HIT'), 1); return; }
  }
  if (ember) {
    const eh = ember.hitMelee(player.x, player.z, player.face, move.range, blow.dmg * combo.hit(), move);
    if (eh) {
      striker.freeze(); audio.play(blow.crit ? 'crit' : 'hit');
      say(crit + (eh.boss ? (eh.killed ? 'THOR DEFEATED' : 'THOR HIT') : (eh.killed ? 'GOBLIN DOWN  +1 COIN' : 'GOBLIN HIT')), 1);
      return;
    }
  }
  if (!guard || !guard.alive) return;
  const dx = guard.x - player.x, dz = guard.z - player.z;
  if (Math.hypot(dx, dz) - guard.radius > move.range || Math.abs(guard.y - player.y) > 2.5) return;   // missed
  const res = guard.hurt(blow.dmg * combo.hit(), move, player.x, player.z);
  if (!res) return;
  striker.freeze(); audio.play(blow.crit ? 'crit' : 'hit');
  comboEl.textContent = crit + (combo.n >= 2 ? 'COMBO x' + combo.n : move.name);
  comboEl.style.opacity = 1; comboShow = 1;
  if (res.killed) onGuardDefeated();
}
// ---- katana combo (see swordCombat.js / SWORD-CONTROLS.md) ----
function swordStart(move) {
  // turn towards the joystick direction, otherwise towards the nearest enemy close by
  if (Math.hypot(input.mx, input.mz) > STICK_DEAD) {
    const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
    player.face = Math.atan2(input.mx * c + input.mz * s, -input.mx * s + input.mz * c);
  } else if (guard && guard.ready && guard.alive && Math.hypot(guard.x - player.x, guard.z - player.z) < 7) {
    player.face = Math.atan2(guard.x - player.x, guard.z - player.z);
  }
  if (move.finisher) say('SKY SPLITTER!', 0.8);
}
function swordStrike(move) {
  const n = swordCombo.count, blow = rpg.strike(WEAPONS.katana.dmg * move.dmgMul * (1 + 0.1 * Math.min(n - 1, 5)));   // +10% per extra hit in the combo
  const hit = meleeHit('katana', move, blow);
  if (hit) {
    swordCombo.freeze(move.finisher ? 0.14 : 0.07);   // hit stop
    camShake = Math.max(camShake, move.shake * 1.6);
    comboEl.textContent = (blow.crit ? 'CRITICAL!  ' : '') + (n >= 2 ? 'KATANA COMBO x' + n + '  ' : '') + move.name;
    comboEl.style.opacity = 1; comboShow = 1;
  } else camShake = Math.max(camShake, move.shake * 0.4);
}
// the body shoots forward during the wind-up of a slash (same obstacle test as walking)
function swordLunge(move, p, hitP, dt) {
  const v = lungeSpeed(move, p, hitP);
  if (v <= 0) return;
  const dx = Math.sin(player.face), dz = Math.cos(player.face), step = v * dt;
  if (guard && guard.alive && Math.hypot(guard.x - player.x - dx * step, guard.z - player.z - dz * step) < guard.radius + 1.1) return;   // do not run into the demon
  if (canWalk(groundAt, SITES, player.x, player.z, dx, dz, player.y)) { player.x += dx * step; player.z += dz * step; }
}
function tryStrike(kind) {
  if (lionForm) { lionAttack(); return; }
  if (fading || inSanctum || eagleForm || !player.onGround || swordCombo.active) return;
  const dir = stickDir(input.mx, input.mz);
  const grabKick = kind === 'kick' && dir === 'fwd' && performance.now() - lastPunchAt < 500;
  const move = grabKick ? GRAB_AND_KICK : (kind === 'kick' ? kickSequence.peek(dir) : pickMove(kind, dir));
  if (!striker.start(move, true)) return;   // true: may cancel into the next move after a hit (combos)
  audio.play(kind === 'kick' ? 'kick' : 'punch', 0.05);
  if (kind === 'kick') {
    if (grabKick) lastPunchAt = -Infinity;
    else kickSequence.commit(dir);
  } else lastPunchAt = performance.now();
  swingT = -1;
  if (guard && guard.ready && guard.alive) {
    const dx = guard.x - player.x, dz = guard.z - player.z;
    if (Math.hypot(dx, dz) < 7) { player.face = Math.atan2(dx, dz); return; }
  }
  if (Math.hypot(input.mx, input.mz) > STICK_DEAD) {
    const s = Math.sin(cam.yaw), c = Math.cos(cam.yaw);
    player.face = Math.atan2(input.mx * c + input.mz * s, -input.mx * s + input.mz * c);
  }
}

// ---------- Touch controls ----------
const joyBase = document.getElementById('joy-base');
const joyKnob = document.getElementById('joy-knob');
let JOY_R = 62, JOY_ACT = 110;   // set from the joystick's on-screen size when a touch starts
let joyId = null, joyCx = 0, joyCy = 0;
let lookId = null, lookX = 0, lookY = 0;

const onUI = t => t.target && t.target.closest && t.target.closest('.btn, .ui');

const joyLabel = document.getElementById('joy-label'), joyArrows = [...joyBase.querySelectorAll('i[data-dir]')];
let swordMode = false;
// katana mode: glow the arrow in the held direction and name the technique it will throw
function joyHint() {
  const dir = swordMode && (input.mx || input.mz) ? stickDir(input.mx, input.mz) : null;
  for (const a of joyArrows) a.classList.toggle('on', a.dataset.dir === dir);
  joyLabel.classList.toggle('show', !!dir);
  if (dir) joyLabel.textContent = (SWORD_TECHNIQUES[dir] || SWORD_TECHNIQUES.neutral).name;
}
function setSwordMode(on) { swordMode = on; joyBase.classList.toggle('sword', on); joyHint(); }
function joyUpdate(t) {
  let dx = t.clientX - joyCx, dy = t.clientY - joyCy;
  const len = Math.hypot(dx, dy);
  if (len > JOY_R) { dx = (dx / len) * JOY_R; dy = (dy / len) * JOY_R; }
  let nx = dx / JOY_R, ny = dy / JOY_R;
  if (Math.hypot(nx, ny) < 0.1) { nx = 0; ny = 0; }
  input.mx = nx; input.mz = ny;
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  joyHint();
}

addEventListener('touchstart', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (onUI(t)) continue;
    const r = joyBase.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (joyId === null && Math.hypot(t.clientX - cx, t.clientY - cy) < r.width * 0.73) {
      JOY_R = r.width * 0.41;
      joyId = t.identifier; joyCx = cx; joyCy = cy;
      joyUpdate(t);
    } else if (lookId === null) {
      lookId = t.identifier; lookX = t.clientX; lookY = t.clientY;
    }
  }
}, { passive: false });

addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyUpdate(t);
    } else if (t.identifier === lookId) {
      cam.yaw -= (t.clientX - lookX) * 0.005;
      cam.elev += (t.clientY - lookY) * 0.004;
      cam.elev = Math.max(ELEV_MIN, Math.min(ELEV_MAX, cam.elev));
      lookX = t.clientX; lookY = t.clientY;
    }
  }
}, { passive: false });

const endTouch = e => {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyId = null; input.mx = 0; input.mz = 0;
      joyKnob.style.transform = ''; joyHint();
    } else if (t.identifier === lookId) {
      lookId = null;
    }
  }
};
addEventListener('touchend', endTouch);
addEventListener('touchcancel', endTouch);

function holdBtn(id, key) {
  const el = document.getElementById(id);
  el.addEventListener('touchstart', e => { e.preventDefault(); input[key] = true; el.classList.add('on'); }, { passive: false });
  const up = () => { input[key] = false; el.classList.remove('on'); };
  el.addEventListener('touchend', up);
  el.addEventListener('touchcancel', up);
}
holdBtn('btn-jump', 'jump');
holdBtn('btn-fire', 'fire');
{   // manual aim: slide the thumb that holds FIRE to turn / raise / lower the aim
  const el = document.getElementById('btn-fire'); let fid = null, fx = 0, fy = 0;
  el.addEventListener('touchstart', e => { const t = e.changedTouches[0]; fid = t.identifier; fx = t.clientX; fy = t.clientY; }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (!aimManual) return;
    for (const t of e.changedTouches) if (t.identifier === fid) {
      cam.yaw -= (t.clientX - fx) * 0.005;
      cam.elev = Math.max(ELEV_MIN, Math.min(ELEV_MAX, cam.elev + (t.clientY - fy) * 0.004));
      fx = t.clientX; fy = t.clientY;
    }
  }, { passive: true });
}
function strikeBtn(id, kind) {
  const el = document.getElementById(id);
  el.addEventListener('touchstart', e => { e.preventDefault(); el.classList.add('on'); tryStrike(kind); }, { passive: false });
  const up = () => el.classList.remove('on');
  el.addEventListener('touchend', up);
  el.addEventListener('touchcancel', up);
}
strikeBtn('btn-punch', 'punch');
strikeBtn('btn-kick', 'kick');

const sprintBtn = document.getElementById('btn-sprint');
sprintBtn.addEventListener('touchstart', e => {
  e.preventDefault();
  input.sprint = !input.sprint;
  sprintBtn.classList.toggle('active', input.sprint);
}, { passive: false });

addEventListener('contextmenu', e => e.preventDefault());
addEventListener('gesturestart', e => e.preventDefault());

// ---------- Bullets ----------
const temples = addTemples(scene, SITES);
const bulletGeo = new THREE.SphereGeometry(0.12, 6, 6);
const bulletMat = new THREE.MeshBasicMaterial({ color: 0xffe14a });
const bullets = [];
let fireCd = 0;
const shotMats = {};

// ---------- Weapons ----------
const owned = [null];      // null = the starting pistol
let slot = 0, swingT = -1; // swingT: melee swing progress 0..1
let swingHit = true, treesCut = 0; // swingHit: this swing has already been checked for hits

// ---------- Firewood: a chopped tree leaves a bundle of logs that is collected by walking up to it ----------
const WOOD_PER_TREE = 3, WOOD_PICK_R = 1.8;
const woodEl = document.getElementById('wood');
let wood = 0;
const logMat = new THREE.MeshLambertMaterial({ color: 0x8a5a2b });
const logGeo = new THREE.CylinderGeometry(0.13, 0.13, 1.5, 7).rotateZ(Math.PI / 2);
const logs = [];   // { x, z, y, delay, mesh }
function dropLogs(x, z, y, delay) {
  const g = new THREE.Group();
  [[0, 0.13, 0], [0.3, 0.13, 0.28], [0.15, 0.36, 0.14]].forEach(([px, py, pz], i) => {
    const l = new THREE.Mesh(logGeo, logMat);
    l.position.set(px, py, pz); l.rotation.y = i * 0.35 - 0.3; g.add(l);
  });
  g.position.set(x, y, z); g.rotation.y = Math.random() * 6.28; g.visible = false;
  scene.add(g);
  logs.push({ x, z, y, delay, mesh: g });
}
function updateLogs(dt) {
  for (let i = logs.length - 1; i >= 0; i--) {
    const l = logs[i];
    if (l.delay > 0) { l.delay -= dt; if (l.delay <= 0) l.mesh.visible = true; continue; }   // appear once the tree has fallen
    if (Math.hypot(l.x - player.x, l.z - player.z) < WOOD_PICK_R && Math.abs(l.y - player.y) < 2.5) {
      scene.remove(l.mesh); logs.splice(i, 1);
      wood += WOOD_PER_TREE; woodEl.textContent = 'WOOD: ' + wood; bagPulse();
      banner.textContent = 'WOOD +' + WOOD_PER_TREE; banner.style.opacity = 1; bannerT = 1;
    }
  }
}

// ---------- Rocks: the hammer smashes them into stone chunks ----------
const stoneEl = document.getElementById('stone');
let stone = 0, rocksSmashed = 0;
const chunkGeo = new THREE.IcosahedronGeometry(0.22, 0);
const chunks = []; // { mesh, vx, vy, vz, life, spin }
function smashRock(t, i) {
  t.broken = true;
  Mx.compose(P.set(t.x, t.y, t.z), Q.identity(), S.set(0, 0, 0));   // zero scale = gone
  rockMesh.setMatrixAt(i, Mx);
  rockMesh.instanceMatrix.needsUpdate = true;
  const mat = new THREE.MeshLambertMaterial({ color: t.col ?? 0x777777 });
  const n = Math.min(10, 4 + Math.round(t.s * 2));
  for (let k = 0; k < n; k++) {
    const m = new THREE.Mesh(chunkGeo, mat);
    m.scale.setScalar(0.4 + Math.random() * Math.min(1.6, t.s));
    m.position.set(t.x, t.y + 0.4 * t.s, t.z);
    scene.add(m);
    const a = Math.random() * 6.283, v = 2 + Math.random() * 4;
    chunks.push({ mesh: m, vx: Math.cos(a) * v, vy: 3 + Math.random() * 4, vz: Math.sin(a) * v, life: 1.1 + Math.random() * 0.5, spin: Math.random() * 8 });
  }
}
function updateChunks(dt) {
  for (let i = chunks.length - 1; i >= 0; i--) {
    const c = chunks[i];
    c.life -= dt;
    c.vy -= 20 * dt;
    c.mesh.position.x += c.vx * dt; c.mesh.position.y += c.vy * dt; c.mesh.position.z += c.vz * dt;
    const gy = groundAt(c.mesh.position.x, c.mesh.position.z);
    if (c.mesh.position.y < gy + 0.1) { c.mesh.position.y = gy + 0.1; c.vy = 0; c.vx *= 0.8; c.vz *= 0.8; }
    c.mesh.rotation.x += c.spin * dt;
    if (c.life < 0.3) c.mesh.scale.multiplyScalar(Math.max(0, 1 - dt * 4));
    if (c.life <= 0) { scene.remove(c.mesh); chunks.splice(i, 1); }
  }
}
function smashRocks(w) {
  const fx = Math.sin(player.face), fz = Math.cos(player.face);
  let n = 0, got = 0;
  for (let i = 0; i < T.rock.length; i++) {
    const t = T.rock[i];
    if (t.broken || Math.abs(t.y - player.y) > 3) continue;
    const dx = t.x - player.x, dz = t.z - player.z, d = Math.hypot(dx, dz);
    if (d - t.s > w.range || (d > t.s + 0.8 && (dx * fx + dz * fz) / d < 0.35)) continue;   // in reach and in front
    smashRock(t, i);
    got += Math.max(1, Math.round(t.s));
    if (++n >= 3) break;
  }
  if (n) {
    gainXp('rock', n); rocksSmashed += n; stone += got; stoneEl.textContent = 'STONE: ' + stone; bagPulse();
    banner.textContent = 'ROCK SMASHED  +' + got + ' STONE'; banner.style.opacity = 1; bannerT = 1.2;
  }
}

// Deer leave a small meat pickup that is collected by walking close to it.
const MEAT_PER_DEER = 2, MEAT_PICK_R = 1.9;
const meatEl = document.getElementById('meat');
// tap MEAT in the bag to eat one piece: heals the player
const eatMeat = () => {
  if (meat <= 0) { say('NO MEAT  -  HUNT A DEER', 1.4); return; }
  if (hp >= MAX_HP) { say('HEALTH IS ALREADY FULL', 1.4); return; }
  meat -= 1; meatEl.textContent = 'MEAT: ' + meat; audio.play('eat'); setHp(hp + 30); say('YOU ATE MEAT  +30 HEALTH', 1.6);
};
meatEl.parentElement.addEventListener('touchstart', e => { e.preventDefault(); eatMeat(); }, { passive: false });
meatEl.parentElement.addEventListener('click', eatMeat);
let meat = 0;
const meatGeo = new THREE.IcosahedronGeometry(0.22, 1);
const meatMat = new THREE.MeshLambertMaterial({ color: 0x9d4935 });
const fatMat = new THREE.MeshLambertMaterial({ color: 0xe6d2a0 });
const meatPickups = []; // { x, z, y, mesh, time }
function dropMeat(x, y, z) {
  const mesh = new THREE.Group();
  const cut = new THREE.Mesh(meatGeo, meatMat);
  cut.scale.set(1.35, 0.72, 0.82);
  mesh.add(cut);
  const fat = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.08), fatMat);
  fat.position.set(-0.02, 0.13, 0);
  mesh.add(fat);
  mesh.position.set(x, y + 0.22, z);
  scene.add(mesh);
  meatPickups.push({ x, z, y, mesh, time: 0 });
}
function updateMeat(dt) {
  for (let i = meatPickups.length - 1; i >= 0; i--) {
    const pickup = meatPickups[i];
    pickup.time += dt;
    pickup.mesh.position.y = pickup.y + 0.22 + Math.sin(pickup.time * 4) * 0.06;
    if (Math.hypot(pickup.x - player.x, pickup.z - player.z) < MEAT_PICK_R &&
        Math.abs(pickup.y - player.y) < 2.5) {
      scene.remove(pickup.mesh);
      meatPickups.splice(i, 1);
      meat += MEAT_PER_DEER;
      meatEl.textContent = 'MEAT: ' + meat; bagPulse();
      banner.textContent = 'MEAT +' + MEAT_PER_DEER;
      banner.style.opacity = 1;
      bannerT = 1.4;
    }
  }
}
addDeer(scene, { groundAt, sites: SITES }, (x, y, z) => { dropMeat(x, y, z); gainXp('deer'); })
  .then(animals => { deer = animals; })
  .catch(e => console.warn('deer model failed', e));
addElephants(scene, { groundAt, sites: SITES })
  .then(e => { elephants = e; })
  .catch(e => console.warn('elephant model failed', e));

// crocodiles live in two of the inland lakes (marked on the maps)
const crocLakes = findCrocLakes();
let crocs = null;
addCrocs(scene, crocLakes, () => { gainXp('croc'); banner.textContent = 'CROCODILE DOWN'; banner.style.opacity = 1; bannerT = 1.6; })
  .then(c => { crocs = c; })
  .catch(e => console.warn('crocodile model failed', e));

// ---------- Zombies: packs of giants roam the land; every dead zombie drops a coin ----------
let zombies = null;
let coins = 0;
const coinEl = document.getElementById('coin-count'), coinBagEl = document.getElementById('coins-bag');
const coinGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.07, 24).rotateX(Math.PI / 2);
const coinMat = new THREE.MeshLambertMaterial({ color: 0xffc933, emissive: 0x6a4a00 });
const coinPickups = [];   // { x, z, y, mesh, time }
function setCoins(n) { coins = n; coinEl.textContent = '\u25CF ' + coins; coinBagEl.textContent = 'COINS: ' + coins; }
function dropCoin(x, y, z) {
  const mesh = new THREE.Mesh(coinGeo, coinMat);
  mesh.position.set(x, y + 0.9, z); scene.add(mesh);
  coinPickups.push({ x, z, y, mesh, time: 0 });
}
function updateCoins(dt) {
  for (let i = coinPickups.length - 1; i >= 0; i--) {
    const c = coinPickups[i];
    c.time += dt;
    c.mesh.position.y = c.y + 0.9 + Math.sin(c.time * 4) * 0.1; c.mesh.rotation.y += dt * 3;
    if (Math.hypot(c.x - player.x, c.z - player.z) < 2.6 && Math.abs(c.y - player.y) < 3) {
      scene.remove(c.mesh); coinPickups.splice(i, 1);
      setCoins(coins + 1); bagPulse(); audio.play('coin'); say('COIN +1', 1.2);
    }
  }
}
// the zombies live on Dark Island only; the mainland and Palm Isle have none
const onDarkIsland = (x, z) => Math.hypot(x - DARK.cx, z - DARK.cz) < DARK.R - 2;
const zombieEnv = {
  groundAt, half: HALF, sites: SITES, inside: onDarkIsland, cx: DARK.cx, cz: DARK.cz, radius: DARK.R,
  avoid: SITES.map(s => ({ x: s.x, z: s.z, r: 16 })),   // not on top of the temple pad
  blocked: (x, z) => SITES.some(s => Math.hypot(s.x - x, s.z - z) < TEMPLE_BLOCK_R + 4),
  walk: (x, z, dx, dz, y) => canWalk(groundAt, SITES, x, z, dx, dz, y)
};
addZombies(scene, zombieEnv, pos => { dropCoin(pos.x, pos.y, pos.z); gainXp('zombie'); })
  .then(z => { zombies = z; })
  .catch(e => console.warn('zombie model failed', e));

// ---------- Emberpeak: the Sith Temple, Thor the Fire Titan (boss, wielding the Blades of Exile) and a goblin warband ----------
let ember = null;
addEmberpeak(scene, {
  groundAt, half: HALF,
  avoid: SITES.map(s => ({ x: s.x, z: s.z, r: 16 })),
  walk: (x, z, dx, dz, y) => canWalk(groundAt, SITES, x, z, dx, dz, y)
}, {
  onGoblinKill: pos => { dropCoin(pos.x, pos.y, pos.z); gainXp('zombie'); },
  onTitanKill: pos => {
    audio.play('victory'); gainXp('guard', 3); combo.reset();
    for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; dropCoin(pos.x + Math.cos(a) * 3.2, groundAt(pos.x + Math.cos(a) * 3.2, pos.z + Math.sin(a) * 3.2), pos.z + Math.sin(a) * 3.2); }
    say('THOR, THE FIRE TITAN, IS DEFEATED  -  10 COINS', 5);
  }
}).then(e => { ember = e; }).catch(e => console.warn('emberpeak failed', e));

// ---------- Bag: collected items live in a panel opened with the bag button ----------
const bagBtn = document.getElementById('btn-bag'), bagPanel = document.getElementById('bag-panel');
const bagWeapons = document.getElementById('bag-weapons');
function bagToggle(open) { bagPanel.style.display = open ? 'flex' : 'none'; }
bagBtn.addEventListener('touchstart', e => { e.preventDefault(); bagToggle(true); }, { passive: false });
bagBtn.addEventListener('click', () => bagToggle(true));
bagPanel.addEventListener('touchstart', e => { e.preventDefault(); bagToggle(false); }, { passive: false });
bagPanel.addEventListener('click', () => bagToggle(false));
// ---------- Wardrobe: the + button opens the clothes list; tap a row to wear it ----------
{
  const btn = document.getElementById('btn-wear'), panel = document.getElementById('wear-panel'), list = document.getElementById('wear-list');
  const rows = new Map();
  const mark = () => rows.forEach((row, id) => row.classList.toggle('on', wardrobe && wardrobe.current === id));
  for (const o of OUTFITS) {
    const row = document.createElement('div');
    row.className = 'wear-row';
    row.innerHTML = '<i>' + o.icon + '</i><span>' + o.name + '</span><small></small>';
    const pick = async () => {
      if (!wardrobe || wardrobe.current === o.id) return;
      const tag = row.querySelector('small'); tag.textContent = '...';
      try { await wardrobe.wear(o.id); } catch (e) { console.warn('outfit failed', e); tag.textContent = 'ERROR'; return; }
      tag.textContent = ''; mark();
    };
    row.addEventListener('touchstart', e => { e.preventDefault(); e.stopPropagation(); pick(); }, { passive: false });
    row.addEventListener('click', e => { e.stopPropagation(); pick(); });
    list.appendChild(row); rows.set(o.id, row);
  }
  const toggle = open => { panel.style.display = open ? 'flex' : 'none'; if (open) mark(); };
  btn.addEventListener('touchstart', e => { e.preventDefault(); toggle(true); }, { passive: false });
  btn.addEventListener('click', () => toggle(true));
  panel.addEventListener('touchstart', e => { if (e.target === panel) { e.preventDefault(); toggle(false); } }, { passive: false });
  panel.addEventListener('click', e => { if (e.target === panel) toggle(false); });
}

function bagPulse() { bagBtn.classList.remove('pulse'); void bagBtn.offsetWidth; bagBtn.classList.add('pulse'); }

let heldMesh = null;
const SWING_TIME = 0.28;
const weaponBtn = document.getElementById('btn-weapon'), weaponName = document.getElementById('weapon-name');
// ---- aim mode: AUTO (aim assist locks the animal nearest the aim line) or MANUAL (you aim: swipe up / down to raise or lower the shot, crosshair shows where it goes) ----
const ELEV_AIM = 0.1;   // camera elevation that means "shoot level"
let aimManual = false;
try { aimManual = localStorage.getItem('aimManual') === '1'; } catch (e) {}
const aimBtn = document.getElementById('btn-aim'), aimLabel = document.getElementById('aim-label'), xhairEl = document.getElementById('xhair');
function updateAimBtn() {
  const w = owned[slot] ? WEAPONS[owned[slot]] : PISTOL;
  aimBtn.classList.toggle('show', !w.melee);
  aimBtn.classList.toggle('manual', aimManual);
  aimLabel.textContent = aimManual ? 'MANUAL' : 'AUTO';
}
aimBtn.addEventListener('touchstart', e => {
  e.preventDefault();
  aimManual = !aimManual;
  try { localStorage.setItem('aimManual', aimManual ? '1' : '0'); } catch (e2) {}
  if (aimManual) { cam.elev = ELEV_AIM; say('MANUAL AIM  -  SWIPE TO AIM, THEN FIRE', 2); } else say('AUTO AIM', 1.2);
  updateAimBtn();
}, { passive: false });
aimBtn.addEventListener('click', () => { if (!('ontouchstart' in window)) aimBtn.dispatchEvent(new Event('touchstart', { cancelable: true })); });
function equip(i) {
  slot = i;
  if (heldMesh) { hero.remove(heldMesh); heldMesh = null; }
  const id = owned[slot];
  if (id) { heldMesh = makeWeapon(id); hero.add(heldMesh); }
  swingT = -1; swordCombo.cancel(); slashTrail.clear();
  setSwordMode(id === 'katana');
  if (id === 'katana') say('KATANA: JOYSTICK DIRECTION + ATTACK = 9 DIFFERENT SLASHES', 3.5);
  weaponName.textContent = (id ? WEAPONS[id] : PISTOL).name + (owned.length > 1 ? '  \u21bb' : '');
  weaponBtn.classList.toggle('melee', !!id && id !== 'rifle');   // gun icon only for guns
  updateAimBtn();
}
weaponBtn.addEventListener('touchstart', e => { e.preventDefault(); equip((slot + 1) % owned.length); }, { passive: false });
updateAimBtn();
function pickUp(id) {
  audio.play('pickup');
  owned.push(id);
  bagWeapons.textContent = 'WEAPONS: PISTOL' + owned.filter(Boolean).map(w => ', ' + WEAPONS[w].name).join('');
  equip(owned.length - 1);
  banner.textContent = WEAPONS[id].name + '!';
  banner.style.opacity = 1;
  bannerT = 2.5;
}
const arrowGeo = (() => {   // shaft + head + fletching, pointing along +Z
  const shaft = new THREE.CylinderGeometry(0.018, 0.018, 0.9, 5).rotateX(Math.PI / 2);
  const head = new THREE.ConeGeometry(0.05, 0.2, 5).rotateX(Math.PI / 2).translate(0, 0, 0.55);
  const fin = new THREE.BoxGeometry(0.1, 0.005, 0.16).translate(0, 0, -0.38);
  const fin2 = fin.clone().rotateZ(Math.PI / 2);
  return mergeGeometries([shaft, head, fin, fin2]);
})();
const arrowMat = new THREE.MeshLambertMaterial({ color: 0xcaa56a, emissive: 0x332211 });
function shoot(dirx, dirz, w, lock, pitch) {   // pitch (radians) is only given in manual-aim mode
  let b;
  audio.play(w.arrow ? 'arrow' : 'shoot', 0.05);
  if (w.arrow) {
    b = new THREE.Mesh(arrowGeo, arrowMat);
    b.rotation.y = Math.atan2(dirx, dirz);
  } else {
    const mat = w.color ? (shotMats[w.name] ||= new THREE.MeshBasicMaterial({ color: w.color })) : bulletMat;
    b = new THREE.Mesh(bulletGeo, mat);
    if (w.tracer) { b.scale.set(0.6, 0.6, 5); b.rotation.y = Math.atan2(dirx, dirz); }   // long glowing streak
  }
  b.position.set(player.x + dirx * 0.9, player.y + 1.25, player.z + dirz * 0.9);
  // with a locked target the shot also climbs / drops so it reaches the animal's body
  let vy = 0;
  if (lock) {
    const dx = lock.x - b.position.x, dz = lock.z - b.position.z, h = Math.hypot(dx, dz) || 1;
    vy = ((lock.y + 0.9 - b.position.y) / h) * w.speed * (Math.hypot(dirx, dirz) || 1);
  }
  let hs = 1;   // horizontal share of the speed
  if (pitch !== undefined) { vy = Math.sin(pitch) * w.speed; hs = Math.cos(pitch); }
  if (w.arrow || w.tracer) b.lookAt(b.position.x + dirx * w.speed * hs, b.position.y + vy, b.position.z + dirz * w.speed * hs);
  scene.add(b);
  bullets.push({ mesh: b, vx: dirx * w.speed * hs, vy, vz: dirz * w.speed * hs, life: w.life || 1.2, dmg: w.dmg });
}

// ranged aim assist: the animal closest to the aim line (in front of the player and in range) gets locked
function findAimTarget(ax, az, range) {
  const targets = [...(deer && deer.deer ? deer.deer : []), ...(zombies ? zombies.zombies : []), ...(ember ? ember.enemies() : [])];
  if (!targets.length) return null;
  let best = null, bestScore = Infinity;
  for (const a of targets) {
    if (!a.alive) continue;
    const dx = a.x - player.x, dz = a.z - player.z;
    const fwd = dx * ax + dz * az;
    if (fwd < 1 || fwd > range) continue;
    const side = Math.abs(dx * az - dz * ax);
    if (side > 2 + fwd * 0.13) continue;           // about 7 degrees plus a body width
    const score = side / (1 + fwd * 0.05) + fwd * 0.01;
    if (score < bestScore) { bestScore = score; best = a; }
  }
  return best;
}
const lockEl = document.getElementById('lock');
const _lp = new THREE.Vector3();
let lockT = null;


// blade reaches the end of its swing: chop small trees in front of the player (weapons with a `cut` size)
function meleeHit(id, mv, blow) {
  const base = id && WEAPONS[id];
  if (!base) return false;
  let hitAny = false;
  // a katana combo move changes the reach and damage (blow = rpg.strike result for this move)
  const w = mv ? { ...base, range: mv.range, dmg: blow ? blow.dmg : base.dmg * mv.dmgMul } : base;
  if (guard && w.melee && guard.inReach(player.x, player.z, w.range)) say('WEAPONS CANNOT HURT THE DEMON  -  USE PUNCH & KICK', 2.2);
  if (deer && w.melee) {
    const hit = deer.hitMelee(player.x, player.z, player.face, w.range, w.dmg);
    if (hit) {
      hitAny = true;
      banner.textContent = hit.killed ? 'DEER DOWN' : 'DEER HIT';
      banner.style.opacity = 1;
      bannerT = 1.1;
    }
  }
  if (crocs && w.melee) {
    const ch = crocs.hitMelee(player.x, player.z, player.face, w.range, w.dmg);
    if (ch) { hitAny = true; say(ch.killed ? 'CROCODILE DOWN' : 'CROCODILE HIT', 1); }
  }
  if (zombies && w.melee) {
    const zh = zombies.hitMelee(player.x, player.z, player.face, w.range, w.dmg);
    if (zh) { hitAny = true; say(zh.killed ? 'ZOMBIE DOWN  +1 COIN' : (w.smash ? 'HAMMER SMASH!' : 'ZOMBIE HIT'), 1); }
  }
  if (ember && w.melee) {
    const eh = ember.hitMelee(player.x, player.z, player.face, w.range, w.dmg, {});
    if (eh) { hitAny = true; say(eh.boss ? (eh.killed ? 'THOR DEFEATED' : 'THOR HIT') : (eh.killed ? 'GOBLIN DOWN  +1 COIN' : (w.smash ? 'HAMMER SMASH!' : 'GOBLIN HIT')), 1); }
  }
  if (w.smash) smashRocks(w);
  if (!w.cut || !treeLOD) return hitAny;
  const fx = Math.sin(player.face), fz = Math.cos(player.face);
  let n = 0;
  for (const t of T.pine) {
    if (t.cut || t.s > w.cut || Math.abs(t.y - player.y) > 3) continue;
    const dx = t.x - player.x, dz = t.z - player.z, d = Math.hypot(dx, dz);
    if (d > w.range + 0.6 || (d > 0.8 && (dx * fx + dz * fz) / d < 0.35)) continue;   // in reach and in front
    const ux = d > 0.01 ? dx / d : fx, uz = d > 0.01 ? dz / d : fz;
    treeLOD.fell(t, ux, uz);
    dropLogs(t.x + ux * 1.8, t.z + uz * 1.8, groundAt(t.x + ux * 1.8, t.z + uz * 1.8), 0.9);
    if (++n >= 4) break;
  }
  if (n) { hitAny = true; gainXp('tree', n); treesCut += n; banner.textContent = 'TREES CUT: ' + treesCut; banner.style.opacity = 1; bannerT = 1.2; }
  return hitAny;
}

// ---------- Map (minimap + full map) ----------
const MAP_RES = 320;
const mapImg = document.createElement('canvas');
mapImg.width = mapImg.height = MAP_RES;
{
  const mctx = mapImg.getContext('2d');
  const data = mctx.createImageData(MAP_RES, MAP_RES);
  const o = { h: 0, biome: 0, r: 0, g: 0, b: 0 };
  for (let j = 0; j < MAP_RES; j++) {
    for (let i = 0; i < MAP_RES; i++) {
      sample((i + 0.5) / MAP_RES * WORLD - HALF, (j + 0.5) / MAP_RES * WORLD - HALF, o, true);
      const k = (j * MAP_RES + i) * 4;
      data.data[k] = o.r * 255; data.data[k + 1] = o.g * 255; data.data[k + 2] = o.b * 255; data.data[k + 3] = 255;
    }
  }
  mctx.putImageData(data, 0, 0);
}

// minimap
const minimapEl = document.getElementById('minimap'), mapN = document.getElementById('map-n');
const mm = minimapEl.getContext('2d');
const MM = 110, MM_RANGE = 60;
function drawArrow(ctx, x, y, rot, size) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, -size); ctx.lineTo(size * 0.75, size * 0.75); ctx.lineTo(0, size * 0.35); ctx.lineTo(-size * 0.75, size * 0.75);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}
function drawMinimap() {
  const k = (MM / 2) / MM_RANGE;
  mm.setTransform(2, 0, 0, 2, 0, 0);   // canvas is 220px, drawn in 110px units (sharper on phones)
  mm.clearRect(0, 0, MM, MM);
  mm.save();
  mm.beginPath(); mm.arc(MM / 2, MM / 2, MM / 2, 0, Math.PI * 2); mm.clip();
  mm.fillStyle = '#14456b'; mm.fillRect(0, 0, MM, MM);
  mm.translate(MM / 2, MM / 2);
  mm.rotate(cam.yaw);
  mm.imageSmoothingEnabled = true;
  const s = WORLD * k;
  mm.drawImage(mapImg, -(player.x + HALF) * k, -(player.z + HALF) * k, s, s);
  mm.restore();
  // temples
  for (const p of [...SITES, SUMMIT, emberSite()]) {
    mm.fillStyle = p === SUMMIT ? '#ff7ad9' : p.id === 'ember' ? '#ff5a2a' : '#ffd84a';
    const dx = (p.x - player.x) * k, dz = (p.z - player.z) * k;
    const c = Math.cos(cam.yaw), s2 = Math.sin(cam.yaw);
    const x = dx * c - dz * s2, y = dx * s2 + dz * c;
    if (Math.hypot(x, y) < MM / 2 - 4) mm.fillRect(MM / 2 + x - 4, MM / 2 + y - 4, 8, 8);
  }
  {   // waterfall
    const dx = (wf.base.x - player.x) * k, dz = (wf.base.z - player.z) * k;
    const c = Math.cos(cam.yaw), s2 = Math.sin(cam.yaw);
    const x = dx * c - dz * s2, y = dx * s2 + dz * c;
    if (Math.hypot(x, y) < MM / 2 - 4) { mm.fillStyle = '#5ac8ff'; mm.beginPath(); mm.arc(MM / 2 + x, MM / 2 + y, 4, 0, 6.283); mm.fill(); mm.strokeStyle = '#fff'; mm.lineWidth = 1.5; mm.stroke(); }
  }
  for (const l of crocLakes) {   // crocodile lakes
    const dx = (l.cx - player.x) * k, dz = (l.cz - player.z) * k;
    const c = Math.cos(cam.yaw), s2 = Math.sin(cam.yaw);
    const x = dx * c - dz * s2, y = dx * s2 + dz * c;
    if (Math.hypot(x, y) < MM / 2 - 4) drawCrocIcon(mm, MM / 2 + x, MM / 2 + y, 0.55);
  }
  if (zombies) for (const z of zombies.zombies) {   // zombies close by show as red dots
    if (!z.alive) continue;
    const dx = (z.x - player.x) * k, dz = (z.z - player.z) * k;
    const c = Math.cos(cam.yaw), s2 = Math.sin(cam.yaw);
    const x = dx * c - dz * s2, y = dx * s2 + dz * c;
    if (Math.hypot(x, y) < MM / 2 - 4) { mm.fillStyle = '#ff2a2a'; mm.beginPath(); mm.arc(MM / 2 + x, MM / 2 + y, 3, 0, 6.283); mm.fill(); }
  }
  if (ember) for (const z of [...ember.goblins.zombies, ...(ember.titan.alive ? [ember.titan] : [])]) {   // goblins (red) and Thor (big orange dot) close by
    if (z.alive === false) continue;
    const dx = (z.x - player.x) * k, dz = (z.z - player.z) * k;
    const c = Math.cos(cam.yaw), s2 = Math.sin(cam.yaw);
    const x = dx * c - dz * s2, y = dx * s2 + dz * c;
    if (Math.hypot(x, y) < MM / 2 - 4) { mm.fillStyle = z === ember.titan ? '#ff8a1a' : '#ff2a2a'; mm.beginPath(); mm.arc(MM / 2 + x, MM / 2 + y, z === ember.titan ? 5 : 3, 0, 6.283); mm.fill(); }
  }
  {   // Sky Island
    const dx = (SKY_ISLE.x - player.x) * k, dz = (SKY_ISLE.z - player.z) * k;
    const c = Math.cos(cam.yaw), s2 = Math.sin(cam.yaw);
    const x = dx * c - dz * s2, y = dx * s2 + dz * c;
    if (Math.hypot(x, y) < MM / 2 - 4) { mm.strokeStyle = '#fff'; mm.lineWidth = 2; mm.beginPath(); mm.arc(MM / 2 + x, MM / 2 + y, 6, 0, 6.283); mm.stroke(); }
  }
  for (const f of friendsOnMap()) {
    const dx = (f.x - player.x) * k, dz = (f.z - player.z) * k;
    const c = Math.cos(cam.yaw), s2 = Math.sin(cam.yaw);
    let x = dx * c - dz * s2, y = dx * s2 + dz * c;
    const d = Math.hypot(x, y), rim = MM / 2 - 6;
    if (d > rim) { x *= rim / d; y *= rim / d; }
    mm.fillStyle = '#3ff0ff'; mm.strokeStyle = '#000'; mm.lineWidth = 1.5;
    mm.beginPath(); mm.arc(MM / 2 + x, MM / 2 + y, 4.5, 0, 6.283); mm.fill(); mm.stroke();
  }
  drawArrow(mm, MM / 2, MM / 2, 0, 7);
}
// co-op friends who are out in the open world
function friendsOnMap() {
  return coop.friends().filter(f => f.state && (f.state.flags & FLAG.playing) && f.state.zone === 0).map(f => ({ name: f.name, x: f.state.x, z: f.state.z }));
}
// little green crocodile marker for the maps
function drawCrocIcon(c, x, y, k) {
  c.save(); c.translate(x, y); c.scale(k, k);
  c.fillStyle = '#2f9e44'; c.strokeStyle = '#fff'; c.lineWidth = 2.4; c.lineJoin = 'round';
  c.beginPath(); c.moveTo(-15, 0); c.lineTo(-6, -4); c.lineTo(8, -5); c.lineTo(15, -2.5); c.lineTo(15, 2.5); c.lineTo(8, 5); c.lineTo(-6, 4); c.closePath(); c.stroke(); c.fill();
  c.fillStyle = '#fff'; c.beginPath(); c.arc(9, -2.2, 1.4, 0, 6.283); c.fill();
  c.restore();
}

// full map
const bigmap = document.getElementById('bigmap');
const bmCanvas = document.getElementById('bigmap-canvas');
const bm = bmCanvas.getContext('2d');
const BM = 640;
const bigBase = document.createElement('canvas');
bigBase.width = bigBase.height = BM;
{
  const c = bigBase.getContext('2d');
  c.imageSmoothingEnabled = true;
  c.drawImage(mapImg, 0, 0, BM, BM);
  c.font = 'bold 20px Georgia, serif';
  c.textAlign = 'center';
  c.lineJoin = 'round';
  for (const r of REGIONS) {
    const x = (r.cx + HALF) / WORLD * BM, y = (r.cz + HALF) / WORLD * BM;
    c.lineWidth = 5; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText(r.name, x, y);
    c.fillStyle = '#fff'; c.fillText(r.name, x, y);
  }
  c.fillStyle = '#ffd84a'; c.strokeStyle = '#000';
  for (const s of SITES) {
    const x = (s.x + HALF) / WORLD * BM, y = (s.z + HALF) / WORLD * BM;
    c.lineWidth = 2; c.fillRect(x - 6, y + 6, 12, 12); c.strokeRect(x - 6, y + 6, 12, 12);
  }
  {   // Sith Temple on Emberpeak (boss arena)
    const e = emberSite(), x = (e.x + HALF) / WORLD * BM, y = (e.z + HALF) / WORLD * BM;
    c.fillStyle = '#ff5a2a'; c.strokeStyle = '#000'; c.lineWidth = 2;
    c.fillRect(x - 7, y - 7, 14, 14); c.strokeRect(x - 7, y - 7, 14, 14);
    c.font = 'bold 13px sans-serif'; c.textAlign = 'center';
    c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText(e.name, x, y - 12);
    c.fillStyle = '#fff'; c.fillText(e.name, x, y - 12);
  }
  {   // Monkey Temple on the highest peak
    const x = (SUMMIT.x + HALF) / WORLD * BM, y = (SUMMIT.z + HALF) / WORLD * BM;
    c.fillStyle = '#ff7ad9'; c.strokeStyle = '#000'; c.lineWidth = 2;
    c.fillRect(x - 7, y - 7, 14, 14); c.strokeRect(x - 7, y - 7, 14, 14);
    c.font = 'bold 13px sans-serif'; c.textAlign = 'center';
    c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText(SUMMIT.name, x, y - 12);
    c.fillStyle = '#fff'; c.fillText(SUMMIT.name, x, y - 12);
  }
  {   // waterfall marker
    const x = (wf.base.x + HALF) / WORLD * BM, y = (wf.base.z + HALF) / WORLD * BM;
    c.fillStyle = '#5ac8ff'; c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); c.arc(x, y, 7, 0, 6.283); c.fill(); c.stroke();
    c.font = 'bold 13px sans-serif'; c.textAlign = 'center';
    c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,.75)'; c.strokeText('Waterfall', x, y - 12);
    c.fillStyle = '#fff'; c.fillText('Waterfall', x, y - 12);
  }
  c.font = '11px sans-serif'; c.textAlign = 'left'; c.fillStyle = '#fff';
  c.fillText('Models: SibeYu (pagoda), Andriy Shekh (katana) - CC BY 4.0; Monster (crocodile) - CC BY-NC-ND 4.0', 8, BM - 8);
  c.textAlign = 'center';
  c.font = 'bold 22px Georgia, serif';
  c.lineWidth = 5; c.strokeStyle = '#000'; c.strokeText('N', BM - 24, 30);
  c.fillStyle = '#fff'; c.fillText('N', BM - 24, 30);
}
let bigOpen = false;
function openMap() {
  const size = Math.floor(Math.min(innerWidth, innerHeight - 30) * 0.92);
  bmCanvas.style.width = bmCanvas.style.height = size + 'px';
  bigmap.style.display = 'flex';
  bigOpen = true;
}
function closeMap() { bigmap.style.display = 'none'; bigOpen = false; }
minimapEl.addEventListener('touchstart', e => { e.preventDefault(); openMap(); }, { passive: false });
bigmap.addEventListener('touchstart', e => { e.preventDefault(); closeMap(); }, { passive: false });
function drawBigMap() {
  bm.drawImage(bigBase, 0, 0);
  const px = (player.x + HALF) / WORLD * BM, pz = (player.z + HALF) / WORLD * BM;
  for (const l of crocLakes) {
    const x = (l.cx + HALF) / WORLD * BM, y = (l.cz + HALF) / WORLD * BM;
    drawCrocIcon(bm, x, y, 1.15);
    bm.font = 'bold 13px sans-serif'; bm.textAlign = 'center'; bm.lineJoin = 'round';
    bm.lineWidth = 4; bm.strokeStyle = 'rgba(0,0,0,.75)'; bm.strokeText('Crocodiles', x, y - 14);
    bm.fillStyle = '#fff'; bm.fillText('Crocodiles', x, y - 14);
  }
  {   // the zombie island
    const x = (DARK.cx + HALF) / WORLD * BM, y = (DARK.cz + HALF) / WORLD * BM;
    bm.fillStyle = '#e63946'; bm.strokeStyle = '#fff'; bm.lineWidth = 2.5; bm.beginPath(); bm.arc(x, y, 7, 0, 6.283); bm.fill(); bm.stroke();
    bm.font = 'bold 13px sans-serif'; bm.textAlign = 'center'; bm.lineJoin = 'round';
    bm.lineWidth = 4; bm.strokeStyle = 'rgba(0,0,0,.75)'; bm.strokeText('Dark Island', x, y - 14);
    bm.fillStyle = '#fff'; bm.fillText('Dark Island', x, y - 14);
  }
  {   // Sky Island (eagle only)
    const x = (SKY_ISLE.x + HALF) / WORLD * BM, y = (SKY_ISLE.z + HALF) / WORLD * BM;
    bm.strokeStyle = '#fff'; bm.lineWidth = 3; bm.beginPath(); bm.arc(x, y, 9, 0, 6.283); bm.stroke();
    bm.font = 'bold 13px sans-serif'; bm.textAlign = 'center';
    bm.lineWidth = 4; bm.strokeStyle = 'rgba(0,0,0,.75)'; bm.strokeText('Sky Island', x, y - 15);
    bm.fillStyle = '#fff'; bm.fillText('Sky Island', x, y - 15);
  }
  for (const f of friendsOnMap()) {
    const x = (f.x + HALF) / WORLD * BM, y = (f.z + HALF) / WORLD * BM;
    bm.fillStyle = '#3ff0ff'; bm.strokeStyle = '#000'; bm.lineWidth = 2; bm.beginPath(); bm.arc(x, y, 7, 0, 6.283); bm.fill(); bm.stroke();
    bm.font = 'bold 13px sans-serif'; bm.textAlign = 'center'; bm.lineJoin = 'round';
    bm.lineWidth = 4; bm.strokeStyle = 'rgba(0,0,0,.75)'; bm.strokeText(f.name, x, y - 12);
    bm.fillStyle = '#9ff0ff'; bm.fillText(f.name, x, y - 12);
  }
  drawArrow(bm, px, pz, -cam.yaw, 11);
}

// ---------- Region banner ----------
const NR_DARK = REGIONS.length, NR_SKY = NR_DARK + 1;
const banner = document.getElementById('banner');
let curRegion = -1, bannerT = 0, regionCheck = 0;
const tmpS = { h: 0, biome: 0 };
function updateRegion(dt) {
  bannerT -= dt;
  if (bannerT <= 0) banner.style.opacity = 0;
  regionCheck -= dt;
  if (regionCheck > 0) return;
  regionCheck = 0.3;
  sample(player.x, player.z, tmpS, false);
  if (tmpS.h < 0.3 && !onSkyIsland()) return;
  const region = onSkyIsland() ? NR_SKY : isDark(player.x, player.z) ? NR_DARK : tmpS.biome;
  if (region !== curRegion) {
    curRegion = region;
    banner.textContent = (region === NR_SKY ? SKY_ISLE.name : region === NR_DARK ? DARK.name : REGIONS[region].name).toUpperCase();
    banner.style.opacity = 1;
    bannerT = 2.8;
  }
}

// ---------- Loop ----------
const hud = document.getElementById('hud');
let last = performance.now(), frames = 0, fpsT = 0, walkT = 0, mmT = 1;

function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ---------- Save / Load ----------
// Named save slots (see saves.js). A save holds position, health, coins, bag, weapons, powers, which trees were chopped and rocks smashed.
const canSave = () => !inSanctum && !fading;   // not inside the temple / cave or during a screen fade
function saveGame(name) {
  if (!canSave()) return 'fail';
  const trees = [], rocks = [];
  T.pine.forEach((t, i) => { if (t.cut) trees.push(i); });
  T.rock.forEach((t, i) => { if (t.broken) rocks.push(i); });
  const s = {
    v: 1, time: Date.now(),
    x: player.x, y: player.y, z: player.z, face: player.face, yaw: cam.yaw,
    hp, coins, wood, meat, stone, rocksSmashed, treesCut,
    owned: owned.slice(), slot, eagle: eaglePower, form: eagleForm, lion: lionPower, lionForm, cavePrize: cavePrizeTaken, rpg: rpg.save(),
    taken: temples.takenIds(), trees, rocks
  };
  return addSave(name, s);
}
function loadGame(s) {
  if (!s || s.v !== 1 || !isFinite(s.x) || !isFinite(s.z)) return false;
  player.x = s.x; player.z = s.z; player.y = isFinite(s.y) ? s.y : groundAt(s.x, s.z);
  player.vy = 0; player.face = s.face || 0; cam.yaw = s.yaw || 0;
  rpg.load(s.rpg); MAX_HP = rpg.maxHp(); stamina.value = rpg.maxStamina(); heroUi.bars();
  setHp(s.hp > 0 ? s.hp : MAX_HP);
  setCoins(s.coins | 0);
  wood = s.wood | 0; woodEl.textContent = 'WOOD: ' + wood;
  meat = s.meat | 0; meatEl.textContent = 'MEAT: ' + meat;
  stone = s.stone | 0; stoneEl.textContent = 'STONE: ' + stone;
  rocksSmashed = s.rocksSmashed | 0; treesCut = s.treesCut | 0;
  cavePrizeTaken = !!s.cavePrize;
  // weapons: the pistol (null) first, then everything that was picked up
  owned.length = 0; owned.push(null);
  for (const w of s.owned || []) if (w && WEAPONS[w] && !owned.includes(w)) owned.push(w);
  bagWeapons.textContent = 'WEAPONS: PISTOL' + owned.filter(Boolean).map(w => ', ' + WEAPONS[w].name).join('');
  equip(Math.max(0, Math.min(s.slot | 0, owned.length - 1)));
  temples.restore(s.taken || []);
  if (s.eagle && !eaglePower) {   // the Eagle power, without the pickup fanfare
    eaglePower = true; sanctum.gain();
    updateFormBtn();
  }
  if (s.eagle && s.form && !eagleForm) setEagle(true);   // saved while flying: continue as the eagle
  if (s.lion) { lionPower = true; cave.gain(); updateFormBtn(); }
  showPowers();
  if (s.lion && s.lionForm) setLion(true);
  // trees that were chopped stay gone, smashed rocks stay smashed
  for (const i of s.trees || []) if (T.pine[i]) T.pine[i].cut = true;
  for (const i of s.rocks || []) {
    const t = T.rock[i]; if (!t) continue;
    t.broken = true;
    Mx.compose(P.set(t.x, t.y, t.z), Q.identity(), S.set(0, 0, 0));
    rockMesh.setMatrixAt(i, Mx);
  }
  rockMesh.instanceMatrix.needsUpdate = true;
  if (treeLOD) treeLOD(player.x, player.z, true);
  return true;
}

// Panels with a text box or a scrolling list: keep their touches away from the game's window handlers,
// which call preventDefault (that would block typing, scrolling and clicks).
function keepNativeTouch(el) {
  for (const type of ['touchstart', 'touchmove']) el.addEventListener(type, e => e.stopPropagation(), { passive: true });
}

// ---------- Home screen ----------
// The world keeps running behind the title; the camera slowly circles the hero until PLAY (new game) or a save from the LOAD list is picked.
let started = false;
{
  const home = document.getElementById('home'), help = document.getElementById('home-help'), loadBtn = document.getElementById('home-load');
  const tap = (el, fn) => { el.addEventListener('touchstart', e => { e.preventDefault(); fn(); }, { passive: false }); el.addEventListener('click', fn); };
  const refreshLoad = () => { loadBtn.style.display = (listSaves() || []).length ? 'block' : 'none'; };
  refreshLoad();
  const begin = data => {
    if (started || !heroReady) return false;
    const loaded = !!data && loadGame(data);
    if (data && !loaded) return false;
    started = true; home.classList.add('gone'); document.body.classList.remove('home');
    audio.unlock(); audio.startAmbient(); audio.play('click');
    cam.elev = 0.35; if (!loaded) cam.yaw = player.face + Math.PI;
    setTimeout(() => { home.style.display = 'none'; }, 700);
    return true;
  };
  const loadPanel = document.getElementById('load-panel'), loadList = document.getElementById('load-list');
  const closeLoad = () => { loadPanel.classList.remove('open'); refreshLoad(); };
  const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text) n.textContent = text; return n; };
  function renderSaves() {   // newest first
    const list = (listSaves() || []).slice().reverse();
    loadList.textContent = '';
    if (!list.length) loadList.append(el('p', 'save-empty', 'NO SAVED GAMES'));
    for (const s of list) {
      const row = el('div', 'save-row'), pick = el('button', 'save-pick'), del = el('button', 'save-del', 'DELETE');
      const d = s.data || {}, when = d.time ? new Date(d.time).toLocaleString() : '';
      pick.append(el('b', '', s.name), el('small', '', [when, '\u25cf ' + (d.coins | 0)].filter(Boolean).join('  \u2022  ')));
      pick.addEventListener('click', () => { if (begin(s.data)) closeLoad(); });
      // deleting takes two taps: DELETE, then SURE? within three seconds
      let armed = 0;
      del.addEventListener('click', () => {
        if (armed && Date.now() - armed > 350) { deleteSave(s.id); renderSaves(); return; }
        if (armed) return;
        armed = Date.now(); del.textContent = 'SURE?'; del.classList.add('armed');
        setTimeout(() => { armed = 0; del.textContent = 'DELETE'; del.classList.remove('armed'); }, 3000);
      });
      row.append(pick, del); loadList.append(row);
    }
  }
  keepNativeTouch(loadPanel);
  tap(document.getElementById('home-play'), () => begin(null));
  tap(loadBtn, () => { renderSaves(); loadPanel.classList.add('open'); });
  document.getElementById('load-close').addEventListener('click', closeLoad);
  tap(document.getElementById('home-howto'), () => help.classList.add('open'));
  keepNativeTouch(help);   // so the long help text can be scrolled
  for (const id of ['help-x', 'help-close']) document.getElementById(id).addEventListener('click', () => help.classList.remove('open'));
}

// ---------- Pause / Resume ----------
let paused = false, resume = () => {};
{
  const pBtn = document.getElementById('btn-pause'), pPanel = document.getElementById('pause-panel');
  const tap = (el, fn) => { el.addEventListener('touchstart', e => { e.preventDefault(); fn(); }, { passive: false }); el.addEventListener('click', fn); };
  const setPause = on => {
    if (on && !started) return;
    audio.setPaused(on);   // silence while the pause menu is open or the app is in the background
    heroUi.panel.classList.remove('open');
    paused = on; pPanel.classList.toggle('open', on);
    if (on && saveBox.style.display !== 'flex') { exitBox.style.display = 'none'; pauseMain.style.display = 'flex'; }   // a half-typed save name survives switching apps
    if (!on) { saveBox.style.display = 'none'; pPanel.classList.remove('naming'); saveName.blur(); }
    if (!on) { input.mx = input.mz = 0; input.jump = input.fire = input.sprint = false; }
  };
  const saveBtn = document.getElementById('pause-save'), exitBox = document.getElementById('exit-box'), pauseMain = document.getElementById('pause-main');
  const saveBox = document.getElementById('save-box'), saveName = document.getElementById('save-name'), saveOk = document.getElementById('save-ok');
  const gfxBtn = document.getElementById('pause-quality');
  const sndBtn = document.getElementById('pause-sound');
  const sndLabel = () => {   // teal = on, dim grey = off
    sndBtn.textContent = 'SOUND: ' + (audio.muted ? 'OFF' : 'ON');
    sndBtn.classList.toggle('teal', !audio.muted); sndBtn.classList.toggle('mute', audio.muted);
  };
  sndLabel();
  tap(sndBtn, () => { audio.setMuted(!audio.muted); sndLabel(); audio.play('click'); });
  const gfxLabel = () => { gfxBtn.textContent = 'GRAPHICS: ' + gfx.mode.toUpperCase(); };
  gfxLabel();
  tap(gfxBtn, () => {   // AUTO -> HIGH -> LOW -> AUTO
    renderer.setPixelRatio(gfx.setMode(MODES[(MODES.indexOf(gfx.mode) + 1) % MODES.length]));
    try { localStorage.setItem('gfx', gfx.mode); } catch (e) {}
    gfxLabel();
  });
  tap(pBtn, () => setPause(true));
  keepNativeTouch(heroUi.panel);
  tap(heroUi.badge, () => {
    if (!started || paused) return;
    paused = true; input.mx = input.mz = 0; input.jump = input.fire = input.sprint = false; sprintBtn.classList.remove('active');
    heroUi.render(); heroUi.panel.classList.add('open');
  });
  document.getElementById('hero-close').addEventListener('click', () => setPause(false));
  resume = () => setPause(false);
  tap(document.getElementById('pause-resume'), () => setPause(false));
  const flash = (el, txt, ms = 1600) => { const old = el.dataset.t || (el.dataset.t = el.textContent); el.textContent = txt; clearTimeout(el._to); el._to = setTimeout(() => { el.textContent = old; }, ms); };
  // SAVE and SAVE & EXIT both ask for a name first; the next number is already filled in
  let exitAfter = false, saving = false;
  const openSave = (from, thenExit) => {
    if (!canSave()) { flash(from, "CAN'T SAVE HERE"); return; }
    exitAfter = thenExit; saving = false;
    saveName.value = nextName();
    saveOk.textContent = saveOk.dataset.t = thenExit ? 'SAVE & EXIT' : 'SAVE';
    pauseMain.style.display = exitBox.style.display = 'none'; saveBox.style.display = 'flex'; pPanel.classList.add('naming');
  };
  const closeSave = () => { saveName.blur(); saveBox.style.display = 'none'; pPanel.classList.remove('naming'); pauseMain.style.display = 'flex'; };
  const confirmSave = () => {
    if (saving) return;
    const r = saveGame(saveName.value);
    if (r !== 'ok') { flash(saveOk, r === 'used' ? 'NAME ALREADY USED' : "CAN'T SAVE HERE"); return; }
    saving = true; saveName.blur(); clearTimeout(saveOk._to); saveOk.textContent = 'SAVED \u2713';
    setTimeout(() => { if (exitAfter) exitGame(); else if (saveBox.style.display === 'flex') closeSave(); }, 700);
  };
  keepNativeTouch(saveBox);
  saveOk.addEventListener('click', confirmSave);
  document.getElementById('save-back').addEventListener('click', closeSave);
  saveName.addEventListener('focus', () => saveName.select());
  saveName.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') confirmSave(); });
  async function exitGame() {   // closes the Android app; in a browser it goes back to the title screen
    try { const { App } = await import('@capacitor/app'); await App.exitApp(); return; } catch (e) { /* not running inside the app */ }
    try { window.close(); } catch (e) {}
    location.reload();
  }
  tap(saveBtn, () => openSave(saveBtn, false));
  tap(document.getElementById('pause-exit'), () => { pauseMain.style.display = 'none'; exitBox.style.display = 'flex'; });
  tap(document.getElementById('exit-back'), () => { exitBox.style.display = 'none'; pauseMain.style.display = 'flex'; });
  tap(document.getElementById('exit-save'), () => openSave(document.getElementById('exit-save'), true));
  tap(document.getElementById('exit-now'), exitGame);
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPause(true); });
  addEventListener('keydown', e => { if (e.target !== saveName && (e.code === 'Escape' || e.code === 'KeyP')) setPause(!paused); });
}

// ---------- Co-op ----------
const motion = { moving: false, speed: 0, fire: false };
const zone = () => (inSanctum ? (curRoom === CAVE ? 2 : 1) : 0);   // friends only see each other in the same place
const coop = addCoop(scene, {
  keepNativeTouch, say,
  tap: (el, fn) => { el.addEventListener('touchstart', e => { e.preventDefault(); fn(); }, { passive: false }); el.addEventListener('click', fn); },
  state() {   // what the friends are told about this player
    const moving = motion.moving && !paused;
    const flags = (moving ? FLAG.move : 0) | (running ? FLAG.run : 0) | (player.onGround ? FLAG.ground : 0) | (eagleForm ? FLAG.eagle : 0) |
      (lionForm ? FLAG.lion : 0) | (motion.fire && !paused ? FLAG.fire : 0) | (started ? FLAG.playing : 0);
    return {
      x: player.x, y: player.y, z: player.z, face: player.face, vy: paused ? 0 : player.vy, speed: moving ? motion.speed : 0, flags, zone: zone(),
      level: rpg.level, outfit: wardrobe ? wardrobe.current : 'default', weapon: owned[slot] || null, swing: swingT,
      strike: striker.active ? [striker.move.id, striker.p, striker.hitP] : null, bites: pounces
    };
  },
  canGo: () => started && !inSanctum && !fading,
  goTo(x, y, z) {   // jump next to a friend
    resume();
    teleport(() => { player.x = x + 0.8; player.z = z + 0.8; player.y = Math.max(y, groundAt(player.x, player.z), 0.2); player.vy = 0; });
  }
});

function tick(now) {
  if (paused) { last = now; requestAnimationFrame(tick); return; }
  const rawDt = (now - last) / 1000, dt = Math.min(rawDt, 0.05);
  last = now;
  { const nr = gfx.update(rawDt); if (nr !== null) renderer.setPixelRatio(nr); }
  if (!started) { input.mx = input.mz = 0; input.jump = input.fire = input.sprint = false; cam.yaw += dt * 0.15; cam.elev = 0.22; }

  let mx = input.mx, mz = input.mz;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
  const vx = mx * cos + mz * sin;
  const vz = -mx * sin + mz * cos;
  running = input.sprint && (eagleForm || !stamina.tired);
  const speed = (eagleForm ? (running ? 19 : 13) : lionForm ? (running ? LION.run : LION.walk) : (running ? 14 : 8)) * rpg.speed();
  stamina.step(dt, running && !eagleForm && !fading && Math.hypot(input.mx, input.mz) > 0.05, rpg.maxStamina(), lionForm ? 0.6 : 1);
  stFill.style.width = (stamina.value / rpg.maxStamina() * 100) + '%'; stEl.classList.toggle('tired', stamina.tired);
  const fireOn = input.fire && !eagleForm && !lionForm && !inSanctum && !fading && !striker.active;
  if (fading) { mx = 0; mz = 0; }
  const moving = !fading && !striker.active && !swordCombo.active && Math.hypot(vx, vz) > 0.05;   // a punch / kick roots the player
  motion.moving = moving; motion.speed = moving ? speed * Math.min(1, Math.hypot(vx, vz)) : 0; motion.fire = fireOn;

  if (moving) {
    const step = speed * dt;
    const l = Math.hypot(vx, vz), ux = vx / l, uz = vz / l;
    const aloft = eagleForm && player.y > groundAt(player.x, player.z) + 1.2;   // an eagle in the air flies over cliffs and walls
    const onSky = !inSanctum && onSkyIsland();
    const free = (dx, dz) => {
      if (inSanctum) return true;
      const nx = player.x + dx * step, nz = player.z + dz * step;
      if (inSkyRock(nx, nz, player.y)) return false;   // cannot fly through the rock under the Sky Island
      if (aloft) return true;
      if (onSky) return eagleForm || (skyCanStep(nx, nz, player.y, player.x, player.z) && skyCanStep(nx + dx * 0.6, nz + dz * 0.6, player.y, player.x, player.z));   // no walking off the edge
      return canWalk(groundAt, SITES, player.x, player.z, dx, dz, player.y);
    };
    // blocked by a cliff / mountain / temple: slide along it. Try the wanted direction, then turn away in steps of
    // 30 degrees on both sides (so a steep mountain side never stops the player dead), and as a last resort walk downhill.
    let went = false;
    for (const a of [0, 0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
      const ca = Math.cos(a), sa = Math.sin(a), rx = ux * ca - uz * sa, rz = ux * sa + uz * ca;
      if (!free(rx, rz)) continue;
      const k = a === 0 ? 1 : 0.8 - Math.abs(a) * 0.15;   // sliding sideways is a little slower
      player.x += rx * step * k; player.z += rz * step * k; went = true; break;
    }
    if (went) blockedT = 0;
    else if (!onSky && (blockedT += dt) > 0.35) {   // boxed in on every side: slide down the slope so the player is never stuck
      const e = 0.8, gx = groundAt(player.x + e, player.z) - groundAt(player.x - e, player.z), gz = groundAt(player.x, player.z + e) - groundAt(player.x, player.z - e), gl = Math.hypot(gx, gz);
      if (gl > 0.05) { player.x -= gx / gl * step; player.z -= gz / gl * step; }
    }
    player.face = angleLerp(player.face, Math.atan2(vx, vz), Math.min(1, dt * 12));
  }
  const lim = HALF - 8;
  player.x = Math.max(-lim, Math.min(lim, player.x));
  player.z = Math.max(-lim, Math.min(lim, player.z));
  if (inSanctum) {   // round room: stay inside the walls, walk round the statue and braziers
    const rx = player.x - curRoom.x, rz = player.z - curRoom.z, rr = Math.hypot(rx, rz), RL = curRoom.R - 1.0;
    if (rr > RL) { player.x = curRoom.x + rx / rr * RL; player.z = curRoom.z + rz / rr * RL; }
    for (const s of (curRoom === CAVE ? cave.solids : sanctum.solids)) {
      const sx = player.x - s.x, sz = player.z - s.z, sd = Math.hypot(sx, sz), need = s.r + 0.4;
      if (sd < need) { const k = need / (sd || 1e-3); player.x = s.x + (sd ? sx * k : need); player.z = s.z + (sd ? sz * k : 0); }
    }
  }

  const ground = inSanctum ? curRoom.y : Math.max(floorAt(player.x, player.z, player.y), -1.2);
  if (eagleForm) {
    // eagle: hold JUMP to climb, let go to glide down; it lands when it touches the ground
    const want = input.jump ? 7 : (player.y > ground + 0.05 ? -3.2 : 0);
    player.vy += (want - player.vy) * Math.min(1, dt * 4);
    const before = player.y;
    player.y += player.vy * dt;
    player.y = Math.min(player.y, Math.max(ground + 70, SKY_ISLE.y + 45));
    if (inSkyRock(player.x, player.z, player.y)) { player.y = before; player.vy = Math.min(0, player.vy); }   // bumped into the underside
    if (player.y <= ground) { player.y = ground; player.vy = 0; player.onGround = true; }
    else player.onGround = false;
  } else {
    if (input.jump && player.onGround && !fading && !striker.active) { player.vy = lionForm ? LION.jump : 9; player.onGround = false; audio.play('jump'); }
    // stay glued to the ground when walking downhill instead of floating off it
    if (player.onGround && player.y > ground && player.y - ground < 0.7) player.y = ground;
    player.vy -= 25 * dt;
    player.y += player.vy * dt;
    if (player.y <= ground) { player.y = ground; player.vy = 0; player.onGround = true; }
    else player.onGround = false;
    if (inSanctum && player.y > curRoom.y + curRoom.H - 2.4) { player.y = curRoom.y + curRoom.H - 2.4; player.vy = Math.min(0, player.vy); }
  }

  let aimX = -sin, aimZ = -cos;
  const curW = owned[slot] ? WEAPONS[owned[slot]] : PISTOL;
  let aimPitch;   // only set in manual mode
  if (!curW.melee && aimManual) aimPitch = Math.max(-1.2, Math.min(1.2, ELEV_AIM - cam.elev));
  lockT = (curW.melee || aimManual) ? null : findAimTarget(aimX, aimZ, curW.speed * (curW.life || 1.2));
  if (lockT) {   // turn the shot toward the locked animal
    const ldx = lockT.x - player.x, ldz = lockT.z - player.z, lh = Math.hypot(ldx, ldz) || 1;
    aimX = ldx / lh; aimZ = ldz / lh;
  }
  if (lionForm) { lockT = null; if (input.fire) lionAttack(); lionStep(dt); }
  fireCd -= dt;
  if (fireOn) {
    player.face = angleLerp(player.face, Math.atan2(aimX, aimZ), Math.min(1, dt * 16));
    if (fireCd <= 0) {
      const w = curW;
      if (w.melee && owned[slot] === 'katana') { if (!striker.active) { swordCombo.press(stickDir(input.mx, input.mz)); audio.play('slash', 0.12); } }
      else if (w.melee) { swingT = 0; swingHit = false; audio.play('whoosh', 0.1); }
      else shoot(aimX, aimZ, w, lockT, aimPitch);
      fireCd = owned[slot] === 'katana' ? 0.03 : w.cd;
    }
  }
  if (swingT >= 0) { swingT += dt / SWING_TIME; if (swingT > 1) swingT = -1; }
  if (swingT >= 0.45 && !swingHit) { swingHit = true; meleeHit(owned[slot]); }
  combo.update(dt); kickSequence.update(dt); invT = Math.max(0, invT - dt); hpIdleT += dt;
  { const sr = striker.update(dt); if (sr.hit) resolveStrike(sr.hit); }
  if (owned[slot] !== 'katana' || fading || inSanctum || eagleForm || lionForm || striker.active) swordCombo.cancel();
  {
    const sw = swordCombo.update(dt);
    if (sw.started) swordStart(sw.started);
    if (sw.hit) swordStrike(sw.hit);
    if (swordCombo.active && swordCombo.stop <= 0) swordLunge(swordCombo.move, swordCombo.p, swordCombo.hitP, dt);
  }
  if (!inSanctum && !eagleForm && !fading && !onSkyIsland()) unstickPlayer();
  if (guard) {
    guard.collide(player);
    const g = guard.update(dt, player);
    if (g.hit && invT <= 0 && !fading && Math.abs(player.y - guard.y) < 2.5) hurtPlayer(g.hit.dmg, guard.x, guard.z);
    const fight = guard.ready && guard.alive && guard.aggro;
    if (fight && !guardTipShown) { guardTipShown = true; say('PUNCH / KICK  +  JOYSTICK DIRECTION = 8 DIFFERENT MOVES', 4); }
    if (fight !== bossShown) { bossShown = fight; if (fight) bossName.textContent = 'DEMON GUARDIAN'; if (!titanShown) bossEl.style.display = fight ? 'block' : 'none'; }
    if (fight) bossFill.style.width = (guard.hp / guard.maxHp * 100) + '%';
    if (hp < MAX_HP && hpIdleT > 4 && !fight) setHp(hp + MAX_HP * 0.08 * dt);   // slow recovery when the fight is over
  } else if (hp < MAX_HP && hpIdleT > 4) setHp(hp + MAX_HP * 0.08 * dt);
  if (comboShow > 0 && (comboShow -= dt) <= 0) comboEl.style.opacity = 0;
  const got = temples.update(dt, player);
  if (got) { pickUp(got); gainXp('temple'); }
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    const from = { x: b.mesh.position.x, y: b.mesh.position.y, z: b.mesh.position.z };
    b.mesh.position.x += b.vx * dt;
    b.mesh.position.z += b.vz * dt;
    b.mesh.position.y += (b.vy || 0) * dt;
    if (b.mesh.position.y < groundAt(b.mesh.position.x, b.mesh.position.z)) b.life = 0;   // hit the ground
    b.life -= dt;
    const to = { x: b.mesh.position.x, y: b.mesh.position.y, z: b.mesh.position.z };
    const animalHit = deer && deer.hitBullet(from, to, b.dmg, player.x, player.z);
    if (animalHit) {
      scene.remove(b.mesh);
      bullets.splice(i, 1);
      banner.textContent = animalHit.killed ? 'DEER DOWN' : 'DEER HIT';
      banner.style.opacity = 1;
      bannerT = 1.1;
      continue;
    }
    const crocHit = crocs && crocs.hitBullet(from, to, b.dmg);
    if (crocHit) {
      scene.remove(b.mesh); bullets.splice(i, 1);
      say(crocHit.killed ? 'CROCODILE DOWN' : 'CROCODILE HIT', 1);
      continue;
    }
    const zombieHit = zombies && zombies.hitBullet(from, to, b.dmg);
    if (zombieHit) {
      scene.remove(b.mesh); bullets.splice(i, 1);
      say(zombieHit.killed ? 'ZOMBIE DOWN  +1 COIN' : (zombieHit.head ? 'HEADSHOT!' : 'ZOMBIE HIT'), 1);
      continue;
    }
    const emberHit = ember && ember.hitBullet(from, to, b.dmg);
    if (emberHit) {
      scene.remove(b.mesh); bullets.splice(i, 1);
      say(emberHit.boss ? (emberHit.killed ? 'THOR DEFEATED' : emberHit.head ? 'HEADSHOT!' : 'THOR HIT') : (emberHit.killed ? 'GOBLIN DOWN  +1 COIN' : (emberHit.head ? 'HEADSHOT!' : 'GOBLIN HIT')), 1);
      continue;
    }
    if (Math.hypot(b.mesh.position.x - emberSite().x, b.mesh.position.z - emberSite().z) < EMBER_BLOCK_R - 1 && b.mesh.position.y < emberSite().h + 22) b.life = 0;   // the Sith Temple stops shots
    if (elephants && elephants.blocks(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z)) b.life = 0;   // elephants stop shots
    if (guard && guard.blocksShot(b.mesh.position)) {   // the demon shrugs shots off: only punches and kicks hurt him
      guard.spark(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z, 0.5); b.life = 0;
      say('THE DEMON SHRUGS OFF SHOTS  -  FIGHT HIM WITH PUNCH & KICK', 2.2);
    }
    if (SITES.some(s => Math.hypot(b.mesh.position.x - s.x, b.mesh.position.z - s.z) < TEMPLE_BLOCK_R - 1)) b.life = 0;
    if (b.life <= 0) { scene.remove(b.mesh); bullets.splice(i, 1); }
  }

  if (!inSanctum) flora(player.x, player.z);
  if (treeLOD) { treeLOD(player.x, player.z); treeLOD.tick(dt); }
  updateLogs(dt);
  updateChunks(dt);
  if (rabbits) rabbits.update(dt, player, running);
  if (deer) deer.update(dt, player, running);
  if (elephants) elephants.update(dt, player);
  if (crocs) {
    const bites = crocs.update(dt, player);
    if (!inSanctum && !fading && invT <= 0) for (const b of bites) { hurtPlayer(b.dmg, b.x, b.z, 'croc'); say('CROCODILE BITE!  -' + b.dmg, 1.2); break; }
  }
  if (zombies) {
    const zh = zombies.update(dt, player, camera, !inSanctum && !fading);
    if (!inSanctum && !fading && invT <= 0) for (const h of zh) { hurtPlayer(h.dmg, h.x, h.z, 'zombie'); say('ZOMBIE HIT!  -' + h.dmg, 1.2); break; }
  }
  if (ember) {
    const eh = ember.update(dt, player, camera, !inSanctum && !fading);
    if (!inSanctum && !fading && invT <= 0) for (const h of eh) { hurtPlayer(h.dmg, h.x, h.z, h.src); say(h.label + '  -' + h.dmg, 1.2); break; }
    const tf = !!ember.titan.fighting;
    if (tf !== titanShown) { titanShown = tf; if (tf) { bossName.textContent = ember.titan.name; bossEl.style.display = 'block'; } else if (!bossShown) bossEl.style.display = 'none'; }
    if (tf) bossFill.style.width = (ember.titan.hp / ember.titan.maxHp * 100) + '%';
  }
  updateCoins(dt);
  safeT -= dt;
  if (safeT <= 0 && !inSanctum && !fading && player.onGround && !eagleForm && player.y < SKY_ISLE.y - 20 && !isDark(player.x, player.z) && groundAt(player.x, player.z) > 1.2 && (!zombies || zombies.nearest(player.x, player.z) > 60) && (!ember || ember.nearest(player.x, player.z) > 60) && crocLakes.every(l => Math.hypot(l.cx - player.x, l.cz - player.z) > 70)) { lastSafe.x = player.x; lastSafe.z = player.z; safeT = 1; }
  wf.update(dt, player);
  darkIsland.update(player, inSanctum);
  clouds.update(dt, player.x, player.z);
  updateMeat(dt);
  {
    const cv = fading ? null : cave.update(dt, player, inSanctum && curRoom === CAVE);
    if (cv === 'enter') enterCave();
    else if (cv === 'exit') leaveCave();
    else if (cv === 'chest') openCaveChest();
    else if (cv === 'lion' && !lionPower) gainLion();
    else if (cv === 'near') say('SOMETHING IS HIDDEN BEHIND THE WATER...', 2.6);
    const ev = fading || curRoom === CAVE ? null : sanctum.update(dt, player, inSanctum);
    if (ev === 'enter') enterSanctum();
    else if (ev === 'exit') leaveSanctum();
    else if (ev === 'statue') gainEagle();
    else if (ev === 'sealed') say('THE DEMON GUARDIAN SEALS THE FIRE GATE  -  DEFEAT HIM', 2.5);
    else if (ev === 'near' && !eaglePower) say(guard && guard.alive ? 'A DEMON GUARDS THE FIRE GATE' : 'WALK THROUGH THE FIRE GATE', 2.5);
    else if (ev === 'near') say('THE FIRE GATE  -  EAGLE STATUE INSIDE', 2.2);
    if (eagle) eagle.update(dt, { x: player.x, y: player.y, z: player.z, face: player.face, vy: player.vy, flying: !player.onGround });
  }
  if (lion) lion.update(dt, { x: player.x, y: player.y, z: player.z, face: player.face, vy: player.vy, onGround: player.onGround, speed: moving ? speed * Math.min(1, Math.hypot(vx, vz)) : 0 });
  hero.visible = !eagleForm && !lionForm;
  hero.position.set(player.x, player.y, player.z);
  let spin = 0;   // spinning back-punch / back-kick: a full turn that ends facing the target when the blow lands
  if (!rig && striker.move && striker.move.spin) {   // (the rigged hero turns inside its own strike pose)
    const e = Math.min(1, striker.p / striker.hitP); spin = Math.PI * 2 * e * e * (3 - 2 * e); }
  if (swordCombo.move && swordCombo.move.spin) {   // spin / twin-arc slashes: a full turn that ends facing the target at impact
    const e = Math.min(1, swordCombo.p / swordCombo.hitP); spin += Math.PI * 2 * e * e * (3 - 2 * e); }
  hero.rotation.y = player.face + spin;
  if (moving && player.onGround) {
    const before = Math.floor(walkT / Math.PI);
    walkT += dt * (running ? 14 : 9);
    if (Math.floor(walkT / Math.PI) !== before && !inSanctum && !eagleForm) audio.play('step', 0.12);   // a footfall every half stride
  }
  const weaponId = owned[slot];
  const melee = !!weaponId && !!WEAPONS[weaponId].melee;
  const swordP = swordCombo.active ? swordPose(swordCombo.move, swordCombo.p, swordCombo.hitP) : null;
  const anim = { moving, sprint: running, onGround: player.onGround, fire: fireOn && !melee, noGun: !!weaponId, swing: swingT, sword: swordP, w: weaponId, strike: striker.active ? { move: striker.move, p: striker.p, hitP: striker.hitP } : null };
  if (rig) {
    rig.update(dt, anim);
  } else {
    const sw = moving && player.onGround ? Math.sin(walkT) * 0.8 : 0;
    legL.rotation.x = sw; legR.rotation.x = -sw;
    armL.rotation.x = -sw;
    armR.rotation.x = fireOn ? -1.45 - (aimPitch || 0) * 0.9 : sw;
    if (striker.active) { const e = Math.sin(Math.PI * striker.p); if (striker.move.kind === 'kick') legR.rotation.x = -1.5 * e; else armR.rotation.x = -1.6 * e; }
  }

  if (heldMesh) {
    heldMesh.visible = !striker.active;
    holdWeapon(heldMesh, hero, rig, weaponId, swingT, swordP && swordP.dir);
    // blade trail: only while the blade is moving fast (from the start of the wind-up to the end of the follow-through)
    const tr = swordCombo.active && swordCombo.stop <= 0 && swordCombo.p > 0.3 * swordCombo.hitP && swordCombo.p < 0.85;
    heldMesh.updateWorldMatrix(true, true);
    slashTrail.update(dt, tr, heldMesh.localToWorld(_tb.set(0, 0.45, 0)), heldMesh.localToWorld(_tt.set(0, 1.15, 0)), swordCombo.move && swordCombo.move.color);
  } else slashTrail.clear();
  coop.update(dt, zone(), camera);

  const orbit = Math.max(ELEV_LOW, cam.elev), ce = Math.cos(orbit), se = Math.sin(orbit);
  const eyeH = eagleForm ? 0.7 : 1.5, camD = cam.dist * (eagleForm ? 0.75 : lionForm ? 1.15 : 1) * (inSanctum ? 0.8 : 1);
  const cx = player.x + sin * camD * ce;
  const cz = player.z + cos * camD * ce;
  let cy = player.y + eyeH + 0.1 + se * camD;
  cy = Math.max(cy, groundAt(cx, cz) + 0.8, 0.5);
  if (onSkyIsland()) cy = Math.max(cy, (skyHeight(cx, cz) ?? -Infinity) + 0.8);
  // pull the camera in when a hill would hide the player
  const hy = player.y + eyeH;
  let k = 1;
  for (let i = 3; i <= 10; i++) {
    const f = i / 10;
    if (groundAt(player.x + (cx - player.x) * f, player.z + (cz - player.z) * f) + 0.3 > hy + (cy - hy) * f) { k = Math.max(0.25, f - 0.1); break; }
  }
  camera.position.set(player.x + (cx - player.x) * k, hy + (cy - hy) * k, player.z + (cz - player.z) * k);
  if (inSanctum) {   // keep the camera inside the round room
    const ox = camera.position.x - curRoom.x, oz = camera.position.z - curRoom.z, od = Math.hypot(ox, oz), OL = curRoom.R - 0.8;
    if (od > OL) { camera.position.x = curRoom.x + ox / od * OL; camera.position.z = curRoom.z + oz / od * OL; }
    camera.position.y = Math.max(curRoom.y + 0.6, Math.min(curRoom.y + curRoom.H - 0.6, camera.position.y));
  }
  if (camShake > 0.002) {
    camera.position.x += (Math.random() - 0.5) * camShake; camera.position.y += (Math.random() - 0.5) * camShake; camera.position.z += (Math.random() - 0.5) * camShake;
    camShake *= Math.max(0, 1 - dt * 9);
  } else camShake = 0;
  camera.lookAt(player.x, player.y + eyeH, player.z);
  if (cam.elev < ELEV_LOW) camera.rotateX(ELEV_LOW - cam.elev);   // look up

  if (lockEl) {
    if (lockT) {
      _lp.set(lockT.x, lockT.y + 0.9, lockT.z).project(camera);
      lockEl.style.display = _lp.z < 1 ? 'block' : 'none';
      lockEl.style.left = ((_lp.x + 1) / 2 * innerWidth) + 'px';
      lockEl.style.top = ((1 - _lp.y) / 2 * innerHeight) + 'px';
    } else lockEl.style.display = 'none';
  }
  if (xhairEl) {   // manual aim: crosshair where the shot will be 20 m ahead
    if (aimPitch !== undefined && started && !eagleForm && !lionForm && !inSanctum) {
      camera.updateMatrixWorld();
      _lp.set(player.x + aimX * 20, player.y + 1.25 + Math.tan(aimPitch) * 20, player.z + aimZ * 20).project(camera);
      const on = _lp.z < 1 && Math.abs(_lp.x) < 1.05 && Math.abs(_lp.y) < 1.05;
      xhairEl.style.display = on ? 'block' : 'none';
      xhairEl.style.left = ((_lp.x + 1) / 2 * innerWidth) + 'px';
      xhairEl.style.top = ((1 - _lp.y) / 2 * innerHeight) + 'px';
    } else xhairEl.style.display = 'none';
  }
  renderer.render(scene, camera);
  if ((mmT += dt) >= 1 / 15) { mmT = 0; drawMinimap(); }
  if (mapN) {   // the N badge rides the minimap rim at the true north (the map turns with the camera)
    const r = minimapEl.getBoundingClientRect(), rad = r.width / 2;
    mapN.style.transform = `translate(${r.left + rad + Math.sin(cam.yaw) * rad}px, ${r.top + rad - Math.cos(cam.yaw) * rad}px)`;
  }
  if (bigOpen) drawBigMap();
  updateRegion(dt);

  frames++; fpsT += dt;
  if (fpsT >= 0.5) { hud.textContent = 'FPS: ' + Math.round(frames / fpsT) + '  ' + gfx.mode.toUpperCase() + ' x' + gfx.ratio.toFixed(2); frames = 0; fpsT = 0; }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
