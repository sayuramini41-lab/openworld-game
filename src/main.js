import * as THREE from 'three';

// ---------- Renderer / Scene ----------
const SKY = 0x87ceeb;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 50, 220);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 300);
camera.rotation.order = 'YXZ';

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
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

const WORLD = 600;
const terrainGeo = new THREE.PlaneGeometry(WORLD, WORLD, 150, 150);
terrainGeo.rotateX(-Math.PI / 2);
const pos = terrainGeo.attributes.position;
const colors = new Float32Array(pos.count * 3);
const col = new THREE.Color();
for (let i = 0; i < pos.count; i++) {
  const h = heightAt(pos.getX(i), pos.getZ(i));
  pos.setY(i, h);
  if (h < -2) col.set(0xd8c27a);        // sand
  else if (h < 8) col.set(0x4f9d3a);    // grass
  else if (h < 14) col.set(0x7a7a7a);   // rock
  else col.set(0xffffff);               // snow
  colors.set([col.r, col.g, col.b], i * 3);
}
terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
terrainGeo.computeVertexNormals();
scene.add(new THREE.Mesh(terrainGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));

// Water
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

// ---------- Player ----------
const player = { x: 0, z: 0, yaw: 0, pitch: 0, speed: 8 };
const input = { mx: 0, mz: 0 };

// Keyboard (PC test walata)
const keys = {};
addEventListener('keydown', e => (keys[e.code] = true));
addEventListener('keyup', e => (keys[e.code] = false));

// Touch: left half = joystick, right half = look
const joyBase = document.getElementById('joy-base');
const joyKnob = document.getElementById('joy-knob');
let joyId = null, joyOx = 0, joyOy = 0;
let lookId = null, lookX = 0, lookY = 0;
const JOY_R = 50;

addEventListener('touchstart', e => {
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth / 2 && joyId === null) {
      joyId = t.identifier; joyOx = t.clientX; joyOy = t.clientY;
      joyBase.style.display = 'block';
      joyBase.style.left = joyOx + 'px';
      joyBase.style.top = joyOy + 'px';
    } else if (t.clientX >= innerWidth / 2 && lookId === null) {
      lookId = t.identifier; lookX = t.clientX; lookY = t.clientY;
    }
  }
}, { passive: false });

addEventListener('touchmove', e => {
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      let dx = t.clientX - joyOx, dy = t.clientY - joyOy;
      const len = Math.hypot(dx, dy);
      if (len > JOY_R) { dx = (dx / len) * JOY_R; dy = (dy / len) * JOY_R; }
      input.mx = dx / JOY_R;
      input.mz = dy / JOY_R;
      joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    } else if (t.identifier === lookId) {
      player.yaw -= (t.clientX - lookX) * 0.005;
      player.pitch -= (t.clientY - lookY) * 0.005;
      player.pitch = Math.max(-1.3, Math.min(1.3, player.pitch));
      lookX = t.clientX; lookY = t.clientY;
    }
  }
}, { passive: false });

const endTouch = e => {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyId = null; input.mx = 0; input.mz = 0;
      joyBase.style.display = 'none';
      joyKnob.style.transform = '';
    } else if (t.identifier === lookId) {
      lookId = null;
    }
  }
};
addEventListener('touchend', endTouch);
addEventListener('touchcancel', endTouch);

// ---------- Loop ----------
const hud = document.getElementById('hud');
let last = performance.now(), frames = 0, fpsT = 0;

function tick(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;

  let mx = input.mx, mz = input.mz;
  if (keys.KeyW) mz -= 1;
  if (keys.KeyS) mz += 1;
  if (keys.KeyA) mx -= 1;
  if (keys.KeyD) mx += 1;
  if (keys.ArrowLeft) player.yaw += 1.8 * dt;
  if (keys.ArrowRight) player.yaw -= 1.8 * dt;

  const len = Math.hypot(mx, mz);
  if (len > 1) { mx /= len; mz /= len; }

  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  player.x += (mx * cos + mz * sin) * player.speed * dt;
  player.z += (-mx * sin + mz * cos) * player.speed * dt;

  const lim = WORLD / 2 - 5;
  player.x = Math.max(-lim, Math.min(lim, player.x));
  player.z = Math.max(-lim, Math.min(lim, player.z));

  const ground = Math.max(heightAt(player.x, player.z), -3);
  camera.position.set(player.x, ground + 1.7, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);

  renderer.render(scene, camera);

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
