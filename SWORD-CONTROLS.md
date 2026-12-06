# Katana Combat

Equip the **KATANA** (weapon button) and press / hold the attack button. Taps chain into a 4-hit combo:

| Hit | Move | Notes |
|---|---|---|
| 1 | SLASH | horizontal, right to left |
| 2 | REVERSE SLASH | left to right, a little stronger |
| 3 | RISING CUT | diagonal upward, longer reach |
| 4 | SKY SPLITTER | heavy overhead finisher: 2x damage, longest reach, camera shake |

- Press again while a slash is finishing (after it has landed) to continue the combo. Wait about half a second and it restarts at hit 1.
- Joystick direction when you press decides which way you turn; each slash lunges you forward a little.
- A blow that connects gives hit-stop and a camera shake. The combo name and count show at the top.
- The blade leaves a glowing trail while it moves.
- Damage uses your RPG level / strength / crits like punches and kicks. The demon guardian is still immune to weapons.

Code: `src/swordCombat.js` (moves, combo timing, blade poses; unit-tested in `scripts/test-sword.mjs`),
`src/slashTrail.js` (trail effect), `src/character.js` (whole-body slash pose), `src/main.js` (wiring).
