/* Подложка для макета всей стены: лист плана А. Хотева (1852–1853) под моделью
   и опорные точки башен для навигации. Загружается только на карточке «Вся стена».

   План совмещается с моделью по точкам маршрута из catalog.js (координаты листа)
   и центрам башен в самой модели, поэтому подходит к обеим версиям: 1629 и 1913.
   Модель стоит на рельефе (север выше реки примерно на 23 м), поэтому план
   кладётся не плоскостью, а мягким рельефом по основаниям стены. */
window.WallMap = async function (viewer, opts) {
  const T = window.THREE, model = viewer.model;
  const route = opts.route, [rx, rz, side] = opts.rect;

  // 1. Башни в модели: центр корпуса, низ, верх и размер.
  model.updateMatrixWorld(true);
  const anchors = {};
  for (const [k] of route) {
    const group = model.getObjectByName(k);
    if (!group) continue;
    const hull = model.getObjectByName(k + '-hull') || group;
    const all = new T.Box3().setFromObject(group), body = new T.Box3().setFromObject(hull);
    if (all.isEmpty()) continue;
    const c = body.getCenter(new T.Vector3()), size = all.getSize(new T.Vector3());
    anchors[k] = { x: c.x, z: c.z, base: all.min.y, top: all.max.y, size: Math.max(size.x, size.y, size.z) };
  }

  // 2. Перевод координат листа в координаты модели: масштаб и сдвиг по МНК,
  //    затем повтор без выбросов (крупные ансамбли смещают центр).
  const pairs = route.filter(([k]) => anchors[k]).map(([k, x, z]) => ({ p: [x, z], m: [anchors[k].x, anchors[k].z] }));
  if (pairs.length < 4) throw Error('Мало опорных точек для плана.');
  const solve = list => {
    const n = list.length, pm = [0, 0], mm = [0, 0];
    for (const r of list) { pm[0] += r.p[0] / n; pm[1] += r.p[1] / n; mm[0] += r.m[0] / n; mm[1] += r.m[1] / n; }
    let num = 0, den = 0;
    for (const r of list) { const dx = r.p[0] - pm[0], dz = r.p[1] - pm[1]; num += dx * (r.m[0] - mm[0]) + dz * (r.m[1] - mm[1]); den += dx * dx + dz * dz; }
    const s = num / den;
    return { s, tx: mm[0] - s * pm[0], tz: mm[1] - s * pm[1] };
  };
  let fit = solve(pairs);
  const miss = r => Math.hypot(fit.s * r.p[0] + fit.tx - r.m[0], fit.s * r.p[1] + fit.tz - r.m[1]);
  const sorted = pairs.map(miss).sort((a, b) => a - b), median = sorted[sorted.length >> 1];
  const kept = pairs.filter(r => miss(r) <= Math.max(median * 3, fit.s * 2));
  if (kept.length >= 4) fit = solve(kept);
  const toWorld = (x, z) => [fit.s * x + fit.tx, fit.s * z + fit.tz];

  // 3. Высоты земли: нижние отметки тел стены и башен, по одной (самой низкой) на ячейку.
  const cell = 0.008, lows = new Map(), box = new T.Box3();
  const isBody = o => { for (let p = o; p && p !== model; p = p.parent) if (/(_fabric|-hull)$/.test(p.name || '')) return true; return false; };
  model.traverse(o => {
    if (!o.isMesh || !isBody(o)) return;
    box.setFromObject(o);
    const cx = (box.min.x + box.max.x) / 2, cz = (box.min.z + box.max.z) / 2, key = Math.floor(cx / cell) + ':' + Math.floor(cz / cell);
    const cur = lows.get(key);
    if (!cur || box.min.y < cur[2]) lows.set(key, [cx, cz, box.min.y]);
  });
  for (const [, x, z, elev] of route) {               // точки маршрута — там, где нет стены (ров, берег)
    const [wx, wz] = toWorld(x, z), key = Math.floor(wx / cell) + ':' + Math.floor(wz / cell);
    if (!lows.has(key)) lows.set(key, [wx, wz, elev / 1000]);
  }
  const samples = [...lows.values()];

  // 4. Рельеф: сетка 128 × 128, обратные расстояния в кубе, чуть ниже оснований.
  const seg = opts.segments || 128, size = side * fit.s, sink = opts.sink ?? 0.0006;
  const [cx, cz] = toWorld(rx + side / 2, rz + side / 2);
  const geo = new T.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2); geo.translate(cx, 0, cz);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    let w = 0, v = 0, exact = null;
    for (const s of samples) {
      const dx = x - s[0], dz = z - s[1], d2 = dx * dx + dz * dz;
      if (d2 < 1e-12) { exact = s[2]; break; }
      const k = 1 / (d2 * Math.sqrt(d2));
      w += k; v += k * s[2];
    }
    pos.setY(i, (exact ?? v / w) - sink);
  }
  geo.computeVertexNormals();

  // 5. Лист плана без освещения (цвет точно как в файле) и отдельный слой теней.
  const tex = await new T.TextureLoader().loadAsync(opts.image);
  tex.encoding = T.sRGBEncoding;
  tex.anisotropy = Math.min(8, viewer.renderer.capabilities.getMaxAnisotropy());
  const sheet = new T.Mesh(geo, new T.MeshBasicMaterial({ map: tex }));
  const shade = new T.Mesh(geo, new T.ShadowMaterial({ opacity: .2, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  sheet.name = 'wall-map'; shade.name = 'wall-map-shadow'; shade.receiveShadow = true;
  viewer.scene.add(sheet, shade);
  viewer.draw();
  return { anchors, fit };
};
