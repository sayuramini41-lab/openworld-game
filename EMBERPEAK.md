# Emberpeak boss arena

On the volcano island (Emberpeak) there is now a second temple, the **Sith Temple**, on its own flat pad (about 100 m from the normal temple, red square on the map).

* **Thor, the Fire Titan** (boss, 1100 HP, 4.4 m tall) guards the south side of the temple with the **Blades of Exile**. His moves: BLADE SLASH, BLADE THRUST, SKY CRASH (overhead smash, heavy) and CHAOS SPIN (whirl, heavy); he is faster and angrier below half HP. Unlike the demon, *everything* hurts him: punches, kicks, katana, hammer, guns, the lion claw. The boss bar at the top shows his health. Beating him gives 3x the guardian XP and 10 coins.
* **Goblin warband**: 5 packs of 4-6 goblins (idle / walk / run animations) hunt round the temple, each drops a coin.
* If they get you, you wake up on safe ground with 60% HP and Thor heals and returns to his post.
* The temple is solid (you cannot walk through it) and stops bullets.

Tuning (all at the top of the files): `src/thor.js` (TITAN, TITAN_MOVES, TITAN_HEIGHT, WEAPON_LEN / WEAPON_ROT / WEAPON_GRIP for the blade in his hand), `src/goblins.js` (GOBLIN, GOBLIN_HEIGHT), `src/sites.js` (EMBER_SCALE, EMBER_BLOCK_R). Test: `node scripts/test-ember.mjs`.
