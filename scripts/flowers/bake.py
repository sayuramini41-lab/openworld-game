# Bakes the downloaded flower models (about 19 MB of GLB) into one small sprite atlas, public/textures/flowers.webp.
# Needs numpy + Pillow only.   python3 scripts/flowers/bake.py garden_flower_-_vegetation.glb flowers_lib.glb
import io, json, struct, sys
import numpy as np
from PIL import Image

CELL, SS = 384, 3            # atlas cell size in pixels, supersampling
OUT = 'public/textures/flowers.webp'

def load(path):
    d = open(path, 'rb').read()
    n = struct.unpack('<I', d[12:16])[0]
    return json.loads(d[20:20 + n]), d[28 + n:]

def accessor(j, b, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
    t = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}[a['componentType']]
    k = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    size = np.dtype(t).itemsize * k
    stride = v.get('byteStride') or size
    off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(b, np.uint8, stride * (a['count'] - 1) + size, off)
    raw = np.lib.stride_tricks.as_strided(raw, (a['count'], size), (stride, 1))
    return np.ascontiguousarray(raw).view(t).reshape(a['count'], k)

def matrix(nd):
    if 'matrix' in nd: return np.array(nd['matrix']).reshape(4, 4).T
    x, y, z, w = nd.get('rotation', [0, 0, 0, 1])
    R = np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                  [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                  [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
    M = np.eye(4); M[:3, :3] = R @ np.diag(nd.get('scale', [1, 1, 1])); M[:3, 3] = nd.get('translation', [0, 0, 0])
    return M

def parts(j, b, wanted=None):
    out = []
    def walk(i, M, keep):
        nd = j['nodes'][i]; M = M @ matrix(nd)
        keep = keep or wanted is None or nd.get('name') == wanted
        if 'mesh' in nd and keep:
            for p in j['meshes'][nd['mesh']]['primitives']:
                pos = accessor(j, b, p['attributes']['POSITION']).astype(float)
                pos = pos @ M[:3, :3].T + M[:3, 3]
                idx = accessor(j, b, p['indices']).reshape(-1, 3).astype(int)
                m = j['materials'][p['material']]; pbr = m.get('pbrMetallicRoughness', {})
                f = np.array(pbr.get('baseColorFactor', [1, 1, 1, 1]), float)
                f[:3] = f[:3] ** (1 / 2.2)
                tex = uv = None
                if 'baseColorTexture' in pbr:
                    src = j['textures'][pbr['baseColorTexture']['index']]['source']
                    v = j['bufferViews'][j['images'][src]['bufferView']]; o = v.get('byteOffset', 0)
                    tex = np.asarray(Image.open(io.BytesIO(b[o:o + v['byteLength']])).convert('RGBA'), float) / 255
                    uv = accessor(j, b, p['attributes']['TEXCOORD_0']).astype(float)
                out.append((pos, idx, f, tex, uv))
        for c in nd.get('children', []): walk(c, M, keep)
    for r in j['scenes'][j.get('scene', 0)]['nodes']: walk(r, np.eye(4), False)
    return out

def render(ps, tilt=0.38, yaw=0.5):
    """Orthographic view from slightly above; the plant stands on the bottom edge of the cell."""
    cy, sy, ct, st = np.cos(yaw), np.sin(yaw), np.cos(tilt), np.sin(tilt)
    R = np.array([[1, 0, 0], [0, ct, -st], [0, st, ct]]) @ np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    V = [p[0] @ R.T for p in ps]
    used = np.concatenate([v[np.unique(p[1])] for v, p in zip(V, ps)])
    lo, hi = used.min(0), used.max(0)
    N = CELL * SS; scale = N * 0.96 / max(hi[0] - lo[0], hi[1] - lo[1])
    col = np.zeros((N, N, 4)); zb = np.full((N, N), -1e18)
    light = np.array([0.35, 0.75, 0.56]); light /= np.linalg.norm(light)
    for v, (_, idx, f, tex, uv) in zip(V, ps):
        s = np.empty_like(v)
        s[:, 0] = (v[:, 0] - (lo[0] + hi[0]) / 2) * scale + N / 2
        s[:, 1] = N - 1 - (v[:, 1] - lo[1]) * scale
        s[:, 2] = v[:, 2]
        for t in idx:
            a, c, d = s[t]
            x0, x1 = int(max(0, min(a[0], c[0], d[0]))), int(min(N - 1, max(a[0], c[0], d[0]))) + 1
            y0, y1 = int(max(0, min(a[1], c[1], d[1]))), int(min(N - 1, max(a[1], c[1], d[1]))) + 1
            den = (c[1]-d[1])*(a[0]-d[0]) + (d[0]-c[0])*(a[1]-d[1])
            if abs(den) < 1e-9 or x1 <= x0 or y1 <= y0: continue
            X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5)
            w0 = ((c[1]-d[1])*(X-d[0]) + (d[0]-c[0])*(Y-d[1])) / den
            w1 = ((d[1]-a[1])*(X-d[0]) + (a[0]-d[0])*(Y-d[1])) / den
            w2 = 1 - w0 - w1
            z = w0*a[2] + w1*c[2] + w2*d[2]
            m = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4) & (z > zb[y0:y1, x0:x1])
            if not m.any(): continue
            rgb = np.broadcast_to(f[:3], X.shape + (3,))
            if tex is not None:
                u = w0*uv[t[0], 0] + w1*uv[t[1], 0] + w2*uv[t[2], 0]
                w = w0*uv[t[0], 1] + w1*uv[t[1], 1] + w2*uv[t[2], 1]
                th, tw = tex.shape[:2]
                tx = tex[(np.mod(w, 1) * th).astype(int) % th, (np.mod(u, 1) * tw).astype(int) % tw]
                m &= tx[..., 3] > 0.4
                rgb = tx[..., :3] * f[:3]
            n = np.cross(v[t[1]] - v[t[0]], v[t[2]] - v[t[0]]); n /= np.linalg.norm(n) + 1e-12
            if n[2] < 0: n = -n                      # leaves are two sided
            shade = 0.68 + 0.42 * max(0.0, float(n @ light))
            zb[y0:y1, x0:x1][m] = z[m]
            col[y0:y1, x0:x1][m, :3] = np.clip(rgb[m] * shade, 0, 1)
            col[y0:y1, x0:x1][m, 3] = 1
    # downsample with premultiplied alpha
    c = col.reshape(CELL, SS, CELL, SS, 4)
    al = c[..., 3].mean((1, 3)); rgb = (c[..., :3] * c[..., 3:]).mean((1, 3)) / np.maximum(al, 1e-6)[..., None]
    # bleed the colour into the empty pixels so mipmaps get no dark fringe
    have = al > 0
    for _ in range(12):
        acc = np.zeros_like(rgb); cnt = np.zeros(al.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            h = np.roll(have, (dy, dx), (0, 1)); acc += np.roll(rgb * have[..., None], (dy, dx), (0, 1)); cnt += h
        grow = ~have & (cnt > 0); rgb[grow] = acc[grow] / cnt[grow, None]; have = have | grow
    return (np.dstack([rgb, al]) * 255).round().astype(np.uint8)

garden = load(sys.argv[1]); lib = load(sys.argv[2])
cells = [render(parts(*garden))]
lit = cells[0][..., :3] / 255.0
cells[0][..., :3] = (np.clip(lit ** 0.68 * 1.08, 0, 1) * 255).astype(np.uint8)   # this one is very dark next to the game's grass
for name in ('lakegrass.001', 'lakegrass.006', 'Cylinder.005'):     # the three light plants of the library
    cells.append(render(parts(*lib, wanted=name)))
atlas = np.concatenate(cells, 1)
Image.fromarray(atlas, 'RGBA').save(OUT, quality=90, method=6, exact=True)
prev = Image.new('RGBA', (CELL * 4, CELL), (110, 170, 80, 255)); prev.alpha_composite(Image.fromarray(atlas, 'RGBA'))
prev.save('/tmp/claude-0/-home-claude/36b0597c-64d9-5d16-a96c-a6eeab90f587/scratchpad/atlas.png')
