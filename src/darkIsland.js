// Dark Island scenery and mood: gravestones, a red moon, and the sky / fog / light turning dark as the player gets near.
import * as THREE from 'three';
import { DARK } from './world.js';

const NIGHT = new THREE.Color(0x120a1c);
const FAR = DARK.R + 70, NEAR = DARK.R;   // the darkness fades in between these distances from the island centre

export function addDarkIsland(scene, groundAt, { hemi, sun, water, sky }) {
  const day = new THREE.Color(sky), seaDay = water.material.color.clone(), seaNight = new THREE.Color(0x14101f);
  const hemiDay = hemi.color.clone(), groundDay = hemi.groundColor.clone(), sunDay = sun.color.clone();
  const hemiNight = new THREE.Color(0x8d7fc0), groundNight = new THREE.Color(0x1a1420), sunNight = new THREE.Color(0xff8a80);
  const hemiI = hemi.intensity, sunI = sun.intensity;

  // gravestones (one instanced mesh)
  let s = 5151;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const COUNT = 60;
  const graves = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 1.5, 0.25).translate(0, 0.6, 0), new THREE.MeshLambertMaterial({ color: 0x77737f }), COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), k = new THREE.Vector3();
  for (let i = 0; i < COUNT; i++) {
    const a = rnd() * 6.283, d = 6 + Math.sqrt(rnd()) * (DARK.R - 14);
    const x = DARK.cx + Math.cos(a) * d, z = DARK.cz + Math.sin(a) * d;
    q.setFromEuler(e.set((rnd() - 0.5) * 0.35, rnd() * 6.283, (rnd() - 0.5) * 0.35));
    m.compose(p.set(x, groundAt(x, z), z), q, k.setScalar(0.7 + rnd() * 0.6));
    graves.setMatrixAt(i, m);
  }
  scene.add(graves);

  const moon = new THREE.Mesh(new THREE.SphereGeometry(7, 16, 12), new THREE.MeshBasicMaterial({ color: 0xd8503c, fog: false, transparent: true }));
  moon.position.set(DARK.cx + 40, 75, DARK.cz + 90);
  moon.visible = false;
  scene.add(moon);

  let last = 0;
  return {
    // indoors = inside the sanctum / cave, which set their own lights
    update(player, indoors) {
      const d = Math.hypot(player.x - DARK.cx, player.z - DARK.cz);
      const t = indoors ? 0 : Math.max(0, Math.min(1, (FAR - d) / (FAR - NEAR)));
      if (indoors) { last = 0; return; }
      if (t === 0 && last === 0) return;
      last = t;
      scene.background.copy(day).lerp(NIGHT, t);
      scene.fog.color.copy(scene.background);
      scene.fog.near = 60 - 40 * t; scene.fog.far = 260 - 110 * t;
      water.material.color.copy(seaDay).lerp(seaNight, t);
      hemi.color.copy(hemiDay).lerp(hemiNight, t); hemi.groundColor.copy(groundDay).lerp(groundNight, t);
      sun.color.copy(sunDay).lerp(sunNight, t);
      hemi.intensity = hemiI + (0.9 - hemiI) * t; sun.intensity = sunI + (0.55 - sunI) * t;
      moon.visible = t > 0.05; moon.material.opacity = t;
    }
  };
}
