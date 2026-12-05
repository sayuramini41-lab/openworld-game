// Pure JS (testable in node): the hero's level (1-100), experience and the six stats.
export const MAX_LEVEL = 100, STAT_MAX = 100, POINTS_PER_LEVEL = 3;
export const STATS = [
  { id: 'str', name: 'Strength', info: 'punch, kick and claw power' },
  { id: 'def', name: 'Defense', info: 'less damage taken' },
  { id: 'agi', name: 'Agility', info: 'speed and dodging' },
  { id: 'vit', name: 'Vitality', info: 'maximum HP' },
  { id: 'sta', name: 'Stamina', info: 'how long you can run' },
  { id: 'mas', name: 'Mastery', info: 'chance of a critical hit' }
];
export const XP = { deer: 15, zombie: 30, croc: 30, guard: 300, temple: 100, power: 100, chest: 50, tree: 5, rock: 5 };
export const COUNTS = ['deer', 'zombie', 'croc', 'guard', 'temple', 'tree', 'rock'];

export const xpNeed = level => 50 + level * 25;   // XP from this level to the next

export function createRpg(random = Math.random) {
  const r = { level: 1, xp: 0, points: 0, stats: {}, counts: {} };
  const reset = () => { r.level = 1; r.xp = 0; r.points = 0; for (const s of STATS) r.stats[s.id] = 0; for (const k of COUNTS) r.counts[k] = 0; };
  reset();
  // counts the deed and adds its XP, n times. Returns the number of levels gained.
  r.reward = (kind, n = 1) => {
    if (kind in r.counts) r.counts[kind] += n;
    if (r.level >= MAX_LEVEL) return 0;
    r.xp += (XP[kind] || 0) * n;
    let up = 0;
    while (r.level < MAX_LEVEL && r.xp >= xpNeed(r.level)) { r.xp -= xpNeed(r.level); r.level++; r.points += POINTS_PER_LEVEL; up++; }
    if (r.level >= MAX_LEVEL) r.xp = 0;
    return up;
  };
  r.spend = (id, n = 1) => {
    if (!(id in r.stats)) return 0;
    const k = Math.max(0, Math.min(n, r.points, STAT_MAX - r.stats[id]));
    r.stats[id] += k; r.points -= k;
    return k;
  };
  // what the level and the stats do
  r.maxHp = () => 100 + (r.level - 1) + r.stats.vit * 4;
  r.power = () => 1 + (r.level - 1) * 0.005 + r.stats.str * 0.01;
  r.reduction = () => Math.min(0.5, r.stats.def * 0.005);
  r.speed = () => 1 + r.stats.agi * 0.0025;
  r.dodge = () => Math.min(0.2, r.stats.agi * 0.002);
  r.maxStamina = () => 100 + r.stats.sta * 3;
  r.crit = () => Math.min(0.3, r.stats.mas * 0.003);
  r.strike = dmg => { const crit = random() < r.crit(); return { dmg: dmg * r.power() * (crit ? 1.8 : 1), crit }; };
  r.hurt = dmg => (random() < r.dodge() ? 0 : Math.max(1, Math.round(dmg * (1 - r.reduction()))));   // 0 = dodged
  r.save = () => ({ level: r.level, xp: r.xp, points: r.points, stats: { ...r.stats }, counts: { ...r.counts } });
  // anything missing or damaged (saves from before levels existed) starts at level 1
  r.load = d => {
    reset();
    if (!d) return;
    const int = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)));
    r.level = int(d.level, 1, MAX_LEVEL); r.xp = int(d.xp, 0, xpNeed(r.level) - 1);
    for (const s of STATS) r.stats[s.id] = int(d.stats && d.stats[s.id], 0, STAT_MAX);
    for (const k of COUNTS) r.counts[k] = int(d.counts && d.counts[k], 0, 1e9);
    const spent = STATS.reduce((n, s) => n + r.stats[s.id], 0);
    r.points = int(d.points, 0, Math.max(0, (r.level - 1) * POINTS_PER_LEVEL - spent));
  };
  return r;
}

// stamina for running: drains while sprinting, comes back when walking; once empty, running waits for 30%
export function createStamina() {
  const s = { value: 100, tired: false };
  s.step = (dt, running, max, cost = 1) => {
    if (running && !s.tired) s.value -= 8 * cost * dt; else s.value += max / 7 * dt;
    s.value = Math.max(0, Math.min(max, s.value));
    if (s.value <= 0) s.tired = true; else if (s.value >= max * 0.3) s.tired = false;
  };
  return s;
}
