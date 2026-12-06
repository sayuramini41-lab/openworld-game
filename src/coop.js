// Co-op: the CO-OP panel (make a room / join with its code / friends list) and the glue between network and world.
import { createNet } from './net.js';
import { SERVERS } from './signal.js';
import { createRemotes } from './remote.js';
import { cleanCode, CODE_LEN, FLAG, MAX_PLAYERS } from './netState.js';

const WHY = {
  offline: 'NO CONNECTION  -  CHECK YOUR INTERNET',
  full: 'THAT ROOM IS FULL',
  version: 'DIFFERENT GAME VERSIONS  -  UPDATE BOTH PHONES',
  rejected: 'THE HOST DID NOT LET YOU IN',
  ignored: 'THE HOST DID NOT ANSWER YOUR REQUEST  -  TRY AGAIN',
  kicked: 'THE HOST REMOVED YOU FROM THE ROOM',
  failed: "COULDN'T CONNECT  -  TRY AGAIN",
  noanswer: 'NO ANSWER  -  CHECK THE CODE. THE HOST MUST SHOW "ROOM IS ONLINE"',
  blocked: "THE HOST ANSWERED BUT THE CONNECTION FAILED  -  TRY AGAIN",
  hostleft: 'THE HOST CLOSED THE ROOM',
  lost: 'CONNECTION TO THE HOST WAS LOST'
};

// game: { state(), say(text, secs), canGo(), goTo(x, y, z), keepNativeTouch(el), tap(el, fn) }
export function addCoop(scene, game) {
  const $ = id => document.getElementById(id);
  const panel = $('coop-panel'), nameIn = $('coop-name'), codeIn = $('coop-code'), status = $('coop-status');
  const remotes = createRemotes(scene);
  let busy = false, known = new Map(), refresh = null;
  const net = createNet({
    players() {
      for (const p of net.players.values()) if (!known.has(p.id)) game.say(p.name + ' JOINED', 2.2);
      for (const [id, name] of known) if (!net.players.has(id)) game.say(name + ' LEFT', 2.2);
      known = new Map([...net.players.values()].map(p => [p.id, p.name]));
      remotes.sync(net.players);
      status.textContent = '';
      render();
    },
    state(id, s) { remotes.push(id, s); },
    server() { render(); },
    stage(name) { status.textContent = { asking: 'ASKING THE HOST...', linking: 'HOST ANSWERED, CONNECTING DIRECTLY...', relay: 'NO DIRECT PATH, USING THE RELAY SERVER...', waiting: 'WAITING FOR THE HOST TO ACCEPT...' }[name]; },
    requests() { if (net.requests.length) status.textContent = ''; asking(); },
    joining() { status.textContent = 'A FRIEND IS CONNECTING...'; game.say('A FRIEND IS CONNECTING...', 2.2); },
    closed(reason) { cleared(); status.textContent = WHY[reason] || WHY.lost; game.say(WHY[reason] || WHY.lost, 3.5); }
  }, window.OWG_SERVERS || SERVERS);

  // the host's ACCEPT / REJECT question, shown over the game as well as over the menus
  let asked = null;
  function asking() {
    const list = net.requests, first = list[0];
    $('coop-ask').classList.toggle('open', !!first);
    if (first && first.key !== asked) game.say(first.name + ' WANTS TO JOIN', 2.5);
    asked = first ? first.key : null;
    if (first) $('coop-ask-name').textContent = first.name + ' WANTS TO JOIN' + (list.length > 1 ? '  (+' + (list.length - 1) + ')' : '');
  }
  game.keepNativeTouch($('coop-ask'));
  game.tap($('coop-yes'), () => { if (asked) net.accept(asked); });
  game.tap($('coop-no'), () => { if (asked) net.reject(asked); });

  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v); } catch (e) { /* private mode */ } return ''; };
  nameIn.value = store('owg_name');

  function render() {
    const on = !!net.role;
    $('coop-setup').style.display = on ? 'none' : 'block';
    $('coop-room').style.display = on ? 'block' : 'none';
    const count = net.players.size + 1;
    $('coop-pill').textContent = on ? 'ROOM ' + net.code + '  •  ' + count + '/' + MAX_PLAYERS : '';
    $('home-coop').textContent = on ? 'CO-OP ● ' + net.code : 'CO-OP';
    if (!on) return;
    $('coop-roomcode').textContent = net.code;
    const server = $('coop-server');
    server.style.display = net.role === 'host' ? 'block' : 'none';
    const list = net.servers.map(x => x.name + (x.online ? ' \u2713' : ' \u2026')).join('   ');
    server.textContent = (net.server === 'online' ? '\u25cf ROOM IS ONLINE' : '\u25cb CHECKING THE SERVERS...') + '   [ ' + list + ' ]';
    server.classList.toggle('ok', net.server === 'online');
    $('coop-hint').textContent = net.role === 'host'
      ? 'GIVE THIS CODE TO YOUR FRIENDS. KEEP THE GAME OPEN: YOUR PHONE IS THE HOST.'
      : 'CONNECTED' + (net.relay ? ' THROUGH THE RELAY SERVER' : '') + '. PRESS BACK, THEN PLAY.';
    friends();
  }
  const el = (tag, cls, text) => { const n = document.createElement(tag); n.className = cls; if (text) n.textContent = text; return n; };
  function friends() {
    const box = $('coop-list');
    const rows = remotes.list();
    // rows are only rebuilt when somebody comes or goes, so a tap on GO is never lost to a refresh
    const key = net.role + '|' + rows.map(r => r.id + ':' + r.name).join('|');
    if (box.dataset.key !== key) {
      box.dataset.key = key; box.textContent = '';
      if (!rows.length) box.append(el('p', 'coop-empty', 'WAITING FOR FRIENDS...'));
      for (const r of rows) {
        const row = el('div', 'coop-row'), go = el('button', 'coop-go', 'GO TO');
        row.dataset.id = r.id;
        go.addEventListener('click', () => {
          const s = remotes.list().find(f => f.id === r.id)?.state;
          if (!s || !(s.flags & FLAG.playing) || s.zone !== 0 || !game.canGo()) return;
          close(); game.goTo(s.x, s.y, s.z);
        });
        row.append(el('b', '', r.name), el('small', ''), go);
        if (net.role === 'host') {   // two taps: KICK, then SURE?
          const kick = el('button', 'coop-kick', 'KICK');
          let armed = 0;
          kick.addEventListener('click', () => {
            if (armed) { if (Date.now() - armed > 350) net.kick(r.id); return; }
            armed = Date.now(); kick.textContent = 'SURE?';
            setTimeout(() => { armed = 0; kick.textContent = 'KICK'; }, 3000);
          });
          row.append(kick);
        }
        box.append(row);
      }
    }
    for (const r of rows) {
      const row = box.querySelector(`[data-id="${r.id}"]`); if (!row) continue;
      const s = r.state, playing = !!s && !!(s.flags & FLAG.playing);
      row.querySelector('small').textContent = !playing ? 'IN THE MENU' : 'Lv ' + s.level + (s.zone ? '  •  INSIDE' : '');
      row.querySelector('.coop-go').disabled = !(playing && s.zone === 0 && game.canGo());
    }
  }
  function cleared() { known = new Map(); remotes.sync(net.players); render(); }

  const open = () => { status.textContent = ''; render(); panel.classList.add('open'); clearInterval(refresh); refresh = setInterval(() => { if (net.role) friends(); }, 500); };
  const close = () => { nameIn.blur(); codeIn.blur(); panel.classList.remove('open'); clearInterval(refresh); game.closed?.(); };
  async function connect(kind) {
    if (busy) return;
    if (kind === 'join' && cleanCode(codeIn.value).length !== CODE_LEN) { status.textContent = 'TYPE THE ' + CODE_LEN + '-LETTER ROOM CODE'; return; }
    busy = true; nameIn.blur(); codeIn.blur(); store('owg_name', nameIn.value.trim());
    status.textContent = kind === 'host' ? 'CREATING ROOM...' : 'CONNECTING TO THE SERVER...';
    try {
      if (kind === 'host') await net.host(nameIn.value); else await net.join(codeIn.value, nameIn.value);
      status.textContent = '';
    } catch (e) {
      if (e.reason !== 'cancelled') status.textContent = (WHY[e.reason] || WHY.failed) + (e.report ? '  [' + e.report + ']' : '');
      cleared();
    }
    busy = false;
  }

  game.keepNativeTouch(panel);
  for (const input of [nameIn, codeIn]) for (const type of ['keydown', 'keyup']) input.addEventListener(type, e => e.stopPropagation());
  codeIn.addEventListener('input', () => { const v = cleanCode(codeIn.value); if (v !== codeIn.value) codeIn.value = v; });
  codeIn.addEventListener('keydown', e => { if (e.key === 'Enter') connect('join'); });
  $('coop-create').addEventListener('click', () => connect('host'));
  $('coop-join').addEventListener('click', () => connect('join'));
  $('coop-leave').addEventListener('click', () => { net.leave(); status.textContent = ''; cleared(); });
  $('coop-back').addEventListener('click', () => { if (busy) { net.leave(); cleared(); } close(); });
  for (const id of ['home-coop', 'pause-coop']) game.tap($(id), open);

  // sent from a timer, not the frame loop, so the room stays alive while the game is paused
  setInterval(() => { if (net.role) net.sendState(game.state()); }, 90);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) net.poke(); });
  addEventListener('pagehide', () => net.leave());
  render();
  return { update: (dt, zone, camera) => remotes.update(dt, zone, camera), friends: () => remotes.list(), leave: () => net.leave() };
}
