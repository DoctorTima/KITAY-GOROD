"""Готовит USDZ для Quick Look (iPhone, iPad).

Quick Look не находит материалы у деталей-экземпляров (instanceable), если материал
лежит вне прототипа, и рисует их фиолетовой «заглушкой ошибки». Скрипт:
  1. снимает instanceable со всех экземпляров и «сплющивает» сцену в один слой;
  2. удаляет служебную библиотеку прототипов (/_PrototypeLibrary);
  3. убирает пустые primvars displayColor / displayOpacity;
  4. пишет USDC версии 0.8.0 (читается и старыми iOS) и упаковывает с текстурами,
     данные каждого файла выровнены по 64 байта.

Запуск: USD_WRITE_NEW_USDC_FILES_AS_VERSION=0.8.0 python3 tools/fix_usdz_quicklook.py models/*.usdz
"""
import os
import sys
import tempfile
import zipfile
from pathlib import Path

from pxr import Sdf, Usd, UsdGeom, UsdShade


def fix(path: Path) -> None:
    src = zipfile.ZipFile(path)
    names = src.namelist()
    root = names[0]
    tmp = Path(tempfile.mkdtemp())
    src.extractall(tmp)
    src.close()

    stage = Usd.Stage.Open(str(tmp / root))
    for prim in list(stage.Traverse()):
        if prim.IsInstance():
            prim.SetInstanceable(False)
    flat = stage.Flatten()

    # служебные прототипы больше не нужны
    for spec in list(flat.rootPrims):
        if spec.specifier == Sdf.SpecifierClass:
            del flat.rootPrims[spec.name]

    out_stage = Usd.Stage.Open(flat)
    # Flatten делает пути к текстурам абсолютными — возвращаем относительные (tex/…)
    prefix = str(tmp) + os.sep
    for prim in out_stage.Traverse():
        for attr in prim.GetAttributes():
            if attr.GetTypeName() == Sdf.ValueTypeNames.Asset:
                v = attr.Get()
                if v and v.path.startswith(prefix):
                    attr.Set(Sdf.AssetPath(v.path[len(prefix):]))
    for prim in out_stage.Traverse():
        if prim.IsA(UsdGeom.Mesh):
            pv = UsdGeom.PrimvarsAPI(prim)
            for name in ('displayColor', 'displayOpacity'):
                p = pv.GetPrimvar(name)
                if p and not p.Get():
                    pv.RemovePrimvar(name)

    usdc = tmp / 'out.usdc'
    out_stage.GetRootLayer().Export(str(usdc))

    dst = path.with_suffix('.tmp.usdz')
    if dst.exists():
        dst.unlink()
    w = Sdf.ZipFileWriter.CreateNew(str(dst))
    w.AddFile(str(usdc), root)
    for n in names[1:]:
        w.AddFile(str(tmp / n), n)
    w.Save()
    os.replace(dst, path)


def check(path: Path) -> str:
    st = Usd.Stage.Open(str(path))
    inst = sum(1 for p in st.Traverse() if p.IsInstance())
    meshes = [p for p in st.Traverse() if p.IsA(UsdGeom.Mesh)]
    unbound = [p for p in meshes if not UsdShade.MaterialBindingAPI(p).ComputeBoundMaterial()[0]]
    head = zipfile.ZipFile(path).read(zipfile.ZipFile(path).namelist()[0])[:11]
    tex = sorted({a.Get().path for p in st.Traverse() for a in p.GetAttributes()
                  if a.GetTypeName() == Sdf.ValueTypeNames.Asset and a.Get()})
    bad = [t for t in tex if t.startswith('/') or t not in zipfile.ZipFile(path).namelist()]
    if bad:
        raise SystemExit(f'{path.name}: текстуры не найдены в пакете: {bad}')
    return f'{path.name}: мешей {len(meshes)}, экземпляров {inst}, без материала {len(unbound)}, {head[8:11].hex()}'


if __name__ == '__main__':
    if os.environ.get('USD_WRITE_NEW_USDC_FILES_AS_VERSION') != '0.8.0':
        sys.exit('Запустите с USD_WRITE_NEW_USDC_FILES_AS_VERSION=0.8.0')
    for a in sys.argv[1:]:
        p = Path(a)
        fix(p)
        print(check(p))
