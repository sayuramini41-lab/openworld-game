// Keyframed punch / kick animation (hand authored). Pure JS, no three.js, so node can test it.
//
// A pose = limb directions in hero space (x = hero's left, y = up, z = forward) plus the whole-body motion:
//   yaw (turn, rad), pitch (somersault, rad), jump (metres off the ground)
//   side = how far the hips / shoulders turn (+ = right side towards the enemy); limb directions are NOT turned by it
//   chest = lower back -> upper back, head; r* / l* = right / left Thigh, Shin, Arm, Fore(arm)
// Every move runs: guard -> chamber (wind up) -> impact (at move.windup, when the damage lands) -> hold -> recover -> guard.

export const LIMBS = ['chest', 'head', 'rThigh', 'rShin', 'lThigh', 'lShin', 'rArm', 'rFore', 'lArm', 'lFore'];

// fighting stance: knees bent, left foot forward, both fists up by the chin
export const GUARD_POSE = {
  yaw: 0, pitch: 0, jump: 0, side: -0.45,
  chest: [0, 0.97, 0.25], head: [0, 1, 0.1],
  lThigh: [0.5, -0.72, 0.48], lShin: [0.08, -0.98, -0.18],
  rThigh: [-0.52, -0.78, -0.35], rShin: [-0.12, -0.9, -0.42],
  lArm: [0.35, -0.75, 0.5], lFore: [-0.25, 0.8, 0.5],
  rArm: [-0.35, -0.85, 0.3], rFore: [0.25, 0.85, 0.4]
};
const pose = (p, base = GUARD_POSE) => ({ ...base, ...p });
// the stance "breathes": the fighter sinks into the knees and comes up again (t in seconds)
export function stancePose(t) {
  const u = 0.5 + 0.5 * Math.sin(t * 7), bend = (d, y, z) => [d[0], d[1] + y * u, d[2] + z * u];
  return { ...GUARD_POSE, lThigh: bend(GUARD_POSE.lThigh, 0.16, 0.12), lShin: bend(GUARD_POSE.lShin, 0, -0.16),
    rThigh: bend(GUARD_POSE.rThigh, 0.16, 0.04), rShin: bend(GUARD_POSE.rShin, 0, -0.2), lFore: bend(GUARD_POSE.lFore, -0.08, 0.08) };
}

// arms thrown out for balance during a kick
const BAL = { rArm: [-0.45, -0.75, -0.5], rFore: [-0.25, -0.45, -0.86], lArm: [0.35, -0.7, 0.62], lFore: [-0.35, 0.85, 0.4] };
const STAND = { lThigh: [0.12, -0.95, 0.28], lShin: [0, -0.94, -0.34] };       // supporting leg
const kneeUp = pose({ ...BAL, ...STAND, side: 0.15, chest: [0, 0.98, -0.2], rThigh: [-0.1, 0.15, 1], rShin: [0, -1, -0.15] });
const sideChamber = pose({ ...BAL, ...STAND, side: 0.9, chest: [0.15, 0.95, -0.3], rThigh: [-0.6, 0.45, 0.66], rShin: [-0.1, -0.45, -0.89] });
const tuck = pose({ ...BAL, rThigh: [-0.1, 0.1, 1], rShin: [0, -0.9, -0.45], lThigh: [0.1, -0.2, 0.9], lShin: [0, -0.8, -0.6] });
const crouch = pose({
  chest: [0, 0.85, 0.5], lThigh: [0.3, 0.05, 0.95], lShin: [0, -0.75, -0.66], rThigh: [-0.3, -0.55, -0.6], rShin: [-0.1, -0.5, -0.85],
  lArm: [0.5, -0.8, 0.3], lFore: [0.2, -0.7, 0.7]
});

const kick = (chamber, hit) => ({ chamber, hit: pose(hit, chamber) });

const M = {};
// ---------- kicks ----------
M['high-kick'] = kick(sideChamber, { side: 1.15, chest: [0.2, 0.45, -0.87], head: [0, 0.92, 0.1], rThigh: [-0.1, 0.84, 0.54], rShin: [-0.05, 0.82, 0.57] });
M['front-kick'] = kick(kneeUp, { side: 0.35, chest: [0, 0.8, -0.6], head: [0, 0.98, 0], rThigh: [-0.05, 0.2, 1], rShin: [0, 0.15, 1] });
M['back-kick'] = kick(
  pose({ ...kneeUp, side: 0, yaw: Math.PI * 0.6, rShin: [0, -0.6, -0.8] }),
  { yaw: Math.PI, chest: [0, 0.35, 0.94], head: [0, 0.7, 0.7], rThigh: [-0.05, 0.15, -1], rShin: [0, 0.2, -1] });
M['low-kick'] = kick(
  pose({ ...sideChamber, rThigh: [-0.4, -0.65, 0.35], rShin: [-0.1, -0.5, -0.85] }),
  { side: 1.0, chest: [0.15, 0.82, -0.55], rThigh: [-0.05, -0.72, 0.7], rShin: [0.1, -0.75, 0.65] });
M['sweep-kick'] = kick(
  pose({ yaw: -1.4 }, crouch),
  { yaw: 0.35, chest: [0.1, 0.75, -0.65], rThigh: [-0.1, -0.36, 0.93], rShin: [0, -0.33, 0.94], rArm: [-0.4, -0.8, -0.45], rFore: [-0.1, -1, -0.1] });
M['spinning-jump-kick'] = kick(
  pose({ yaw: Math.PI, jump: 0.55 }, tuck),
  { side: 1.1, yaw: Math.PI * 2, jump: 0.85, chest: [0.2, 0.7, -0.7], rThigh: [-0.2, 0.18, 1], rShin: [-0.05, 0.15, 1] });
M['front-jump-kick'] = kick(
  pose({ jump: 0.5 }, tuck),
  { side: 0.45, jump: 0.8, chest: [0, 0.82, -0.57], rThigh: [-0.05, 0.12, 1], rShin: [0, 0.05, 1], lThigh: [0.1, -0.55, 0.65], lShin: [0, -0.4, -0.9] });
M['axe-kick'] = {
  chamber: pose({ ...BAL, ...STAND, chest: [0, 0.95, -0.3], rThigh: [-0.15, 0.97, 0.2], rShin: [-0.1, 1, 0.05] }),
  hit: pose({ ...BAL, ...STAND, side: 0.5, chest: [0, 0.9, -0.43], rThigh: [-0.05, 0.45, 0.9], rShin: [0, 0.25, 0.97] })
};
M['horse-kick'] = kick(     // turns its back and kicks out behind, towards the enemy
  pose({ side: 0, yaw: Math.PI * 0.6, chest: [0, 0.7, 0.7], rThigh: [-0.1, -0.6, 0.5], rShin: [0, -0.5, -0.85] }, crouch),
  { yaw: Math.PI, chest: [0, 0.15, 1], head: [0, 0.55, 0.85], rThigh: [-0.1, 0.2, -1], rShin: [0, 0.3, -1], lThigh: [0.1, -0.95, 0.3], lShin: [0, -1, -0.1],
    rArm: [-0.25, -1, 0.15], rFore: [0, -1, 0.15], lArm: [0.25, -1, 0.15], lFore: [0, -1, 0.15] });
M['high-knee-kick'] = kick(
  pose({ chest: [0, 1, 0.2], rThigh: [-0.1, -0.7, -0.5], rShin: [0, -0.8, -0.6] }),
  { ...STAND, side: 0.3, chest: [0, 0.86, -0.5], rThigh: [-0.05, 0.75, 0.65], rShin: [0, -0.95, -0.2], lArm: [0.3, 0.1, 0.9], lFore: [-0.15, 0.1, 1], rArm: [-0.4, -0.6, -0.65], rFore: [-0.2, -0.2, -0.9] });
M['knee-kick'] = kick(
  pose({ rThigh: [-0.1, -0.8, -0.5], rShin: [0, -0.8, -0.6] }),
  { ...STAND, side: 0.3, chest: [0, 0.88, -0.47], jump: 0.1, rThigh: [-0.05, 0.2, 1], rShin: [0, -0.9, -0.4], lArm: [0.2, 0, 1], lFore: [-0.1, -0.2, 1], rArm: [-0.2, 0, 1], rFore: [0.1, -0.2, 1] });
M['short-jump-kick'] = kick(
  pose({ jump: 0.3 }, tuck),
  { side: 1.0, jump: 0.45, chest: [0.15, 0.72, -0.68], rThigh: [-0.1, 0.5, 0.87], rShin: [-0.05, 0.5, 0.87] });
M['grab-and-kick'] = {
  chamber: pose({ chest: [0, 0.95, 0.3], lArm: [0.2, 0, 1], lFore: [-0.15, 0, 1], rArm: [-0.2, 0, 1], rFore: [0.15, 0, 1] }),
  hit: pose({ ...STAND, chest: [0, 0.95, -0.3], rThigh: [-0.05, 0.25, 1], rShin: [0, 0.1, 1], lArm: [0.35, -0.5, 0.75], lFore: [-0.1, -0.1, 1], rArm: [-0.35, -0.5, 0.75], rFore: [0.1, -0.1, 1] })
};
// repeat-tap combos: several strikes in one move ("extra" follows the first impact)
M['double-sweep-kick'] = { ...M['sweep-kick'], extra: [pose({ yaw: Math.PI }, crouch), pose({ yaw: Math.PI * 2 + 0.35 }, M['sweep-kick'].hit)], endYaw: Math.PI * 2 };
M['sweep-kick-head'] = { chamber: pose({ yaw: -1.2 }, crouch), hit: pose({ yaw: 0.1 }, M['high-kick'].hit) };
M['jumping-double-spin-kick'] = { ...M['spinning-jump-kick'], extra: [pose({ yaw: Math.PI * 3, jump: 0.9 }, tuck), pose({ yaw: Math.PI * 4, jump: 0.7 }, M['spinning-jump-kick'].hit)], endYaw: Math.PI * 4 };
M['kick-flip'] = {   // back somersault kick
  chamber: pose({ pitch: -0.5, jump: 0.35 }, kneeUp),
  hit: pose({ pitch: -1.2, jump: 0.8, chest: [0, 1, -0.1], rThigh: [-0.1, 0.55, 0.85], rShin: [0, 0.55, 0.85] }, tuck),
  extra: [pose({ pitch: -Math.PI * 1.25, jump: 1.25 }, tuck), pose({ pitch: -Math.PI * 1.85, jump: 0.7 }, tuck)], endPitch: -Math.PI * 2
};
M['two-leg-jump-kick'] = {
  chamber: pose({ jump: 0.45 }, tuck),
  hit: pose({ ...BAL, pitch: -0.45, jump: 0.85, chest: [0, 0.97, -0.25], head: [0, 0.8, 0.6], rThigh: [-0.12, 0, 1], rShin: [-0.08, 0, 1], lThigh: [0.12, 0, 1], lShin: [0.08, 0, 1] })
};
M['double-kick'] = { ...M['front-kick'], extra: [pose({ jump: 0.35 }, tuck), pose({ jump: 0.55 }, M['high-kick'].hit)] };
M['swoop-triple-kick'] = {
  ...M['low-kick'],
  extra: [sideChamber, M['front-kick'].hit, pose({ yaw: Math.PI, jump: 0.5 }, tuck), pose({ yaw: Math.PI * 2, jump: 0.75 }, M['high-kick'].hit)], endYaw: Math.PI * 2
};

// ---------- punches ----------
const punch = (chamber, hit) => ({ chamber: pose(chamber), hit: pose(hit, pose(chamber)) });
const lunge = { lThigh: [0.28, -0.55, 0.79], lShin: [0.03, -1, -0.05], rThigh: [-0.3, -0.7, -0.65], rShin: [-0.1, -0.6, -0.8] };
const guardL = { lArm: [0.3, -0.8, 0.35], lFore: [-0.3, 0.85, 0.35] };
const load = { side: -1.0, chest: [-0.15, 0.98, -0.08], rArm: [-0.5, -0.45, -0.75], rFore: [0.2, 0.35, 0.9] };
const straight = { ...lunge, ...guardL, side: 0.7, chest: [0, 0.87, 0.5], rArm: [-0.05, 0.02, 1], rFore: [0.05, 0.02, 1] };
M['punch-neutral'] = punch({ side: -0.7 }, { side: 0.35, lArm: [0.3, -0.8, 0.35], lFore: [-0.3, 0.85, 0.35], rArm: [-0.1, 0, 1], rFore: [0.1, 0.02, 1], chest: [0, 0.93, 0.37] });
M['punch-front'] = punch(load, straight);
M['punch-high'] = punch(load, { ...straight, rArm: [-0.05, 0.4, 0.92], rFore: [0.05, 0.4, 0.92], chest: [0, 0.95, 0.31] });
M['punch-low'] = punch(
  { ...load, chest: [0, 0.9, 0.4], lThigh: [0.2, -0.55, 0.82], lShin: [0, -0.95, -0.3] },
  { ...straight, chest: [0, 0.65, 0.75], rArm: [-0.05, -0.3, 0.95], rFore: [0.05, -0.25, 0.97], lThigh: [0.2, -0.5, 0.86], lShin: [0, -0.95, -0.3] });
M['punch-down'] = punch(crouch, { ...crouch, side: 0.6, chest: [0, 0.6, 0.8], rArm: [-0.05, -0.45, 0.9], rFore: [0.05, -0.35, 0.93], ...guardL });
M['punch-up'] = punch(
  { ...crouch, side: -0.9, rArm: [-0.3, -0.95, -0.1], rFore: [0, -0.1, 1] },
  { ...guardL, side: 0.7, jump: 0.7, chest: [0, 0.97, -0.22], rArm: [-0.12, 0.82, 0.56], rFore: [0.02, 1, 0.08],
    rThigh: [-0.15, -0.15, 0.98], rShin: [0, -0.95, -0.3], lThigh: [0.15, -0.98, -0.05], lShin: [0, -0.8, -0.6] });
M['punch-side'] = punch(
  { side: -0.8, rArm: [-1, 0, 0.15], rFore: [-0.2, 0.1, 1] },
  { ...lunge, ...guardL, side: 0.9, rArm: [-0.55, 0.05, 0.83], rFore: [0.75, 0.05, 0.65] });
M['punch-back'] = punch(     // spinning back fist: a full turn
  { yaw: Math.PI, rArm: [0.4, -0.2, 0.9], rFore: [0.9, 0, 0.4] },
  { ...lunge, ...guardL, yaw: Math.PI * 2, rArm: [-0.2, 0.05, 1], rFore: [-0.05, 0.05, 1] });
M['punch-back'].endYaw = Math.PI * 2;

export const MOVE_POSES = M;

const mixDir = (a, b, t) => {
  const v = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const n = Math.hypot(...v);
  return n < 1e-4 ? b : [v[0] / n, v[1] / n, v[2] / n];
};
const mix = (a, b, t) => {
  const o = { yaw: a.yaw + (b.yaw - a.yaw) * t, pitch: a.pitch + (b.pitch - a.pitch) * t, jump: a.jump + (b.jump - a.jump) * t, side: a.side + (b.side - a.side) * t };
  for (const k of LIMBS) o[k] = mixDir(a[k], b[k], t);
  return o;
};
const smooth = t => t * t * (3 - 2 * t);

// the keyframe list [time 0..1, pose, ease] of a move whose impact is at hitP
export function timeline(id, hitP) {
  const m = M[id];
  if (!m) return null;
  const h = Math.max(0.15, Math.min(0.7, hitP)), rest = 1 - h;
  // a full turn / somersault ends on the same facing, so "end" poses carry the whole turns (no unwinding)
  const turned = p => ({ ...p, yaw: m.endYaw || 0, pitch: m.endPitch || 0 });
  const keys = [[0, GUARD_POSE], [h * 0.6, m.chamber], [h, m.hit, 'snap']];
  if (m.extra) {
    keys.push([h + rest * 0.08, m.hit]);
    m.extra.forEach((p, i) => keys.push([h + rest * (0.08 + 0.7 * (i + 1) / m.extra.length), p]));
    keys.push([1, turned(GUARD_POSE)]);
  } else {
    keys.push([h + rest * 0.3, m.hit]);
    if (!m.endYaw) keys.push([h + rest * 0.65, m.chamber]);
    keys.push([1, turned(GUARD_POSE)]);
  }
  return keys;
}

// pose of move `id` at progress p (0..1)
export function samplePose(id, p, hitP) {
  const keys = timeline(id, hitP);
  if (!keys) return null;
  let i = 1;
  while (i < keys.length - 1 && p > keys[i][0]) i++;
  const [t0, a] = keys[i - 1], [t1, b, ease] = keys[i];
  const u = Math.max(0, Math.min(1, (p - t0) / (t1 - t0 || 1)));
  return mix(a, b, ease === 'snap' ? u * u : smooth(u));   // 'snap' = accelerates into the blow
}
// how strongly the pose overrides the walk / idle animation (eases in; the way out is the guard stance fading away)
export const poseWeight = p => smooth(Math.max(0, Math.min(1, p / 0.12)));
