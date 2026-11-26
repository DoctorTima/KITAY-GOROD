"""Локальный просмотр сайта с правильными MIME-типами моделей.

Запуск из папки сайта (где лежит index.html):
    python3 deploy/serve.py            → http://127.0.0.1:8000/
    python3 deploy/serve.py 8080 --lan → доступно другим устройствам в сети (без HTTPS AR не запустится)
"""
import http.server
import socketserver
import sys
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TYPES = {
    ".glb": "model/gltf-binary",
    ".usdz": "model/vnd.usdz+zip",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".ttf": "font/ttf",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, **TYPES}

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        if self.path.split("?")[0].endswith((".glb", ".usdz")):
            self.send_header("Access-Control-Allow-Origin", "*")
        super().end_headers()


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    port = int(args[0]) if args else 8000
    host = "0.0.0.0" if "--lan" in sys.argv else "127.0.0.1"
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer((host, port), partial(Handler, directory=str(ROOT))) as httpd:
        print(f"Сайт: http://127.0.0.1:{port}/  ·  экскурсоводу: http://127.0.0.1:{port}/#guide  ·  Ctrl+C — остановить")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
