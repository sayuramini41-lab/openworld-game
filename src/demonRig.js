// Auto-rig for the demon guardian (public/models/demon.glb).
// The model is a plain static mesh (no skeleton, no clips), so a skeleton is built here from measurements of the
// model (A-pose, ~525 units tall, faces +Z, his left is +X) and every vertex is skinned to the nearest bones by
// distance. Then poseDemon() moves the bones: arms swing, he punches (jab / hook) and kicks with real limbs, the
// legs walk, he reels when hit. Only three.js is needed (no DOM), so it also runs in plain node (scripts/test-demon.mjs).
import * as THREE from 'three';

// ---- joints, in model units (measured from the mesh) ----
const J = {
  hips: [0, 250, 0], spine: [0, 305, 0], head: [0, 405, 0],
  shoulder: [84, 372, 0], elbow: [102, 262, -4], wrist: [98, 178, 0],
  hip: [36, 245, 0], knee: [40, 135, 4], ankle: [47, 15, 0], toe: [50, -35, 32]
};
const mir = p => [-p[0], p[1], p[2]];

// A rig spec = bones + skinning segments + a softness term. makeSpec() builds one from a set of joints (any model:
// the demon below, or the Fire Titan in thor.js), `r` holds the capsule radii of the body parts (model units).
export function makeSpec(j, r, eps = 7) {
  const bones = [
    ['hips', null, j.hips], ['spine', 'hips', j.spine], ['head', 'spine', j.head],
    ['armL', 'spine', j.shoulder], ['foreL', 'armL', j.elbow],
    ['armR', 'spine', mir(j.shoulder)], ['foreR', 'armR', mir(j.elbow)],
    ['thighL', 'hips', j.hip], ['shinL', 'thighL', j.knee],
    ['thighR', 'hips', mir(j.hip)], ['shinR', 'thighR', mir(j.knee)]
  ];
  const segs = [
    ['hips', ...r.hips], ['spine', ...r.spine], ['head', ...r.head],
    ...['L', 'R'].flatMap(s => {
      const m = s === 'L' ? p => p : mir;
      return [
        ['arm' + s, m(j.shoulder), m(j.elbow), r.arm], ['fore' + s, m(j.elbow), m(j.hand), r.fore],
        ['thigh' + s, m(j.hip), m(j.knee), r.thigh], ['shin' + s, m(j.knee), m(j.ankle), r.shin], ['shin' + s, m(j.ankle), m(j.toe), r.foot]
      ];
    })
  ];
  return { J: j, BONES: bones, SEGS: segs, eps };
}
const DEMON = makeSpec({ ...J, hand: [97, 150, 2] }, {
  hips: [[0, 232, 0], [0, 268, 0], 52], spine: [[0, 268, 0], [0, 395, 0], 46], head: [[0, 405, 0], [0, 485, 0], 34],
  arm: 24, fore: 22, thigh: 32, shin: 28, foot: 30
});

function segDist(p, a, b) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const apx = p[0] - a[0], apy = p[1] - a[1], apz = p[2] - a[2];
  const l2 = abx * abx + aby * aby + abz * abz || 1;
  const t = Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / l2));
  return Math.hypot(apx - abx * t, apy - aby * t, apz - abz * t);
}

// the weights of one vertex: { boneName: weight } (top 3, sums to 1)
export function skinWeights(p, cloth = false, spec = DEMON) {
  const best = {};
  for (const [bone, a, b, r] of spec.SEGS) {
    let d = Math.max(0, segDist(p, a, b) - r);
    if (cloth && bone.startsWith('thigh')) d += 40 * spec.eps / 7;           // loose cloth follows the hips more than the legs
    const w = 1 / Math.pow(d + spec.eps, 4);
    best[bone] = Math.max(best[bone] || 0, w);
  }
  const top = Object.entries(best).sort((x, y) => y[1] - x[1]).slice(0, 3);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  return top.map(([bone, w]) => [bone, w / sum]);
}

// Turns every Mesh under `model` into a SkinnedMesh on one shared skeleton. Returns the rig.
export function rigDemon(model, spec = DEMON) {
  const { BONES } = spec;
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();

  // bones
  const bones = {}, list = [];
  for (const [name, parent, pos] of BONES) {
    const b = new THREE.Bone(); b.name = name;
    const pp = parent ? J_of(parent) : [0, 0, 0];
    b.position.set(pos[0] - pp[0], pos[1] - pp[1], pos[2] - pp[2]);
    bones[name] = b; list.push(b);
    if (parent) bones[parent].add(b);
  }
  function J_of(name) { return BONES.find(b => b[0] === name)[2]; }
  const index = Object.fromEntries(list.map((b, i) => [b.name, i]));
  const skeleton = new THREE.Skeleton(list);

  const old = [];
  model.traverse(o => { if (o.isMesh && !o.isSkinnedMesh) old.push(o); });
  const meshes = [], v = new THREE.Vector3();
  for (const mesh of old) {
    const geo = mesh.geometry.clone();
    geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));   // bake into model space
    const pos = geo.attributes.position, n = pos.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const cloth = /skirt/i.test(mesh.name);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(pos, i);
      const ws = skinWeights([v.x, v.y, v.z], cloth, spec);
      ws.forEach(([bone, w], k) => { si[i * 4 + k] = index[bone]; sw[i * 4 + k] = w; });
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const skinned = new THREE.SkinnedMesh(geo, mesh.material);
    skinned.name = mesh.name; skinned.frustumCulled = false;
    mesh.parent.remove(mesh);
    model.add(skinned);
    meshes.push(skinned);
  }
  // the root bone lives on the model; every skinned mesh binds to the same skeleton at the bind pose
  model.add(bones.hips);
  model.updateMatrixWorld(true);
  skeleton.calculateInverses();
  for (const sm of meshes) sm.bind(skeleton, new THREE.Matrix4());
  return { bones, skeleton, meshes };
}

// ---------------------------------------------------------------------------------------------------------------
// Poses. Axes (bone-local = model axes at rest): rotation.x < 0 swings a hanging limb FORWARD, rotation.x > 0 back;
// rotation.z > 0 swings his left limbs outward (right limbs: z < 0); rotation.y turns the body towards his left.
const sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const lerp = (a, b, t) => a + (b - a) * t;
const REST = { ax: 0, az: 0, el: 0, ty: 0 };

// extended / pulled-back poses of an attacking arm for side s (+1 his left, -1 his right)
function punchPose(move, s) {
  const hook = !!(move.aim && Math.abs(move.aim[0]) > 0.3);
  if (hook) return {
    p0: { ax: 0.15, az: s * 1.35, el: -1.35, ty: s * 0.7 },
    p1: { ax: -1.05, az: s * 0.25, el: -1.25, ty: -s * 0.95 }
  };
  return {
    p0: { ax: 0.55, az: s * 0.1, el: -2.0, ty: s * 0.45 },
    p1: { ax: -1.45, az: s * 0.05, el: -0.12, ty: -s * 0.45 }
  };
}
// kick: thigh / knee angles when the leg is chambered (p0) and when it lashes out (p1)
const KICK = { p0: { th: -1.0, kn: 1.9, lean: -0.45 }, p1: { th: -1.4, kn: 0.12, lean: -0.3 } };

// s: { t, walkT, walkW, state: 'idle'|'attack'|'stagger'|'dead', p, hitP, move, side, hitF (0..1 how hard he is reeling), air }
export function poseDemon(rig, s) {
  const B = rig.bones;
  for (const b of Object.values(B)) b.rotation.set(0, 0, 0);
  const t = s.t || 0, W = s.walkW || 0, ph = s.walkT || 0;

  // --- locomotion + breathing (always; attacks override the limbs they use) ---
  const sw = Math.sin(ph) * W;
  const breathe = Math.sin(t * 2.1);
  B.spine.rotation.x = 0.03 * breathe + 0.07 * W; B.spine.rotation.y = 0.12 * sw;
  B.head.rotation.x = -0.03 * breathe - 0.04 * W; B.head.rotation.y = -0.06 * sw;
  B.hips.rotation.y = -0.1 * sw;
  const idleArm = 0.07 + 0.025 * breathe, cs = Math.cos(ph);
  B.armL.rotation.x = 0.7 * sw;  B.armR.rotation.x = -0.7 * sw;            // arms swing against the legs
  B.thighL.rotation.x = -0.8 * sw; B.thighR.rotation.x = 0.8 * sw;
  B.shinL.rotation.x = 0.1 + 0.8 * W * Math.max(0, cs); B.shinR.rotation.x = 0.1 + 0.8 * W * Math.max(0, -cs);
  for (const [n, S] of [['L', 1], ['R', -1]]) {
    B['arm' + n].rotation.z = S * (idleArm + 0.12 * W);
    B['fore' + n].rotation.x = -0.15 - 0.7 * W;                              // elbows pump while he runs
  }

  if (s.state === 'dead') {
    for (const [s2, S] of [['L', 1], ['R', -1]]) {
      B['arm' + s2].rotation.set(0.5, 0, S * 0.7); B['fore' + s2].rotation.x = -0.5;
      B['thigh' + s2].rotation.set(-0.15, 0, S * 0.15); B['shin' + s2].rotation.x = 0.35;
    }
    B.head.rotation.x = -0.35;
    return;
  }

  if (s.state === 'stagger') {
    const f = Math.max(0, Math.min(1, s.hitF || 0)), air = s.air > 0 ? 1 : 0;
    B.spine.rotation.x = -0.35 * f; B.head.rotation.x = -0.55 * f; B.spine.rotation.y = 0.25 * f;
    for (const [s2, S] of [['L', 1], ['R', -1]]) {
      B['arm' + s2].rotation.set(0.7 * f, 0, S * (0.5 + 0.6 * air) * f);
      B['fore' + s2].rotation.x = -0.9 * f;
      B['thigh' + s2].rotation.x = (air ? -0.5 : -0.25 * S) * f;
      B['shin' + s2].rotation.x = (air ? 1.1 : 0.5) * f;
    }
    return;
  }

  if (s.state === 'attack' && s.move) {
    const m = s.move, p = s.p, hp = s.hitP, kick = m.kind === 'kick';
    // amount of pull-back / extension: before the hit he coils (e), after it the limb snaps out (a) then relaxes
    let e = 0, a = 0, rec = 0;
    if (p < hp) e = sm(p / hp);
    else { const u = (p - hp) / (1 - hp); e = 1; a = sm(u / 0.14) * 1; rec = sm((u - 0.5) / 0.5); }
    const k = 1 - rec;
    if (!kick) {
      const side = s.side || -1, o = -side, pp = punchPose(m, side);
      const mix = key => lerp(pp.p0[key], pp.p1[key], a) * e * k;
      const arm = 'arm' + (side > 0 ? 'L' : 'R'), fore = 'fore' + (side > 0 ? 'L' : 'R');
      B[arm].rotation.x = mix('ax'); B[arm].rotation.z = (side > 0 ? 1 : -1) * Math.abs(lerp(pp.p0.az, pp.p1.az, a)) * e * k + B[arm].rotation.z * (1 - e * k);
      B[fore].rotation.x = mix('el');
      B.spine.rotation.y = mix('ty'); B.hips.rotation.y = -mix('ty') * 0.4;
      // the other arm guards in front of the chest
      const g = 'arm' + (o > 0 ? 'L' : 'R'), gf = 'fore' + (o > 0 ? 'L' : 'R');
      B[g].rotation.x = -0.7 * e * k; B[g].rotation.z = o * 0.1; B[gf].rotation.x = -1.7 * e * k;
      // stance: knees bent, a step forward
      B.thighL.rotation.x = -0.25 * e * k; B.shinL.rotation.x = 0.45 * e * k; B.thighR.rotation.x = 0.2 * e * k; B.shinR.rotation.x = 0.4 * e * k;
    } else {
      const lead = s.side > 0 ? 'L' : 'R', stand = lead === 'L' ? 'R' : 'L';
      const th = lerp(KICK.p0.th, KICK.p1.th, a) * e * k, kn = lerp(KICK.p0.kn, KICK.p1.kn, a) * e * k;
      B['thigh' + lead].rotation.x = th; B['shin' + lead].rotation.x = kn;
      B['thigh' + stand].rotation.x = 0.15 * e * k; B['shin' + stand].rotation.x = 0.4 * e * k;
      B.spine.rotation.x = -lerp(KICK.p0.lean, KICK.p1.lean, a) * 0.6 * e * k * -1;
      B.hips.rotation.x = 0.0;
      // arms balance
      for (const [s2, S] of [['L', 1], ['R', -1]]) { B['arm' + s2].rotation.z = S * (0.5 * e * k + 0.1); B['arm' + s2].rotation.x = 0.35 * e * k; B['fore' + s2].rotation.x = -0.5 * e * k; }
    }
  }
}
