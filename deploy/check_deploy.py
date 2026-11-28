"""Проверка размещённой страницы «Китайгородская стена».

    python3 deploy/check_deploy.py https://example.ru/kitay-gorod/
    python3 deploy/check_deploy.py https://example.ru/kitay-gorod/ --full   # скачать всё и сверить SHA-256
    python3 deploy/check_deploy.py --local                                  # сверить распакованные файлы на диске

Для каждого файла из deploy/manifest.json проверяются код 200, тип содержимого,
размер и сигнатура (glTF для GLB, ZIP для USDZ), а также то, что сервер не подменил
отсутствующий файл страницей index.html. Нужен только Python 3.8+.
"""
import hashlib
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = json.loads((Path(__file__).resolve().parent / "manifest.json").read_text(encoding="utf-8"))
EXPECT = {
    ".glb": ("model/gltf-binary",),
    ".usdz": ("model/vnd.usdz+zip",),
    ".webp": ("image/webp",),
    ".woff2": ("font/woff2", "application/font-woff2", "application/octet-stream"),
    ".ttf": ("font/ttf", "font/sfnt", "application/x-font-ttf", "application/octet-stream"),
    ".js": ("text/javascript", "application/javascript", "application/x-javascript"),
    ".css": ("text/css",),
    ".html": ("text/html",),
    ".svg": ("image/svg+xml",),
    ".txt": ("text/plain",),
}
MAGIC = {".glb": b"glTF", ".usdz": b"PK\x03\x04", ".webp": b"RIFF", ".woff2": b"wOF2"}
STRICT = {".glb", ".usdz"}  # для AR тип должен совпадать точно


def local_check():
    bad = 0
    for item in MANIFEST["files"]:
        f = ROOT / item["path"]
        if not f.is_file():
            print("НЕТ ФАЙЛА ", item["path"]); bad += 1; continue
        data = f.read_bytes()
        if len(data) != item["size"] or hashlib.sha256(data).hexdigest() != item["sha256"]:
            print("ОТЛИЧАЕТСЯ", item["path"]); bad += 1
    total = len(MANIFEST["files"])
    print(f"\nНа диске: {total - bad} из {total} файлов совпадают с манифестом.")
    return bad == 0


def fetch(base, item, full):
    url = urllib.parse.urljoin(base, urllib.parse.quote(item["path"]))
    ext = Path(item["path"]).suffix.lower() or ".html"  # корень сайта отдаёт index.html
    req = urllib.request.Request(url, headers={"User-Agent": "MoscowWalks-deploy-check/1.0"})
    if not full:
        req.add_header("Range", "bytes=0-63")
    problems = []
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            status = r.status
            ctype = (r.headers.get("Content-Type") or "").split(";")[0].strip().lower()
            body = r.read() if full else r.read(64)
            total = None
            if r.headers.get("Content-Range"):
                total = int(r.headers["Content-Range"].rsplit("/", 1)[1])
            elif r.headers.get("Content-Length") and status == 200 and not r.headers.get("Content-Encoding"):
                total = int(r.headers["Content-Length"])
            if r.headers.get("Content-Encoding") and ext in STRICT:
                problems.append(f"сжатие {r.headers['Content-Encoding']} поверх модели — лучше отключить")
    except urllib.error.HTTPError as e:
        return item["path"], [f"HTTP {e.code}"]
    except Exception as e:  # сеть, сертификат, таймаут
        return item["path"], [f"ошибка соединения: {e}"]
    if status not in (200, 206):
        problems.append(f"HTTP {status}")
    allowed = EXPECT.get(ext)
    if allowed and ctype not in allowed:
        level = "ТИП" if ext in STRICT else "тип"
        problems.append(f"{level} {ctype or 'не указан'}, нужен {allowed[0]}")
    if ext != ".html" and body[:15].lstrip().lower().startswith((b"<!doctype", b"<html")):
        problems.append("вместо файла пришла HTML-страница (файл не загружен или сработал fallback)")
    elif ext in MAGIC and not body.startswith(MAGIC[ext]):
        problems.append("неверная сигнатура файла")
    if total is not None and total != item["size"]:
        problems.append(f"размер {total}, ожидалось {item['size']}")
    if full and hashlib.sha256(body).hexdigest() != item["sha256"]:
        problems.append("SHA-256 не совпадает")
    return item["path"], problems


def remote_check(base, full):
    if not base.endswith("/"):
        base += "/"
    if not base.startswith("https://"):
        print("Внимание: адрес не HTTPS. Quick Look и Scene Viewer с веб-страницы требуют HTTPS.\n")
    files = [i for i in MANIFEST["files"] if not i["path"].startswith("deploy/")
             and i["path"] not in (".htaccess", "_headers", "vercel.json", "web.config", ".nojekyll", "README.md", ".gitignore")]
    index = next(i for i in MANIFEST["files"] if i["path"] == "index.html")
    files.insert(0, {**index, "path": ""})  # адрес папки без index.html
    results = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for path, problems in pool.map(lambda i: fetch(base, i, full), files):
            results.append((path or "(адрес папки → index.html)", problems))
    bad = [(p, pr) for p, pr in results if pr]
    for p, pr in bad:
        print(f"✗ {p}: " + "; ".join(pr))
    models = [p for p, pr in results if p.endswith((".glb", ".usdz")) and not pr]
    posters = [p for p, pr in results if p.startswith("posters/") and not pr]
    print(f"\nПроверено {len(results)} адресов: {len(results) - len(bad)} в порядке, {len(bad)} с замечаниями.")
    want_m = sum(1 for i in MANIFEST["files"] if i["path"].startswith("models/"))
    want_p = sum(1 for i in MANIFEST["files"] if i["path"].startswith("posters/"))
    print(f"Модели GLB/USDZ в порядке: {len(models)} из {want_m} · постеры: {len(posters)} из {want_p}.")
    glb = urllib.parse.urljoin(base, MANIFEST["example"]["glb"])
    back = base + "?ar_fallback=1#object/" + MANIFEST["example"]["route"]
    intent = ("intent://arvr.google.com/scene-viewer/1.0?file=" + urllib.parse.quote(glb, safe="")
              + "&mode=ar_preferred&resizable=true#Intent;scheme=https;package=com.google.android.googlequicksearchbox;"
              "action=android.intent.action.VIEW;S.browser_fallback_url=" + urllib.parse.quote(back, safe="") + ";end;")
    print("\nAndroid, ссылка Scene Viewer для Третьяковского проезда (1913), как её строит страница:\n" + intent)
    print("Ручная проверка: " + base + "#guide и " + base + "#object/vladimirskie/1913")
    return not bad


def main():
    if "--local" in sys.argv:
        ok = local_check()
    else:
        urls = [a for a in sys.argv[1:] if not a.startswith("--")]
        if not urls:
            print(__doc__); sys.exit(2)
        ok = remote_check(urls[0], "--full" in sys.argv)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
