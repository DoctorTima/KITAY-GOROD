# Красные ворота. Дело о пропавшей арке

Интерактивное расследование в пяти уликах о Красных воротах. В нём есть архивные снимки, исторические сцены 1704–1753 годов, глава о сносе 1927 года и 3D-модель ворот, которую можно поставить рядом в дополненной реальности.

**Сайт:** https://doctortima.github.io/KITAY-GOROD/krasnye-vorota/

Лежит отдельной папкой в репозитории «Китайгородской стены»: оба проекта — демо для MoscowWalks, у них общий GitHub Pages. Папку можно целиком перенести в свой репозиторий, ссылки внутри относительные.

Концепция DGC.Interactive для MoscowWalks. Это не официальный сайт MoscowWalks. Страница закрыта от поисковиков (`noindex`).

## Что где лежит

| Путь | Что это |
|---|---|
| `index.html` | страница |
| `static/` | собранные скрипты, стили и шрифты (Vestibul, Golos Text) |
| `assets/models/` | модель ворот: `red_gates_web.meshopt.glb` и `red_gates_web.glb` для просмотра на странице, `red_gates_tabletop.glb` (Android) и `red_gates_tabletop.usdz` (iPhone, iPad) для AR |
| `assets/video/` | исторические сцены 1704, 1742, 1748, 1753 и 1927 годов, метро; кадры начала и конца для каждой |
| `assets/video/build/` | 25 кадров сборки ворот |
| `assets/archive/`, `assets/history/`, `assets/museum/`, `assets/city/` | архивные и современные фотографии |
| `assets/asset-config.json` | пути к моделям, масштаб макета, точки на модели |
| `vendor/model-viewer/` | Google model-viewer (лицензия Apache 2.0 рядом) |
| `deploy/_headers` | заголовки на случай переноса на Netlify или Cloudflare Pages |

## AR

- **iPhone и iPad:** Quick Look открывает `red_gates_tabletop.usdz`.
- **Android:** Scene Viewer открывает `red_gates_tabletop.glb`.

Нужен HTTPS с открытым доступом к файлам. GitHub Pages отдаёт GLB и USDZ с правильными типами (`model/gltf-binary`, `model/vnd.usdz+zip`).

## Обновление

Это готовая сборка (версия 2.2). Исходники проекта лежат в архиве `krasnye-vorota-v2.2-project.zip`. После новой сборки замените содержимое этой папки папкой `dist/`, а `_headers` из неё переложите в `deploy/`. GitHub Pages обновит сайт за 1–2 минуты после коммита в `main`.
