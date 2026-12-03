import * as THREE from 'three';

// ---------- Renderer / Scene ----------
const SKY = 0x87ceeb;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 50, 220);

const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 300);

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xffffff, 0x446644, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(60, 100, 30);
scene.add(sun);

// ---------- Terrain (noise) ----------
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < 4; i++) {
    sum += vnoise(x * freq, y * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
function heightAt(x, z) {
  return (fbm(x * 0.012, z * 0.012) - 0.5) * 45;
}
function colorAtHeight(h, c) {
  if (h < -2) c.set(0xd8c27a);
  else if (h < 8) c.set(0x4f9d3a);
  else if (h < 14) c.set(0x7a7a7a);
  else c.set(0xffffff);
  return c;
}

const WORLD = 600;
const terrainGeo = new THREE.PlaneGeometry(WORLD, WORLD, 150, 150);
terrainGeo.rotateX(-Math.PI / 2);
const pos = terrainGeo.attributes.position;
const colors = new Float32Array(pos.count * 3);
const col = new THREE.Color();
for (let i = 0; i < pos.count; i++) {
  const h = heightAt(pos.getX(i), pos.getZ(i));
  pos.setY(i, h);
  colorAtHeight(h, col);
  colors.set([col.r, col.g, col.b], i * 3);
}
terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
terrainGeo.computeVertexNormals();
scene.add(new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

const water = new THREE.Mesh(
  new THREE.PlaneGeometry(WORLD, WORLD).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: 0x2a6fb0, transparent: true, opacity: 0.75 })
);
water.position.y = -3;
scene.add(water);

// ---------- Trees (instanced) ----------
const TREES = 500;
const trunkMesh = new THREE.InstancedMesh(
  new THREE.CylinderGeometry(0.25, 0.35, 2, 5).translate(0, 1, 0),
  new THREE.MeshLambertMaterial({ color: 0x6b4423 }), TREES);
const leafMesh = new THREE.InstancedMesh(
  new THREE.ConeGeometry(1.6, 4, 6).translate(0, 4, 0),
  new THREE.MeshLambertMaterial({ color: 0x1f6b2a }), TREES);
const m = new THREE.Matrix4();
let placed = 0;
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
while (placed < TREES) {
  const x = (rnd() - 0.5) * (WORLD - 20);
  const z = (rnd() - 0.5) * (WORLD - 20);
  const h = heightAt(x, z);
  if (h < -1 || h > 9) continue;
  const s = 0.8 + rnd() * 0.8;
  m.makeScale(s, s, s).setPosition(x, h, z);
  trunkMesh.setMatrixAt(placed, m);
  leafMesh.setMatrixAt(placed, m);
  placed++;
}
scene.add(trunkMesh, leafMesh);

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

// ---------- Player ----------
function findSpawn() {
  for (let r = 0; r < 280; r += 4) {
    for (let a = 0; a < 6.28; a += 0.4) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const h = heightAt(x, z);
      if (h > 0.5 && h < 6) return { x, z };
    }
  }
  return { x: 0, z: 0 };
}
const sp = findSpawn();
const player = { x: sp.x, y: heightAt(sp.x, sp.z), z: sp.z, face: 0, vy: 0, onGround: true };
const cam = { yaw: 0, elev: 0.35, dist: 5.5 };
const input = { mx: 0, mz: 0, jump: false, sprint: false, fire: false };

// ---------- Touch controls ----------
const joyBase = document.getElementById('joy-base');
const joyKnob = document.getElementById('joy-knob');
const JOY_R = 55;
let joyId = null, joyCx = 0, joyCy = 0;
let lookId = null, lookX = 0, lookY = 0;

const onButton = t => t.target && t.target.closest && t.target.closest('.btn');

function joyUpdate(t) {
  let dx = t.clientX - joyCx, dy = t.clientY - joyCy;
  const len = Math.hypot(dx, dy);
  if (len > JOY_R) { dx = (dx / len) * JOY_R; dy = (dy / len) * JOY_R; }
  let nx = dx / JOY_R, ny = dy / JOY_R;
  if (Math.hypot(nx, ny) < 0.1) { nx = 0; ny = 0; }
  input.mx = nx; input.mz = ny;
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
}

addEventListener('touchstart', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (onButton(t)) continue;
    const r = joyBase.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (joyId === null && Math.hypot(t.clientX - cx, t.clientY - cy) < 110) {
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
      cam.elev = Math.max(0.05, Math.min(1.1, cam.elev));
      lookX = t.clientX; lookY = t.clientY;
    }
  }
}, { passive: false });

const endTouch = e => {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyId = null; input.mx = 0; input.mz = 0;
      joyKnob.style.transform = '';
    } else if (t.identifier === lookId) {
      lookId = null;
    }
  }
};
addEventListener('touchend', endTouch);
addEventListener('touchcancel', endTouch);

// Buttons
function holdBtn(id, key) {
  const el = document.getElementById(id);
  el.addEventListener('touchstart', e => { e.preventDefault(); input[key] = true; el.classList.add('on'); }, { passive: false });
  const up = () => { input[key] = false; el.classList.remove('on'); };
  el.addEventListener('touchend', up);
  el.addEventListener('touchcancel', up);
}
holdBtn('btn-jump', 'jump');
holdBtn('btn-fire', 'fire');

const sprintBtn = document.getElementById('btn-sprint');
sprintBtn.addEventListener('touchstart', e => {
  e.preventDefault();
  input.sprint = !input.sprint;
  sprintBtn.classList.toggle('active', input.sprint);
}, { passive: false });

addEventListener('contextmenu', e => e.preventDefault());
addEventListener('gesturestart', e => e.preventDefault());

// ---------- Bullets ----------
const bulletGeo = new THREE.SphereGeometry(0.12, 6, 6);
const bulletMat = new THREE.MeshBasicMaterial({ color: 0xffe14a });
const bullets = [];
let fireCd = 0;
function shoot(dirx, dirz) {
  const b = new THREE.Mesh(bulletGeo, bulletMat);
  b.position.set(player.x + dirx * 0.9, player.y + 1.25, player.z + dirz * 0.9);
  scene.add(b);
  bullets.push({ mesh: b, vx: dirx * 70, vz: dirz * 70, life: 1.2 });
}

// ---------- Minimap ----------
const mmCanvas = document.getElementById('minimap');
const mm = mmCanvas.getContext('2d');
const MM = 110, MM_RANGE = 60;
const mapRes = 150;
const mapImg = document.createElement('canvas');
mapImg.width = mapImg.height = mapRes;
{
  const mctx = mapImg.getContext('2d');
  const data = mctx.createImageData(mapRes, mapRes);
  const c = new THREE.Color();
  for (let j = 0; j < mapRes; j++) {
    for (let i = 0; i < mapRes; i++) {
      const x = (i / mapRes - 0.5) * WORLD, z = (j / mapRes - 0.5) * WORLD;
      const h = heightAt(x, z);
      if (h < -3) c.set(0x2a6fb0); else colorAtHeight(h, c);
      const k = (j * mapRes + i) * 4;
      data.data[k] = c.r * 255; data.data[k + 1] = c.g * 255; data.data[k + 2] = c.b * 255; data.data[k + 3] = 255;
    }
  }
  mctx.putImageData(data, 0, 0);
}
function drawMinimap() {
  const k = (MM / 2) / MM_RANGE;
  mm.clearRect(0, 0, MM, MM);
  mm.save();
  mm.beginPath(); mm.arc(MM / 2, MM / 2, MM / 2, 0, Math.PI * 2); mm.clip();
  mm.fillStyle = '#12304a'; mm.fillRect(0, 0, MM, MM);
  mm.translate(MM / 2, MM / 2);
  mm.rotate(cam.yaw);
  const s = WORLD * k;
  mm.imageSmoothingEnabled = false;
  mm.drawImage(mapImg, -(player.x + WORLD / 2) * k, -(player.z + WORLD / 2) * k, s, s);
  mm.restore();
  mm.fillStyle = '#fff';
  mm.strokeStyle = '#000';
  mm.lineWidth = 1;
  mm.beginPath();
  mm.moveTo(MM / 2, MM / 2 - 8);
  mm.lineTo(MM / 2 + 6, MM / 2 + 6);
  mm.lineTo(MM / 2, MM / 2 + 3);
  mm.lineTo(MM / 2 - 6, MM / 2 + 6);
  mm.closePath(); mm.fill(); mm.stroke();
}

// ---------- Loop ----------
const hud = document.getElementById('hud');
let last = performance.now(), frames = 0, fpsT = 0, walkT = 0;

function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  let mx = input.mx, mz = input.mz;
  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }
  const sin = Math.sin(cam.yaw), cos = Math.cos(cam.yaw);
  const vx = mx * cos + mz * sin;
  const vz = -mx * sin + mz * cos;
  const speed = input.sprint ? 14 : 8;
  const moving = Math.hypot(vx, vz) > 0.05;

  if (moving) {
    const nx = player.x + vx * speed * dt;
    const nz = player.z + vz * speed * dt;
    if (heightAt(nx, nz) > -2.5) { player.x = nx; player.z = nz; }
    player.face = angleLerp(player.face, Math.atan2(vx, vz), Math.min(1, dt * 12));
  }
  const lim = WORLD / 2 - 5;
  player.x = Math.max(-lim, Math.min(lim, player.x));
  player.z = Math.max(-lim, Math.min(lim, player.z));

  const ground = Math.max(heightAt(player.x, player.z), -3);
  if (input.jump && player.onGround) { player.vy = 9; player.onGround = false; }
  player.vy -= 25 * dt;
  player.y += player.vy * dt;
  if (player.y <= ground) { player.y = ground; player.vy = 0; player.onGround = true; }
  else player.onGround = false;

  const aimX = -sin, aimZ = -cos;
  fireCd -= dt;
  if (input.fire) {
    player.face = angleLerp(player.face, Math.atan2(aimX, aimZ), Math.min(1, dt * 16));
    if (fireCd <= 0) { shoot(aimX, aimZ); fireCd = 0.16; }
  }
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.mesh.position.x += b.vx * dt;
    b.mesh.position.z += b.vz * dt;
    b.life -= dt;
    if (b.life <= 0) { scene.remove(b.mesh); bullets.splice(i, 1); }
  }

  hero.position.set(player.x, player.y, player.z);
  hero.rotation.y = player.face;
  if (moving && player.onGround) walkT += dt * (input.sprint ? 14 : 9);
  const sw = moving && player.onGround ? Math.sin(walkT) * 0.8 : 0;
  legL.rotation.x = sw; legR.rotation.x = -sw;
  armL.rotation.x = -sw;
  armR.rotation.x = input.fire ? -1.45 : sw;

  const ce = Math.cos(cam.elev), se = Math.sin(cam.elev);
  const cx = player.x + sin * cam.dist * ce;
  const cz = player.z + cos * cam.dist * ce;
  let cy = player.y + 1.6 + se * cam.dist;
  cy = Math.max(cy, heightAt(cx, cz) + 0.6, -2);
  camera.position.set(cx, cy, cz);
  camera.lookAt(player.x, player.y + 1.5, player.z);

  renderer.render(scene, camera);
  drawMinimap();

  frames++; fpsT += dt;
  if (fpsT >= 0.5) { hud.textContent = 'FPS: ' + Math.round(frames / fpsT); frames = 0; fpsT = 0; }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
