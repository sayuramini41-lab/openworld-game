# Eagle model tools
`public/models/eagle_statue.glb` (statue inside the Monkey Temple) and `public/models/eagle_fly.glb` (the animated eagle the
player turns into) were shrunk from the uploaded originals with `optimize.mjs`
(statue 200k tris / 6.7 MB -> 7.8k tris / 0.33 MB; eagle texture 1024 png -> 512 webp, 3.3 MB -> 0.6 MB).
Edit the two input paths at the top of the script, run `npm i --no-save @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp`, then `node scripts/eagle/optimize.mjs`.
