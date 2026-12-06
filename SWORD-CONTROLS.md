# Katana Combat (Shadow Fight style)

Equip the **KATANA** (weapon button). The **joystick direction you hold when you press ATTACK** picks the technique:

| Joystick | Technique | Notes |
|---|---|---|
| Neutral | SLASH, then tap again: REVERSE SLASH, RISING CUT, SKY SPLITTER | 4-hit chain, the last hit is a heavy finisher |
| Forward | THRUST | long lunging stab |
| Back | SPIN SLASH | full turn, heavy hit |
| Up | RISING CUT | upward cut, launches |
| Down | LOW SWEEP | low horizontal cut |
| Up + Forward | SKY SPLITTER | heavy overhead chop, 2x damage, camera shake |
| Up + Back | TWIN ARC | spinning two-direction cut, heavy |
| Down + Forward | DASH SLASH | long dash, then cut |
| Down + Back | COUNTER SLASH | fast, short reverse cut |

- With the katana equipped the joystick circle shows all **8 direction arrows** (gold ring). The arrow you hold glows and the technique name appears above the circle before you press ATTACK.
- Press ATTACK again while a slash is finishing (after it has landed) to chain into another technique, any direction. Each extra hit in the chain adds +10% damage (max +50%) and the combo counter shows at the top. Wait about half a second and the combo resets.
- Each slash lunges you forward a little; a blow that connects gives hit-stop and camera shake; the blade leaves a glowing trail.
- Damage uses your RPG level / strength / crits like punches and kicks. The demon guardian is still immune to weapons.

Code: `src/swordCombat.js` (techniques, combo timing, blade poses; tested in `scripts/test-sword.mjs`),
`src/slashTrail.js` (trail effect), `src/character.js` (whole-body slash pose), `src/main.js` (wiring).
