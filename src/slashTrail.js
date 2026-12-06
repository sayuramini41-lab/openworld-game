// Glowing blade trail: a ribbon between the sword's base and tip over the last few frames, fading to black
// (additive blending, so black = invisible, no alpha channel needed).
import * as THREE from 'three';

export function createSlashTrail(scene, segments = 16) {
  const pos = new Float32Array(segments * 2 * 3), col = new Float32Array(segments * 2 * 3);
  const idx = [];
  for (let i = 0; i < segments - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true
  }));
  mesh.frustumCulled = false; mesh.visible = false; mesh.renderOrder = 5;
  scene.add(mesh);

  const pts = [];                    // newest first: { b: Vector3, t: Vector3, age }
  const color = new THREE.Color(0xbfe6ff);
  const LIFE = 0.22;                 // seconds a trail point lives

  return {
    mesh,
    // active: add the current blade position; base / tip: world positions of the blade's two ends
    update(dt, active, base, tip, hex) {
      for (const p of pts) p.age += dt;
      while (pts.length && pts[pts.length - 1].age > LIFE) pts.pop();
      if (active && base && tip) {
        if (hex !== undefined) color.set(hex);
        pts.unshift({ b: base.clone(), t: tip.clone(), age: 0 });
        if (pts.length > segments) pts.pop();
      }
      if (pts.length < 2) { mesh.visible = false; return; }
      mesh.visible = true;
      for (let i = 0; i < segments; i++) {
        const p = pts[Math.min(i, pts.length - 1)];
        const f = i < pts.length ? Math.max(0, 1 - p.age / LIFE) : 0, k = f * f;
        pos.set([p.b.x, p.b.y, p.b.z, p.t.x, p.t.y, p.t.z], i * 6);
        col.set([color.r * k * 0.5, color.g * k * 0.5, color.b * k * 0.5, color.r * k, color.g * k, color.b * k], i * 6);
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
    clear() { pts.length = 0; mesh.visible = false; }
  };
}
