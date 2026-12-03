// Cutting small trees with a blade: the tree is hidden, a copy topples over and a stump remains.
import * as THREE from 'three';

const SMALL = 1.25;      // only trees up to this scale can be cut (bigger trunks are too thick)
const FALL_TIME = 1.1, STAY_TIME = 1.5;

export function makeTreeCutter(scene, groups) {
  const falling = [];
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), M = new THREE.Matrix4(), C = new THREE.Color();
  const stumpGeo = new THREE.CylinderGeometry(0.16, 0.22, 0.45, 6).translate(0, 0.22, 0);
  const stumpMat = new THREE.MeshLambertMaterial({ color: 0x9a6b3c });

  // copy of instance i built from the low-poly instanced meshes, base at the origin
  function lowPolyCopy(t, i, meshes) {
    const g = new THREE.Group();
    for (const m of meshes) {
      const color = m.material.color.clone();
      if (m.instanceColor) { m.getColorAt(i, C); color.multiply(C); }
      m.getMatrixAt(i, M);
      const part = new THREE.Mesh(m.geometry, new THREE.MeshLambertMaterial({ color }));
      M.decompose(part.position, part.quaternion, part.scale);
      part.position.set(0, 0, 0);
      g.add(part);
    }
    return g;
  }

  return {
    // cut the nearest small tree in front of the player; returns true if one was hit
    cut(player, dx, dz, range) {
      let best = null;
      for (const g of groups) {
        for (let i = 0; i < g.list.length; i++) {
          const t = g.list[i];
          if (t.cut || t.s > SMALL) continue;
          const ox = t.x - player.x, oz = t.z - player.z, d = Math.hypot(ox, oz);
          if (d > range + 0.4 || Math.abs(t.y - player.y) > 2) continue;
          if (d > 0.6 && (ox * dx + oz * dz) / d < 0.5) continue;
          if (!best || d < best.d) best = { g, i, t, d };
        }
      }
      if (!best) return false;
      const { g, i, t } = best;
      const lod = g.lod?.();
      const tree = lod ? lod.copy(t) : lowPolyCopy(t, i, g.meshes);
      t.cut = true;
      g.meshes.forEach(m => { m.setMatrixAt(i, ZERO); m.instanceMatrix.needsUpdate = true; });
      lod?.(player.x, player.z, true);

      const pivot = new THREE.Group();
      pivot.position.set(t.x, t.y + 0.35, t.z);
      pivot.add(tree);
      const stump = new THREE.Mesh(stumpGeo, stumpMat);
      stump.position.set(t.x, t.y - 0.05, t.z);
      stump.scale.setScalar(t.s);
      scene.add(pivot, stump);
      // topple away from the player
      falling.push({ pivot, axis: new THREE.Vector3(dz, 0, -dx).normalize(), age: 0 });
      return true;
    },
    update(dt) {
      for (let i = falling.length - 1; i >= 0; i--) {
        const f = falling[i];
        f.age += dt;
        const p = Math.min(1, f.age / FALL_TIME);
        f.pivot.quaternion.setFromAxisAngle(f.axis, p * p * 1.5);
        if (f.age > FALL_TIME + STAY_TIME) { scene.remove(f.pivot); falling.splice(i, 1); }
      }
    }
  };
}
