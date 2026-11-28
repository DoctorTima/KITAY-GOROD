"""Пересобрать deploy/manifest.json после изменения файлов сайта.

    python3 deploy/make_manifest.py

Манифест перечисляет каждый файл с размером и SHA-256; по нему работает check_deploy.py.
"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", "__pycache__", "krasnye-vorota"}  # соседний проект проверяется отдельно

files = []
for f in sorted(ROOT.rglob("*")):
    rel = f.relative_to(ROOT).as_posix()
    if not f.is_file() or rel == "deploy/manifest.json" or SKIP_DIRS & set(f.relative_to(ROOT).parts):
        continue
    data = f.read_bytes()
    files.append({"path": rel, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})

manifest = {
    "title": "MoscowWalks · Китайгородская стена",
    "example": {"glb": "models/tret-1913.glb", "route": "tretyakovskiy/1913"},
    "files": files,
}
(ROOT / "deploy" / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
models = sum(1 for x in files if x["path"].startswith("models/"))
print(f"Манифест: {len(files)} файлов, из них моделей {models}.")
