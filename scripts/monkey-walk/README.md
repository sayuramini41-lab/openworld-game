# Monkey Temple tools

`public/models/monkey_temple.glb` is the original 25 MB model simplified for mobile, and
`public/models/monkey_walk.bin` is the walk grid used by `src/summit.js` (stairs and plaza walkable; walls,
statues and the big rear building solid). Re-run these only if the model changes.

1. `npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp`
2. `node scripts/monkey-walk/optimize.mjs 0.12 path/to/original.glb` -> `monkey_temple_opt.glb` (copy it to `public/models/monkey_temple.glb`, and keep a copy in this folder for step 4)
3. `python3 -m http.server 8765` in the repo root, then `python3 scripts/monkey-walk/ray.py` (needs playwright + chromium) -> `cols.json`
4. `node scripts/monkey-walk/bake.mjs` -> `public/models/monkey_walk.bin`

`cols.json` and `monkey_temple_opt.glb` in this folder are build artefacts (gitignored).
