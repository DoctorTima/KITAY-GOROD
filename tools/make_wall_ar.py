"""AR-версии макета всей стены: модель стоит на листе плана А. Хотева (1852–1853).

    python3 tools/make_wall_ar.py <полный скан листа Хотева, jpg/png>

Создаёт models/wall-1629-ar.glb, models/wall-1629-ar.usdz, models/wall-1913-ar.glb,
models/wall-1913-ar.usdz. Исходные wall-<год>.glb и wall-<год>.usdz не меняются:
их по-прежнему использует 3D-просмотр на странице.

Как устроено:
- лист совмещается с моделью по точкам маршрута из catalog.js (координаты листа)
  и центрам корпусов башен в модели — масштаб и сдвиг по МНК;
- под стеной лежит рельеф: высоты взяты с нижних отметок стены и башен
  (север выше реки примерно на 23 м), поэтому стена не висит над листом;
- рельеф стоит на подставке с ровным дном, как музейный макет на столе.

Нужны: numpy, pillow, usd-core (pip install numpy pillow usd-core) и node.js.

После генерации прогоните USDZ через tools/fix_usdz_quicklook.py — иначе в Quick Look
детали будут фиолетовыми (материалы у экземпляров не находятся).
"""
import io
import json
import math
import shutil
import struct
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PLAN_W = 900.0                      # ширина листа в координатах маршрута (catalog.js → route)
RECT = (250, 43, 777, 606)          # x0, z0, x1, z1 — участок листа под макетом
TEX = (1920, 2048)                  # текстура листа, пикселей
GRID = 4.8                          # шаг сетки рельефа, единиц листа (≈ 10 м)
SINK = 0.6                          # рельеф чуть ниже оснований, м в натуре
PLINTH = 3.0                        # толщина подставки под самой низкой точкой, м в натуре
PAPER, INK = (0xd4, 0xc5, 0xa4), (0x4f, 0x40, 0x30)
SIDE = (0.323, 0.254, 0.162)        # цвет боков подставки, линейный (#9a8a70)


# ---------- glTF: чтение, мировые матрицы, запись ----------
def read_glb(path):
    b = Path(path).read_bytes()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    bl = struct.unpack('<I', b[20 + jl:24 + jl])[0]
    return j, bytearray(b[28 + jl:28 + jl + bl])


def write_glb(path, j, binary):
    while len(binary) % 4:
        binary.append(0)
    j['buffers'][0]['byteLength'] = len(binary)
    js = json.dumps(j, ensure_ascii=False, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    out = struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(js), b'JSON') + js
    out += struct.pack('<I4s', len(binary), b'BIN\x00') + bytes(binary)
    Path(path).write_bytes(out)


def node_matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], float).reshape(4, 4).T
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m = np.eye(4)
    m[:3, :3] = r @ np.diag(n.get('scale', [1, 1, 1]))
    m[:3, 3] = n.get('translation', [0, 0, 0])
    return m


def local_boxes(j):
    """Габариты сеток в системе корневого узла (метры в натуре, лист Хотева)."""
    nodes, root = j['nodes'], j['scenes'][0]['nodes'][0]
    parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    out = []
    for i, n in enumerate(nodes):
        if 'mesh' not in n:
            continue
        m, k, names = node_matrix(n), i, [n.get('name', '')]
        while k in parent and parent[k] != root:
            k = parent[k]
            m = node_matrix(nodes[k]) @ m
            names.append(nodes[k].get('name', ''))
        for p in j['meshes'][n['mesh']]['primitives']:
            a = j['accessors'][p['attributes']['POSITION']]
            lo, hi = np.array(a['min']), np.array(a['max'])
            c = np.array([[x, y, z, 1] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]) @ m.T
            out.append((names, c[:, :3].min(0), c[:, :3].max(0)))
    return out


# ---------- рельеф по модели ----------
def terrain(j, route):
    boxes = local_boxes(j)
    anchors = {}
    for k, *_ in route:
        hull = [(lo, hi) for names, lo, hi in boxes if names[0] == k + '-hull' or (len(names) > 1 and names[1] == k + '-hull')]
        part = [(lo, hi) for names, lo, hi in boxes if k in (names[-1], names[0])]
        src = hull or part
        if src:
            lo = np.min([b[0] for b in src], 0)
            hi = np.max([b[1] for b in src], 0)
            anchors[k] = ((lo + hi) / 2, lo[1])
    P = np.array([[x, z] for k, x, z, e in route if k in anchors], float)
    M = np.array([[anchors[k][0][0], anchors[k][0][2]] for k, *_ in route if k in anchors])

    def solve(p, m):
        pm, mm = p.mean(0), m.mean(0)
        s = ((p - pm) * (m - mm)).sum() / ((p - pm) ** 2).sum()
        return s, mm - s * pm
    s, t = solve(P, M)
    miss = np.linalg.norm(P * s + t - M, axis=1)
    keep = miss <= max(np.median(miss) * 3, s * 2)
    s, t = solve(P[keep], M[keep])
    offset = np.median([anchors[k][1] - e for k, x, z, e in route if k in anchors])

    lows = {}
    for names, lo, hi in boxes:
        if not any(n.endswith('_fabric') or n.endswith('-hull') for n in names):
            continue
        cx, cz = (lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2
        key = (math.floor(cx / 8), math.floor(cz / 8))
        if key not in lows or lo[1] < lows[key][2]:
            lows[key] = (cx, cz, lo[1])
    for k, x, z, e in route:
        wx, wz = s * x + t[0], s * z + t[1]
        lows.setdefault((math.floor(wx / 8), math.floor(wz / 8)), (wx, wz, e + offset))
    S = np.array(list(lows.values()))

    x0, z0, x1, z1 = RECT
    nx, nz = round((x1 - x0) / GRID), round((z1 - z0) / GRID)
    px, pz = np.meshgrid(np.linspace(x0, x1, nx + 1), np.linspace(z0, z1, nz + 1))   # [z, x]
    X, Z = s * px + t[0], s * pz + t[1]
    d2 = (X[..., None] - S[:, 0]) ** 2 + (Z[..., None] - S[:, 1]) ** 2
    w = 1 / np.maximum(d2, 1e-6) ** 1.5
    Y = (w * S[:, 2]).sum(-1) / w.sum(-1) - SINK
    U, V = (px - x0) / (x1 - x0), (pz - z0) / (z1 - z0)
    return X, Y, Z, U, V, s


def build_mesh(X, Y, Z, U, V):
    """Верх (лист) и подставка: бока и дно. Координаты — метры в натуре."""
    nz, nx = X.shape
    top = np.stack([X, Y, Z], -1).reshape(-1, 3)
    dYdx = np.gradient(Y, axis=1) / np.gradient(X, axis=1)
    dYdz = np.gradient(Y, axis=0) / np.gradient(Z, axis=0)
    n = np.stack([-dYdx, np.ones_like(Y), -dYdz], -1)
    n = (n / np.linalg.norm(n, axis=-1, keepdims=True)).reshape(-1, 3)
    uv = np.stack([U, V], -1).reshape(-1, 2)
    idx = []
    for r in range(nz - 1):
        for c in range(nx - 1):
            a, b, cc, d = r * nx + c, r * nx + c + 1, (r + 1) * nx + c, (r + 1) * nx + c + 1
            idx += [a, cc, b, b, cc, d]
    bottom = Y.min() - PLINTH
    ring = [(0, c) for c in range(nx)] + [(r, nx - 1) for r in range(1, nz)] + \
           [(nz - 1, c) for c in range(nx - 2, -1, -1)] + [(r, 0) for r in range(nz - 2, 0, -1)]
    centre = np.array([X.mean(), Z.mean()])
    sp, sn, si = [], [], []
    for i in range(len(ring)):
        (r0, c0), (r1, c1) = ring[i], ring[(i + 1) % len(ring)]
        p0, p1 = np.array([X[r0, c0], Y[r0, c0], Z[r0, c0]]), np.array([X[r1, c1], Y[r1, c1], Z[r1, c1]])
        q0, q1 = p0.copy(), p1.copy()
        q0[1] = q1[1] = bottom
        e = p1 - p0
        out = np.array([e[2], 0, -e[0]])
        mid = (p0[[0, 2]] + p1[[0, 2]]) / 2 - centre
        if out[0] * mid[0] + out[2] * mid[1] < 0:
            out = -out
        out /= np.linalg.norm(out)
        base = len(sp)
        sp += [p0, p1, q0, q1]
        sn += [out] * 4
        tri = [base, base + 2, base + 1, base + 1, base + 2, base + 3]
        v = np.cross(sp[tri[1]] - sp[tri[0]], sp[tri[2]] - sp[tri[0]])
        if v @ out < 0:
            tri = [base, base + 1, base + 2, base + 1, base + 3, base + 2]
        si += tri
    corners = [(X[0, 0], Z[0, 0]), (X[0, -1], Z[0, -1]), (X[-1, -1], Z[-1, -1]), (X[-1, 0], Z[-1, 0])]
    base = len(sp)
    for cx, cz in corners:
        sp.append(np.array([cx, bottom, cz]))
        sn.append(np.array([0, -1, 0]))
    tri = [base, base + 1, base + 2, base, base + 2, base + 3]
    if np.cross(sp[tri[1]] - sp[tri[0]], sp[tri[2]] - sp[tri[0]])[1] > 0:
        tri = [base, base + 2, base + 1, base, base + 3, base + 2]
    si += tri
    return (top.astype(np.float32), n.astype(np.float32), uv.astype(np.float32), np.array(idx, np.uint32),
            np.array(sp, np.float32), np.array(sn, np.float32), np.array(si, np.uint32))


def sheet_texture(scan):
    Image.MAX_IMAGE_PIXELS = None
    src = Image.open(scan).convert('RGB')
    k = src.width / PLAN_W
    x0, z0, x1, z1 = RECT
    img = src.crop((round(x0 * k), round(z0 * k), round(x1 * k), round(z1 * k))).resize(TEX, Image.LANCZOS)
    a = np.asarray(img, float) / 255
    a = a.mean(2, keepdims=True) * .85 + a * .15
    paper, ink = np.array(PAPER) / 255, np.array(INK) / 255
    a = ink + (paper - ink) * np.clip((a - .08) / .88, 0, 1)
    out = Image.fromarray((a * 255).clip(0, 255).astype('uint8'))
    d = ImageDraw.Draw(out)
    d.rectangle((14, 14, TEX[0] - 15, TEX[1] - 15), outline=INK, width=4)
    buf = io.BytesIO()
    out.save(buf, 'JPEG', quality=84, optimize=True, progressive=False)
    return buf.getvalue()


# ---------- запись GLB ----------
def add_to_glb(j, binary, geo, jpeg):
    top, tn, tuv, ti, sp, sn, si = geo

    def view(data, target=None):
        while len(binary) % 4:
            binary.append(0)
        off = len(binary)
        binary.extend(data)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            v['target'] = target
        j['bufferViews'].append(v)
        return len(j['bufferViews']) - 1

    def acc(arr, kind, target, minmax=False):
        comp = 5126 if arr.dtype == np.float32 else 5125
        a = {'bufferView': view(arr.tobytes(), target), 'componentType': comp, 'count': len(arr), 'type': kind}
        if minmax:
            a['min'], a['max'] = arr.min(0).tolist(), arr.max(0).tolist()
        j['accessors'].append(a)
        return len(j['accessors']) - 1

    img = view(jpeg)
    j.setdefault('images', []).append({'bufferView': img, 'mimeType': 'image/jpeg', 'name': 'khotev-1852-sheet'})
    j.setdefault('samplers', []).append({'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071})
    j.setdefault('textures', []).append({'source': len(j['images']) - 1, 'sampler': len(j['samplers']) - 1})
    j['materials'].append({'name': 'map-sheet', 'pbrMetallicRoughness': {
        'baseColorTexture': {'index': len(j['textures']) - 1}, 'metallicFactor': 0, 'roughnessFactor': 1}})
    j['materials'].append({'name': 'map-plinth', 'pbrMetallicRoughness': {
        'baseColorFactor': [*SIDE, 1], 'metallicFactor': 0, 'roughnessFactor': 1}})
    m_sheet, m_side = len(j['materials']) - 2, len(j['materials']) - 1
    prims = [
        {'attributes': {'POSITION': acc(top, 'VEC3', 34962, True), 'NORMAL': acc(tn, 'VEC3', 34962),
                        'TEXCOORD_0': acc(tuv, 'VEC2', 34962)}, 'indices': acc(ti, 'SCALAR', 34963), 'material': m_sheet},
        {'attributes': {'POSITION': acc(sp, 'VEC3', 34962, True), 'NORMAL': acc(sn, 'VEC3', 34962)},
         'indices': acc(si, 'SCALAR', 34963), 'material': m_side},
    ]
    j['meshes'].append({'name': 'map-khotev-1852', 'primitives': prims})
    j['nodes'].append({'name': 'map-khotev-1852', 'mesh': len(j['meshes']) - 1, 'extras': {
        'source': 'План Китай-города А. Хотева, 1852–1853, общественное достояние',
        'note': 'Подложка: лист совмещён по точкам маршрута, рельеф — по основаниям стены'}})
    root = j['scenes'][0]['nodes'][0]
    j['nodes'][root]['children'].append(len(j['nodes']) - 1)


# ---------- запись USDZ ----------
def add_to_usdz(src, dst, geo, jpeg):
    from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade, Vt
    top, tn, tuv, ti, sp, sn, si = geo
    tmp = Path(tempfile.mkdtemp())
    with zipfile.ZipFile(src) as z:
        z.extractall(tmp)
    (tmp / 'tex').mkdir(exist_ok=True)
    (tmp / 'tex' / 'map-khotev.jpg').write_bytes(jpeg)
    stage = Usd.Stage.Open(str(tmp / 'scene.usdc'))
    arch = '/Model/Architecture'
    UsdGeom.Xform.Define(stage, arch + '/Map_khotev_1852')

    def mesh(path, pts, nrm, ids, mat, st=None):
        m = UsdGeom.Mesh.Define(stage, path)
        m.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(pts))
        m.CreateFaceVertexCountsAttr(Vt.IntArray([3] * (len(ids) // 3)))
        m.CreateFaceVertexIndicesAttr(Vt.IntArray(ids.astype(int).tolist()))
        m.CreateNormalsAttr(Vt.Vec3fArray.FromNumpy(nrm))
        m.SetNormalsInterpolation(UsdGeom.Tokens.vertex)
        m.CreateSubdivisionSchemeAttr(UsdGeom.Tokens.none)
        m.CreateDoubleSidedAttr(False)
        m.CreateExtentAttr(Vt.Vec3fArray([Gf.Vec3f(*pts.min(0).tolist()), Gf.Vec3f(*pts.max(0).tolist())]))
        if st is not None:
            pv = UsdGeom.PrimvarsAPI(m).CreatePrimvar('st', Sdf.ValueTypeNames.TexCoord2fArray, UsdGeom.Tokens.vertex)
            pv.Set(Vt.Vec2fArray.FromNumpy(st))
        UsdShade.MaterialBindingAPI.Apply(m.GetPrim()).Bind(mat)

    looks = '/Model/Looks/'
    sheet = UsdShade.Material.Define(stage, looks + 'map_sheet')
    pre = UsdShade.Shader.Define(stage, looks + 'map_sheet/Preview')
    pre.CreateIdAttr('UsdPreviewSurface')
    pre.CreateInput('metallic', Sdf.ValueTypeNames.Float).Set(0.0)
    pre.CreateInput('roughness', Sdf.ValueTypeNames.Float).Set(1.0)
    uvr = UsdShade.Shader.Define(stage, looks + 'map_sheet/UV')
    uvr.CreateIdAttr('UsdPrimvarReader_float2')
    uvr.CreateInput('varname', Sdf.ValueTypeNames.String).Set('st')
    tx = UsdShade.Shader.Define(stage, looks + 'map_sheet/Texture')
    tx.CreateIdAttr('UsdUVTexture')
    tx.CreateInput('file', Sdf.ValueTypeNames.Asset).Set('tex/map-khotev.jpg')
    tx.CreateInput('sourceColorSpace', Sdf.ValueTypeNames.Token).Set('sRGB')
    tx.CreateInput('wrapS', Sdf.ValueTypeNames.Token).Set('clamp')
    tx.CreateInput('wrapT', Sdf.ValueTypeNames.Token).Set('clamp')
    tx.CreateInput('st', Sdf.ValueTypeNames.Float2).ConnectToSource(uvr.ConnectableAPI(), 'result')
    pre.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).ConnectToSource(tx.ConnectableAPI(), 'rgb')
    sheet.CreateSurfaceOutput().ConnectToSource(pre.ConnectableAPI(), 'surface')

    side = UsdShade.Material.Define(stage, looks + 'map_plinth')
    sp_ = UsdShade.Shader.Define(stage, looks + 'map_plinth/Preview')
    sp_.CreateIdAttr('UsdPreviewSurface')
    sp_.CreateInput('diffuseColor', Sdf.ValueTypeNames.Color3f).Set(Gf.Vec3f(*SIDE))
    sp_.CreateInput('metallic', Sdf.ValueTypeNames.Float).Set(0.0)
    sp_.CreateInput('roughness', Sdf.ValueTypeNames.Float).Set(1.0)
    side.CreateSurfaceOutput().ConnectToSource(sp_.ConnectableAPI(), 'surface')

    st = tuv.copy()
    st[:, 1] = 1 - st[:, 1]                      # у USD начало текстуры снизу
    mesh(arch + '/Map_khotev_1852/Sheet', top, tn, ti, sheet, st)
    mesh(arch + '/Map_khotev_1852/Plinth', sp, sn, si, side)
    stage.GetRootLayer().Save()
    Path(dst).unlink(missing_ok=True)
    # тот же порядок файлов и пути tex/…, что в исходном USDZ; выравнивание делает ZipFileWriter
    with Sdf.ZipFileWriter.CreateNew(str(dst)) as zw:
        zw.AddFile(str(tmp / 'scene.usdc'), 'scene.usdc')
        for f in sorted((tmp / 'tex').iterdir()):
            zw.AddFile(str(f), 'tex/' + f.name)
    shutil.rmtree(tmp)


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    route = json.loads(subprocess.check_output(
        ['node', '-e', 'global.window={};require("./catalog.js");console.log(JSON.stringify(window.GUIDE_DATA.route))'], cwd=ROOT))
    jpeg = sheet_texture(sys.argv[1])
    for year in (1629, 1913):
        src = ROOT / 'models' / f'wall-{year}'
        j, binary = read_glb(src.with_suffix('.glb'))
        X, Y, Z, U, V, s = terrain(j, route)
        geo = build_mesh(X, Y, Z, U, V)
        add_to_glb(j, binary, geo, jpeg)
        write_glb(ROOT / 'models' / f'wall-{year}-ar.glb', j, binary)
        add_to_usdz(src.with_suffix('.usdz'), ROOT / 'models' / f'wall-{year}-ar.usdz', geo, jpeg)
        print(f'{year}: лист {X.max() - X.min():.0f} × {Z.max() - Z.min():.0f} м в натуре, рельеф {Y.min():.1f}…{Y.max():.1f} м')


if __name__ == '__main__':
    main()
