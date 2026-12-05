// The level badge on the HUD and the character screen (stats, details, record).
import { STATS, STAT_MAX, MAX_LEVEL, xpNeed } from './rpg.js';

// onSpend: called after points were put into a stat
export function addHeroPanel(rpg, powers, onSpend) {
  const $ = id => document.getElementById(id);
  const badge = $('btn-hero'), panel = $('hero-panel');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const rows = STATS.map(s => {
    const row = el('div', 'stat-row'), name = el('div', 'stat-name'), val = el('b', 'stat-val'), one = el('button', 'stat-add', '+1'), five = el('button', 'stat-add', '+5');
    name.append(el('b', '', s.name), el('small', '', s.info));
    for (const [btn, n] of [[one, 1], [five, 5]]) btn.addEventListener('click', () => { if (rpg.spend(s.id, n)) { onSpend(); render(); } });
    row.append(name, val, one, five); $('hero-stats').append(row);
    return { s, val, one, five };
  });
  const pct = v => Math.round(v * 100) + '%';
  function bars() {
    const full = rpg.level >= MAX_LEVEL, f = full ? 1 : rpg.xp / xpNeed(rpg.level);
    $('hero-lv').textContent = 'Lv ' + rpg.level + (rpg.points ? '  +' + rpg.points : '');
    $('hero-xp').style.width = $('hero-xp2').style.width = f * 100 + '%';
    badge.classList.toggle('points', rpg.points > 0);
    $('hero-title').textContent = 'LEVEL ' + rpg.level;
    $('hero-xptext').textContent = full ? 'MAXIMUM LEVEL' : 'XP ' + rpg.xp + ' / ' + xpNeed(rpg.level);
  }
  function render() {
    bars();
    $('hero-points').textContent = 'STAT POINTS: ' + rpg.points;
    for (const r of rows) {
      r.val.textContent = rpg.stats[r.s.id];
      r.one.disabled = r.five.disabled = !rpg.points || rpg.stats[r.s.id] >= STAT_MAX;
    }
    const c = rpg.counts;
    const lines = [
      ['Max HP', rpg.maxHp()], ['Attack power', pct(rpg.power())], ['Damage blocked', pct(rpg.reduction())], ['Speed', pct(rpg.speed())],
      ['Dodge chance', pct(rpg.dodge())], ['Max stamina', rpg.maxStamina()], ['Critical hit chance', pct(rpg.crit())], ['Powers', powers() || '-'],
      ['Deer hunted', c.deer], ['Zombies defeated', c.zombie], ['Crocodiles defeated', c.croc], ['Demon Guardian defeated', c.guard],
      ['Temple treasures', c.temple], ['Trees cut', c.tree], ['Rocks smashed', c.rock]
    ];
    $('hero-details').textContent = '';
    for (const [k, v] of lines) { const row = el('div', 'detail-row'); row.append(el('span', '', k), el('b', '', String(v))); $('hero-details').append(row); }
  }
  return { badge, panel, render, bars };
}
