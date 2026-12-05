// The other co-op players as they appear in this phone's world: hero with their clothes and weapon, or their lion /
// eagle form, with a name tag.
import * as THREE from 'three';
import { loadHero } from './character.js';
import { createWardrobe } from './clothes.js';
import { loadLion } from './lion.js';
import { loadEagle } from './eagle.js';
import { WEAPONS, makeWeapon, holdWeapon } from './weapons.js';
import { createTrack, FLAG } from './netState.js';

function nameTag() {
  const canvas = document.createElement('canvas'); canvas.width = 384; canvas.height = 72;
  const ctx = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, fog: false }));
  sprite.renderOrder = 10;
  let shown = '';
  return {
    sprite,
    set(text) {
      if (text === shown) return;
      shown = text;
      ctx.clearRect(0, 0, 384, 72);
      ctx.font = 'bold 46px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(0,0,0,.85)'; ctx.strokeText(text, 192, 38, 370);
      ctx.fillStyle = '#9ff0ff'; ctx.fillText(text, 192, 38, 370);
      texture.needsUpdate = true;
    }
  };
}

function discard(scene, root) {
  scene.remove(root);
  root.traverse(o => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    for (const m of [o.material].flat()) { m.map?.dispose(); m.dispose(); }
  });
}

function createAvatar(scene) {
  const hero = new THREE.Group(); hero.visible = false; scene.add(hero);
  const tag = nameTag(); tag.sprite.visible = false; scene.add(tag.sprite);
  const track = createTrack();
  let rig = null, wardrobe = null, outfit = 'default', gone = false;
  let lion = null, eagle = null, lionAsked = false, eagleAsked = false;
  let weapon = null, weaponId = null, form = 'hero', bites = null;
  loadHero(hero).then(r => { if (gone) return; rig = r; wardrobe = createWardrobe(r, { remember: false }); outfit = 'default'; })
    .catch(e => console.warn('friend model failed', e));
  const needLion = () => { if (!lionAsked) { lionAsked = true; loadLion(scene).then(l => { if (gone) scene.remove(l.group); else lion = l; }).catch(e => console.warn('friend lion failed', e)); } };
  const needEagle = () => { if (!eagleAsked) { eagleAsked = true; loadEagle(scene).then(e => { if (gone) scene.remove(e.group); else eagle = e; }).catch(e => console.warn('friend eagle failed', e)); } };

  return {
    track,
    update(dt, now, zone, name, camera) {
      const s = track.sample(now);
      const here = !!s && !!(s.flags & FLAG.playing) && s.zone === zone;
      const want = !s ? 'hero' : s.flags & FLAG.eagle ? 'eagle' : s.flags & FLAG.lion ? 'lion' : 'hero';
      if (here && want === 'lion') needLion();
      if (here && want === 'eagle') needEagle();
      // until an animal model has arrived the friend stays visible as the hero
      const now_ = want === 'lion' && lion ? 'lion' : want === 'eagle' && eagle ? 'eagle' : 'hero';
      hero.visible = here && now_ === 'hero' && !!rig;
      if (lion && lion.group.visible !== (here && now_ === 'lion')) lion.show(here && now_ === 'lion');
      if (eagle && eagle.group.visible !== (here && now_ === 'eagle')) eagle.show(here && now_ === 'eagle');
      if (here && now_ !== form) { const fx = eagle; if (fx) fx.burst(s.x, s.y + 0.8, s.z, 0xffd080); form = now_; }
      tag.sprite.visible = here;
      if (!s) return;
      const moving = !!(s.flags & FLAG.move), ground = !!(s.flags & FLAG.ground), run = !!(s.flags & FLAG.run);
      if (eagle) eagle.update(dt, { x: s.x, y: s.y, z: s.z, face: s.face, vy: s.vy, flying: !ground });   // also fades its smoke
      if (bites !== null && s.bites !== bites && lion) lion.attack();
      bites = s.bites;
      if (!here) return;
      if (lion) lion.update(dt, { x: s.x, y: s.y, z: s.z, face: s.face, vy: s.vy, onGround: ground, speed: moving ? s.speed : 0 });
      hero.position.set(s.x, s.y, s.z); hero.rotation.y = s.face;
      if (wardrobe && s.outfit !== outfit) { outfit = s.outfit; wardrobe.wear(outfit).catch(e => console.warn('friend outfit failed', e)); }
      const id = s.weapon && Object.hasOwn(WEAPONS, s.weapon) ? s.weapon : null;
      if (id !== weaponId) { if (weapon) hero.remove(weapon); weaponId = id; weapon = id ? makeWeapon(id) : null; if (weapon) hero.add(weapon); }
      if (rig && hero.visible) {
        const strike = s.strike ? { move: { id: s.strike[0] }, p: s.strike[1], hitP: s.strike[2] } : null;
        rig.update(dt, { moving, sprint: run, onGround: ground, fire: !!(s.flags & FLAG.fire), noGun: !!id, swing: s.swing, w: id, strike });
        if (weapon) { weapon.visible = !strike; holdWeapon(weapon, hero, rig, id, s.swing); }
      }
      tag.set(name + '  Lv ' + s.level);
      const top = now_ === 'eagle' ? 1.35 : 2.45;
      tag.sprite.position.set(s.x, s.y + top, s.z);
      // about the same size on screen near and far
      const d = Math.max(5, Math.min(60, camera.position.distanceTo(tag.sprite.position)));
      tag.sprite.scale.set(d * 0.3, d * 0.056, 1);
    },
    remove() {
      gone = true;
      discard(scene, hero);
      scene.remove(tag.sprite); tag.sprite.material.map.dispose(); tag.sprite.material.dispose();
      if (lion) scene.remove(lion.group);
      if (eagle) scene.remove(eagle.group);
    }
  };
}

export function createRemotes(scene) {
  const all = new Map();   // id -> { name, avatar }
  return {
    // keep one avatar per other player in the room
    sync(players) {
      for (const [id, r] of all) if (players.get(id)?.name !== r.name) { r.avatar.remove(); all.delete(id); }
      for (const p of players.values()) if (!all.has(p.id)) all.set(p.id, { name: p.name, avatar: createAvatar(scene) });
    },
    push(id, state) { all.get(id)?.avatar.track.push(state, performance.now()); },
    update(dt, zone, camera) { const now = performance.now(); for (const r of all.values()) r.avatar.update(dt, now, zone, r.name, camera); },
    // latest known position of everyone who is playing
    list() { return [...all].map(([id, r]) => ({ id, name: r.name, state: r.avatar.track.latest })); }
  };
}
