# Shrinks the two downloaded lion models for phones (numpy + Pillow only):
#   python3 scripts/lion/optimize.py lion.glb chinese_lion_statue.glb
# Keeps geometry, rig and animation. Drops tangents, extra UV sets and the normal / roughness textures (the game uses
# Lambert materials), resizes the colour texture to 512 px and stores normals, UVs and weights in fewer bytes.
import io, json, struct, sys
import numpy as np
from PIL import Image

CT = {5120: np.int8, 5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def load(path):
    d = open(path, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]
    return json.loads(d[20:20 + n]), d[28 + n:]

def read(j, b, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]
    t = CT[a['componentType']]; k = NC[a['type']]; size = np.dtype(t).itemsize * k
    stride = v.get('byteStride') or size; off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(b, np.uint8, stride * (a['count'] - 1) + size, off)
    raw = np.lib.stride_tricks.as_strided(raw, (a['count'], size), (stride, 1))
    out = np.ascontiguousarray(raw).view(t).reshape(a['count'], k)
    if a.get('normalized') and t != np.float32: out = out / np.iinfo(t).max
    return out

class Writer:
    def __init__(self): self.bin = bytearray(); self.views = []; self.acc = []
    def view(self, data, stride=None, target=None):
        while len(self.bin) % 4: self.bin.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if stride: v['byteStride'] = stride
        if target: v['target'] = target
        self.bin += data; self.views.append(v); return len(self.views) - 1
    def add(self, arr, type_, ct, normalized=False, target=None, bounds=False):
        arr = np.asarray(arr, CT[ct]); n = len(arr); row = arr.reshape(n, -1)
        size = row.shape[1] * row.itemsize; stride = None
        raw = row.tobytes()
        if target == 34962 and size % 4:                       # vertex attributes must be 4-byte aligned
            stride = size + 4 - size % 4
            pad = np.zeros((n, stride), np.uint8); pad[:, :size] = np.frombuffer(raw, np.uint8).reshape(n, size); raw = pad.tobytes()
        a = {'bufferView': self.view(raw, stride, target), 'componentType': ct, 'count': n, 'type': type_}
        if normalized: a['normalized'] = True
        if bounds: a['min'] = np.atleast_1d(arr.min(0)).tolist(); a['max'] = np.atleast_1d(arr.max(0)).tolist()
        self.acc.append(a); return len(self.acc) - 1
    def save(self, path, j):
        while len(self.bin) % 4: self.bin.append(0)
        j.update(buffers=[{'byteLength': len(self.bin)}], bufferViews=self.views, accessors=self.acc)
        js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(self.bin)))
            f.write(struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(self.bin), b'BIN\0') + self.bin)
        print(path, (28 + len(js) + len(self.bin)) // 1024, 'KB')

def texture(w, j, b, material, size):
    src = j['textures'][material['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
    v = j['bufferViews'][j['images'][src]['bufferView']]; o = v.get('byteOffset', 0)
    img = Image.open(io.BytesIO(b[o:o + v['byteLength']])).convert('RGB').resize((size, size), Image.LANCZOS)
    out = io.BytesIO(); img.save(out, 'JPEG', quality=85)
    return w.view(out.getvalue())

def material(view):
    return {'images': [{'bufferView': view, 'mimeType': 'image/jpeg'}], 'textures': [{'source': 0, 'sampler': 0}],
            'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
            'materials': [{'doubleSided': True, 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0, 'roughnessFactor': 1}}]}

def primitive(w, j, b, p, M=None):
    A = p['attributes']; pos = read(j, b, A['POSITION']).astype(float); nor = read(j, b, A['NORMAL']).astype(float)
    uv = read(j, b, A['TEXCOORD_0']).astype(float); idx = read(j, b, p['indices']).ravel()
    if M is not None:
        pos = pos @ M[:3, :3].T + M[:3, 3]; nor = nor @ np.linalg.inv(M[:3, :3]); nor /= np.linalg.norm(nor, axis=1)[:, None] + 1e-12
    return pos, nor, uv, idx, A

def emit(w, j, b, pos, nor, uv, idx, A=None):
    out = {'POSITION': w.add(pos, 'VEC3', 5126, target=34962, bounds=True),
           'NORMAL': w.add(np.round(nor * 127), 'VEC3', 5120, True, 34962)}
    if uv.min() >= 0 and uv.max() <= 1: out['TEXCOORD_0'] = w.add(np.round(uv * 65535), 'VEC2', 5123, True, 34962)
    else: out['TEXCOORD_0'] = w.add(uv, 'VEC2', 5126, target=34962)
    if A and 'JOINTS_0' in A:
        jt = read(j, b, A['JOINTS_0']); wt = read(j, b, A['WEIGHTS_0']).astype(float)
        wt = wt / wt.sum(1)[:, None]; q = np.round(wt * 255).astype(int)
        q[np.arange(len(q)), q.argmax(1)] += 255 - q.sum(1)
        out['JOINTS_0'] = w.add(jt, 'VEC4', 5121, target=34962); out['WEIGHTS_0'] = w.add(q, 'VEC4', 5121, True, 34962)
    return {'attributes': out, 'material': 0,
            'indices': w.add(idx, 'SCALAR', 5123 if len(pos) < 65536 else 5125, target=34963)}

def lion(src, dst):                                             # animated: node tree, skin and clip stay as they are
    j, b = load(src); w = Writer()
    meshes = [{'primitives': [emit(w, j, b, *primitive(w, j, b, p)) for p in m['primitives']]} for m in j['meshes']]
    skins = [{**s, 'inverseBindMatrices': w.add(read(j, b, s['inverseBindMatrices']), 'MAT4', 5126)} for s in j['skins']]
    anims = []
    for an in j['animations']:
        samplers = []
        for s in an['samplers']:
            out = read(j, b, s['output']); kind = j['accessors'][s['output']]['type']
            samplers.append({'interpolation': s.get('interpolation', 'LINEAR'),
                             'input': w.add(read(j, b, s['input']).ravel(), 'SCALAR', 5126, bounds=True),
                             'output': w.add(out, kind, 5126)})
        anims.append({'name': an.get('name'), 'channels': an['channels'], 'samplers': samplers})
    tex = texture(w, j, b, j['materials'][0], 512)
    w.save(dst, {'asset': j['asset'], 'scene': j.get('scene', 0), 'scenes': j['scenes'], 'nodes': j['nodes'], 'meshes': meshes,
                 'skins': skins, 'animations': anims, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], **material(tex)})

def statue(src, dst):                                           # static: everything merged into one mesh
    j, b = load(src); w = Writer(); got = []
    def matrix(nd): return np.array(nd['matrix']).reshape(4, 4).T if 'matrix' in nd else np.eye(4)
    def walk(i, M):
        nd = j['nodes'][i]; M = M @ matrix(nd)
        assert not set(nd) & {'translation', 'rotation', 'scale'}
        if 'mesh' in nd: got.extend(primitive(w, j, b, p, M)[:4] for p in j['meshes'][nd['mesh']]['primitives'])
        for c in nd.get('children', []): walk(c, M)
    for r in j['scenes'][0]['nodes']: walk(r, np.eye(4))
    base = np.cumsum([0] + [len(g[0]) for g in got])
    pos, nor, uv = (np.concatenate([g[k] for g in got]) for k in range(3))
    idx = np.concatenate([g[3].astype(int) + base[i] for i, g in enumerate(got)])
    c = (pos.min(0) + pos.max(0)) / 2; c[1] = pos[:, 1].min(); pos = pos - c      # stands on the origin
    print('statue size', np.ptp(pos, axis=0).round(2))
    prim = emit(w, j, b, pos, nor, uv, idx)
    tex = texture(w, j, b, j['materials'][0], 512)
    w.save(dst, {'asset': j['asset'], 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0}], 'meshes': [{'primitives': [prim]}],
                 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], **material(tex)})

lion(sys.argv[1], 'public/models/lion.glb')
statue(sys.argv[2], 'public/models/lion_statue.glb')
