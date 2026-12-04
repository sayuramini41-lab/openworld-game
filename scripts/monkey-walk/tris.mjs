// steep (wall) triangle samples in world space, per cell: list of y values
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
export async function steepSamples(path, USE, step = 0.3) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.read(path);
  const M = 2 * USE, cells = Array.from({ length: M * M }, () => null);
  const a = [0,0,0], b = [0,0,0], c = [0,0,0];
  const tf = (m, v) => [m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];
  let n = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh(); if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const mat = p.getMaterial()?.getName();
      if (mat === 'Leavs_01' || mat === 'Roots_01') continue;
      const pos = p.getAttribute('POSITION'), idx = p.getIndices();
      for (let t = 0; t < idx.getCount(); t += 3) {
        const A = tf(m, pos.getElement(idx.getScalar(t), a)), B = tf(m, pos.getElement(idx.getScalar(t+1), b)), C = tf(m, pos.getElement(idx.getScalar(t+2), c));
        const ux=B[0]-A[0],uy=B[1]-A[1],uz=B[2]-A[2],vx=C[0]-A[0],vy=C[1]-A[1],vz=C[2]-A[2];
        const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx, nl=Math.hypot(nx,ny,nz); if (nl < 1e-9) continue;
        if (Math.abs(ny / nl) >= 0.5) continue;                 // floors / ceilings are handled by the ray columns
        if (Math.min(A[0],B[0],C[0]) > USE || Math.max(A[0],B[0],C[0]) < -USE || Math.min(A[2],B[2],C[2]) > USE || Math.max(A[2],B[2],C[2]) < -USE) continue;
        const L = Math.max(Math.hypot(ux,uy,uz), Math.hypot(vx,vy,vz), Math.hypot(C[0]-B[0],C[1]-B[1],C[2]-B[2]));
        const k = Math.max(1, Math.ceil(L / step));
        for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) {
          const s = i / k, u = j / k;
          const x = A[0]+ux*s+vx*u, y = A[1]+uy*s+vy*u, z = A[2]+uz*s+vz*u;
          const ci = Math.floor(x + USE), cj = Math.floor(z + USE);
          if (ci < 0 || cj < 0 || ci >= M || cj >= M) continue;
          (cells[cj * M + ci] ||= []).push(y); n++;
        }
      }
    }
  }
  console.log('steep samples', n);
  return cells;
}
