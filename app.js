'use strict';
/* Китайгородская стена · MoscowWalks. Статический путеводитель: маршрут, карточки остановок, 3D и нативный AR.
   Никаких трекеров, форм, геолокации и доступа страницы к камере. Тексты вставляются только как текст. */
(() => {
const D=window.GUIDE_DATA,O=D.objects,bySlug=Object.fromEntries(Object.values(O).map(o=>[o.slug,o]));
const $=id=>document.getElementById(id), E=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!==undefined)e.textContent=txt;return e;};
const A=(href,txt,cls)=>{const a=E('a',cls,txt);a.href=href;return a;};
const btn=(txt,fn,cls)=>{const b=E('button',cls,txt);b.type='button';b.onclick=fn;return b;};
const ext=(url,label,cls)=>{const a=A(url,label,cls);a.target='_blank';a.rel='noopener noreferrer';return a;};
const path=(o,y)=>'#object/'+o.slug+'/'+y;
const pad=n=>String(n).padStart(2,'0');
const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const legalYears=[1629,1913], ordered=y=>D.order.filter(k=>O[k].versions[y]);
let wallFocus='', wallReset=null, year=1913, sceneView=null, sceneNumber=0, libs=null, qrLib=null, lastSection='', lastDetail='', cameFrom='route', returnTo='';

function fade(node,ms){if(node&&node.animate&&!reduced())node.animate([{opacity:.35},{opacity:1}],{duration:ms||250,easing:'ease-out'});}
function fillYears(node,y,allowed,fn){
 node.replaceChildren();
 for(const v of legalYears){
  const b=btn(''+v,()=>fn(v));b.setAttribute('aria-pressed',String(v===y));b.disabled=!allowed[v];
  if(b.disabled){b.title='Этого объекта нет в срезе '+v+' года';b.setAttribute('aria-label',v+' · нет в этом срезе');}
  node.append(b);
 }
}
function device(){
 const agent=navigator.userAgent||'', ios=/iPad|iPhone|iPod/.test(agent)||(/Mac/.test(navigator.platform||'')&&navigator.maxTouchPoints>1);
 const test=document.createElement('a');let quick=false;try{quick=test.relList.supports('ar');}catch(e){}
 return ios?(quick?'apple':'ios-files'):/Android/i.test(agent)?'android':'other';
}
// Scene Viewer: абсолютный HTTPS-адрес GLB выбранной версии и возврат на эту же карточку и год.
function intentFor(o,y){
 const file=new URL(o.versions[y].arGlb||o.versions[y].glb,document.baseURI),fallback=new URL(location.href);
 fallback.searchParams.set('ar_fallback','1');fallback.hash=path(o,y).slice(1);
 return 'intent://arvr.google.com/scene-viewer/1.0?file='+encodeURIComponent(file.href)+'&mode=ar_preferred&resizable=true&title='+encodeURIComponent(o.title+' · '+y)+'#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url='+encodeURIComponent(fallback.href)+';end;';
}
// Нативный AR: Quick Look на iPhone/iPad (единственный дочерний <img>) и Scene Viewer на Android по HTTPS.
function nativeLink(o,y,mini){
 const d=device(),v=o.versions[y];
 if(d==='apple'||(d==='android'&&location.protocol==='https:')){
  const a=E('a','ar-native ar-link');a.href=d==='apple'?v.usdz:intentFor(o,y);if(d==='apple')a.rel='ar';
  a.dataset.ar=d==='apple'?'quicklook':'sceneviewer';
  const im=E('img');im.src=mini?'ar-mini.svg':'ar-open.svg';im.alt='Поставить в AR · '+o.title+' · '+y;im.width=mini?100:180;im.height=mini?44:46;a.append(im);return a;
 }
 if(d==='ios-files')return A(v.usdz,mini?'USDZ ↓':'Открыть USDZ на iPad или iPhone','secondary');
 if(mini)return A(path(o,y)+'/3d','3D →','secondary');
 return null;
}
function note(t,c){return E('p',c||'caption',t);}
function loadScript(src,ready){
 if(ready())return Promise.resolve();
 return new Promise((ok,fail)=>{const s=document.createElement('script');s.src=src;s.onload=ok;s.onerror=()=>{s.remove();fail(new Error('Не удалось загрузить '+src));};document.head.append(s);});
}
function modelAssets(){
 if(!libs)libs=(async()=>{
  for(const [src,ready] of [['vendor/three.min.js',()=>window.THREE],['vendor/OrbitControls.js',()=>window.THREE?.OrbitControls],['vendor/GLTFLoader.js',()=>window.THREE?.GLTFLoader],['viewer.js',()=>window.TowerViewer]])await loadScript(src,ready);
 })().catch(err=>{libs=null;throw err;});
 return libs;
}
function disposeScene(){sceneNumber++;wallReset=null;if(sceneView){sceneView.close();sceneView=null;}}
function yearNumber(y){return legalYears.includes(Number(y))?Number(y):null;}
function sizeText(v){const [x,h,z]=v.sizeM.map(n=>Math.round(n*100));return {x,h,z};}

/* ---------- маршрут ---------- */
function routeMap(y){
 const NS='http://www.w3.org/2000/svg',svg=(tag,at)=>{const e=document.createElementNS(NS,tag);for(const [k,v] of Object.entries(at))e.setAttribute(k,v);return e;};
 const root=svg('svg',{viewBox:'238 35 520 570',preserveAspectRatio:'xMidYMid meet',role:'group','aria-label':'Схема остановок на листе Хотева, '+y+' год'});
 root.append(svg('image',{x:0,y:0,width:900,height:713.44,href:'media/route-plan.webp',opacity:'.7',preserveAspectRatio:'none'}));
 root.append(svg('polyline',{points:D.route.map(p=>p[1]+','+p[2]).join(' '),fill:'none',stroke:'#8b3428','stroke-opacity':'.85','stroke-width':'2.7','stroke-dasharray':'5 4'}));
 for(const [k,x,z] of D.route){
  const o=O[k];if(!o||!o.versions[y])continue;
  const a=svg('a',{href:path(o,y),'aria-label':pad(o.n)+'. '+o.title+' · '+y,'class':'map-pin','data-slug':o.slug});
  const title=svg('title',{});title.textContent=o.title;
  const t=svg('text',{x,y:z,'text-anchor':'middle',dy:'3.4'});t.textContent=o.n;
  a.append(title,svg('circle',{cx:x,cy:z,r:9.5}),t);root.append(a);
 }
 $('route-map').replaceChildren(root);
}
function home(animate){
 fillYears($('route-years'),year,{1629:true,1913:true},v=>{if(v!==year){year=v;home(true);}});
 const list=$('route-list');list.replaceChildren();const keys=ordered(year).filter(k=>k!=='wall');
 $('route-count').textContent=keys.length+' остановок в срезе '+year+' года и макет всей стены. Номера одинаковы для обоих лет.';
 const w=O.wall,wl=E('li','whole-row'),wa=A(path(w,year),'');wa.dataset.slug=w.slug;
 wa.append(E('span','num','↗'),E('span','',w.title+' · макет '+year),E('span','tail','→'));wl.append(wa);list.append(wl);
 for(const k of keys){
  const o=O[k],li=E('li'),a=A(path(o,year),'');a.dataset.slug=o.slug;
  const name=E('span','name',o.title);if(o.type==='Поздний проезд')name.append(E('small','',' · поздний проезд'));
  a.append(E('span','num',pad(o.n)),name,E('span','tail','→'));li.append(a);list.append(li);
 }
 routeMap(year);if(animate)fade($('route-body'),250);
}

/* ---------- экскурсоводу ---------- */
const DEMO=[
 {slug:'stena',y:1913,t:'Общий макет 1913 года',s:'Начните со всей ограды: поворот на Лубянке и спуск к реке.'},
 {slug:'vladimirskie',y:1913,t:'Владимирские ворота на Лубянке',s:'Дайте повернуть башню и найти боковую арку.'},
 {photo:'I03',t:'Кадр из альбома Найдёнова, 1884',s:'Та же боковая арка на архивной фотографии.'},
 {slug:'vladimirskie',y:1629,t:'Те же ворота в 1629 году',s:'Почему путь через ранние ворота поворачивал внутри башни.',ar:true},
 {slug:'tretyakovskiy',y:1913,t:'Третьяковский проезд, 1913',s:'Два разных фасада проезда Каминского.'},
 {slug:'vodyanye',y:1629,t:'Водяные ворота, 1629',s:'Опись сохранилась лучше, чем облик сооружения.'}
];
function demoPlan(){
 const box=$('demo-plan');box.replaceChildren();
 const d=E('details','demo');const s=E('summary','');s.append(E('span','aside-label','Показ за полторы минуты'),E('span','demo-hint',' · шесть шагов в своём темпе'));d.append(s);
 const ol=E('ol','demo-steps');
 for(const step of DEMO){
  const li=E('li'),body=E('div','demo-body');
  if(step.photo){const r=D.media[step.photo];const b=btn(step.t,()=>showPhoto(r),'demo-link');body.append(b);}
  else{const o=bySlug[step.slug];body.append(A(path(o,step.y)+(device()==='other'?'/3d':''),step.t,'demo-link'));}
  body.append(E('span','demo-say',step.s));li.append(body);
  const dv=device();if(step.ar&&(dv==='apple'||(dv==='android'&&location.protocol==='https:'))){li.append(nativeLink(bySlug[step.slug],step.y,true));}
  ol.append(li);
 }
 d.append(ol,note('Слова на экране — редакторский текст путеводителя. Переходы выполняет экскурсовод.','caption'));box.append(d);
}
function quickGuide(){
 fillYears($('field-years'),year,{1629:true,1913:true},v=>{if(v!==year){year=v;quickGuide();fade($('field-list'),250);}});
 const list=$('field-list'),d=device();list.replaceChildren();
 $('field-lead').textContent=(d==='apple'||(d==='android'&&location.protocol==='https:'))
  ?'Выберите остановку и коснитесь AR в её строке: модель выбранного года сразу откроется для размещения на столе.'
  :'Выберите остановку. На совместимом телефоне кнопка AR в её строке сразу ставит модель выбранного года на стол. На компьютере строка открывает карточку с вращением и ссылкой на телефон.';
 const ks=ordered(year);
 list.append(note(ks.length+' строк в срезе '+year+' года: '+(ks.length-1)+' остановок и макет всей стены.','route-count'));
 for(const k of ks){
  const o=O[k],v=o.versions[year],{h}=sizeText(v),row=E('div','field-row');row.dataset.slug=o.slug;
  const a=A(path(o,year)+(d==='other'?'/3d':''),'','field-name');
  a.append(E('span','',o.title),E('small','',(k==='wall'?'Весь маршрут на одной плоскости':o.location)+' · 1:'+v.scale+', высота '+h+' см'));
  row.append(E('span','num',k==='wall'?'↗':pad(o.n)),a,nativeLink(o,year,true));list.append(row);
 }
 demoPlan();
}

/* ---------- фото ---------- */
function showPhoto(r){
 const dialog=E('dialog','lightbox'),bar=E('div','lightbox-bar');dialog.setAttribute('aria-label',r.title);
 const close=btn('Закрыть ×',()=>dialog.close(),'secondary');bar.append(E('span','eyebrow',r.kind+' · '+r.date),close);
 const image=E('img');image.src=r.web;image.alt=r.title;
 const caption=E('div','lightbox-cap'),txt=E('div');txt.append(E('h2','',r.title),E('p','',[r.date,r.credit].filter(Boolean).join(' · ')));
 if(r.license)txt.append(E('p','license',r.license));
 caption.append(txt,ext(r.url,'Карточка источника ↗','plain-link'));
 dialog.append(bar,image,caption);document.body.append(dialog);
 if(typeof dialog.showModal!=='function'){dialog.remove();window.open(r.web,'_blank','noopener');return;}
 const opener=document.activeElement;
 dialog.addEventListener('close',()=>{dialog.remove();if(opener&&opener.focus)opener.focus({preventScroll:true});},{once:true});
 dialog.addEventListener('click',ev=>{if(ev.target===dialog){const box=dialog.getBoundingClientRect();if(ev.clientX<box.left||ev.clientX>box.right||ev.clientY<box.top||ev.clientY>box.bottom)dialog.close();}});
 dialog.showModal();close.focus();
}
function plate(r){
 const f=E('figure','photo'),a=btn('',()=>showPhoto(r),'photo-trigger');a.setAttribute('aria-label','Рассмотреть крупно · '+r.title);
 const im=E('img');im.src=r.web;im.alt=r.title;im.loading='lazy';im.decoding='async';im.width=480;im.height=320;
 const cap=E('figcaption');cap.append(E('b','',r.title),E('span','',[r.date,r.credit,r.kind].filter(Boolean).join(' · ')));a.append(im);f.append(a,cap);return f;
}
function exhibitList(photos){
 const ul=E('ul','museum');
 for(const p of photos){const li=E('li');li.append(ext(p.url,p.title),E('span','',' · '+[p.date,p.credit].filter(Boolean).join(' · ')));ul.append(li);}
 return ul;
}
function gallery(){
 const g=$('gallery');g.replaceChildren();const grid=E('div','gallery-grid');
 // Только записи с publish: true; повтор снимка Найдёнова (R03 = I03) не дублируем.
 Object.values(D.media).filter(r=>r.publish!==false&&r.id!=='R03').forEach(r=>grid.append(plate(r)));g.append(grid);
 const d=E('details','archive-index'),sum=E('summary','','Фотовыставка «История России в фотографиях» · '+D.exhibition.length+' карточек хранителей');
 d.append(sum,note('Ссылки ведут на музейные записи. Имена фотографов и даты указаны по карточкам; копии этих снимков в комплект не включены.','caption'),exhibitList(D.exhibition));g.append(d);
}
function details(label,body){const el=E('details'),summary=E('summary','',label);el.append(summary,typeof body==='string'?note(body):body);return el;}
function sources(o){
 const ul=E('ul');
 for(const id of o.refs){const r=D.sources[id];if(!r)continue;const li=E('li');li.append(ext(r.url,r.title));if(r.locator)li.append(E('small','',r.locator));ul.append(li);}
 return ul;
}
function objectUrl(o,y){const url=new URL(location.href);url.hash=path(o,y).slice(1);url.searchParams.delete('ar_fallback');return url.href;}
function shareButton(o,y){
 const b=btn('Скопировать ссылку',async()=>{const href=objectUrl(o,y);
  try{await navigator.clipboard.writeText(href);b.textContent='Ссылка скопирована';}
  catch(e){const input=E('input');input.readOnly=true;input.value=href;input.setAttribute('aria-label','Ссылка на выбранную модель');b.replaceWith(input);input.select();}},'share');
 return b;
}
// QR-код для передачи карточки на телефон. Рисуем модули как SVG-элементы, без вставки разметки строкой.
async function qrFor(href,host){
 try{if(!qrLib)qrLib=loadScript('vendor/qrcode.js',()=>window.qrcode);await qrLib;}catch(e){qrLib=null;return;}
 const q=window.qrcode(0,'M');q.addData(href);q.make();
 const n=q.getModuleCount(),m=2,NS='http://www.w3.org/2000/svg',s=document.createElementNS(NS,'svg');
 s.setAttribute('viewBox','0 0 '+(n+m*2)+' '+(n+m*2));s.setAttribute('role','img');s.setAttribute('aria-label','QR-код ссылки на эту остановку');s.setAttribute('shape-rendering','crispEdges');
 const bg=document.createElementNS(NS,'rect');bg.setAttribute('width',n+m*2);bg.setAttribute('height',n+m*2);bg.setAttribute('fill','#fff');s.append(bg);
 let d='';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))d+='M'+(c+m)+' '+(r+m)+'h1v1h-1z';
 const p=document.createElementNS(NS,'path');p.setAttribute('d',d);p.setAttribute('fill','#282722');s.append(p);host.replaceChildren(s);
}
function arBlock(o,y){
 const v=o.versions[y],area=E('div','ar-area'),line=E('div','ar-line'),main=nativeLink(o,y,false),d=device();
 if(main){line.append(main);area.classList.add('has-native');area.append(line);}
 const tip=d==='apple'?'Найдите ровную поверхность и коснитесь места для макета. Масштаб можно менять жестом.'
  :d==='android'?(location.protocol==='https:'?'Нужна поддержка AR на телефоне. Масштаб можно менять жестом, модель можно вращать и в браузере.':'Чтобы поставить модель с Android, откройте опубликованную HTTPS-страницу. Здесь доступно вращение в 3D.')
  :d==='ios-files'?'Откройте сохранённую модель в «Файлах». В режиме AR выберите ровную поверхность.'
  :'Чтобы поставить макет на стол, откройте эту остановку на телефоне с AR. На компьютере модель вращается в браузере.';
 area.append(note(tip,'ar-note'));
 if(d==='other'){
  const hand=E('div','handoff'),code=E('div','qr'),txt=E('div','handoff-text'),href=objectUrl(o,y);
  const local=/^(localhost|127\.|\[::1\])/.test(location.hostname)||location.protocol==='file:';
  txt.append(E('span','aside-label','На телефон'),note(local?'После размещения на HTTPS код откроет эту остановку на телефоне. Сейчас страница открыта локально.':'Наведите камеру телефона на код: откроется эта остановка и год, оттуда — AR.','caption'));
  hand.append(code,txt);area.append(hand);if(location.protocol!=='file:')qrFor(href,code);
 }
 const links=E('div','sub-actions');links.append(shareButton(o,y));
 for(const kind of ['usdz','glb']){
  const f=kind==='glb'?(v.arGlb||v.glb):v.usdz,a=A(f,kind.toUpperCase()+' ↓');a.download=f.split('/').pop();a.type=kind==='glb'?'model/gltf-binary':'model/vnd.usdz+zip';
  a.setAttribute('aria-label','Скачать '+kind.toUpperCase()+' · '+o.title+' · '+y);links.append(a);
 }
 area.append(links);return area;
}
// Пометка у самой модели: степень уверенности и особенности версии.
function modelNote(o,y){
 const k=o.id;
 if(k==='water')return {t:'Опись 1629 года подтверждает ворота; верх, два проёма и точная привязка спорны.',hyp:true};
 if(k==='vos')return y===1629?{t:'Ранний объём: проезды по археологическим промерам, верх ворот условен.'}:{t:'Поздняя композиция: два шатра и часовня по фотографиям.'};
 if(k==='vlad'&&y===1629)return {t:'Ранний корпус с коленчатым проездом. Верх упрощён.'};
 if(k==='tret')return {t:'Ансамбль А. С. Каминского, 1871. Оба портала, масштаб 1:150.'};
 if(k==='pskov')return {t:'Открытая арка между короткими остатками прясел — часть позднего проезда.'};
 if(k==='wall')return {t:'Макет ограды, масштаб 1:1000. Перепады высоты относительные.'};
 return null;
}

/* ---------- карточка остановки ---------- */
/* Макет всей стены: подложка-план и переходы между башнями (номера на макете, список, ‹ ›). */
async function wallNav(view,y,ui){
 const {stage,visual,modelbar,status,badge,keys,stamp}=ui;
 status.textContent='Модель открыта. Подкладываем план Хотева…';
 let map;
 try{await loadScript('wallmap.js',()=>window.WallMap);if(stamp!==sceneNumber)return;map=await window.WallMap(view,{route:D.route,image:'media/wall-map.webp',rect:[210,23,603]});}
 catch(e){if(stamp===sceneNumber)status.textContent='Модель открыта. План-подложка не загрузился, но макет можно вращать.';return;}
 if(stamp!==sceneNumber)return;
 const T=window.THREE,ids=ordered(y).filter(k=>k!=='wall'&&map.anchors[k]),list=['',...ids];
 const layer=E('div','wall-pins'),pins={};layer.setAttribute('aria-hidden','true');
 for(const k of ids){const b=btn(String(O[k].n),()=>go(k),'pin');b.tabIndex=-1;b.title=O[k].n+' · '+O[k].title;pins[k]=b;layer.append(b);}
 stage.append(layer);stage.classList.add('has-map');
 const bar=E('div','wall-nav'),sel=E('select');sel.setAttribute('aria-label','Башня на макете');
 sel.append(new Option('Вся стена · обзор',''));for(const k of ids)sel.append(new Option(O[k].n+' · '+O[k].title,k));
 const step=d=>{const i=list.indexOf(wallFocus);go(list[(i+d+list.length)%list.length]);};
 const prev=btn('‹',()=>step(-1)),next=btn('›',()=>step(1));prev.setAttribute('aria-label','Предыдущая башня');next.setAttribute('aria-label','Следующая башня');
 const open=A('#','','secondary wall-open');open.hidden=true;
 sel.onchange=()=>go(sel.value);bar.append(prev,sel,next,open);
 const credit=note('Подложка — лист плана А. Хотева, 1852–1853 (общественное достояние)'+(y===1629?'; застройка на нём — середины XIX века, стена — в облике 1629 года':'')+'. '+(badge?badge.textContent+' ':'')+'В AR макет стоит на этом же листе, на подставке.','caption map-credit');
 visual.insertBefore(bar,modelbar);visual.insertBefore(credit,modelbar);
 keys.textContent='Клавиши в окне модели: ← → поворот, + − масштаб, 0 вся стена, PageUp / PageDown — соседняя башня.';
 view.renderer.domElement.addEventListener('keydown',ev=>{const d={PageDown:1,']':1,PageUp:-1,'[':-1}[ev.key];if(d){ev.preventDefault();step(d);}});
 const v=new T.Vector3();
 function place(){
  const w=stage.clientWidth,h=stage.clientHeight,taken=[];
  for(const k of ids.includes(wallFocus)?[wallFocus,...ids.filter(i=>i!==wallFocus)]:ids){
   const a=map.anchors[k],p=pins[k];v.set(a.x,a.top,a.z).project(view.camera);
   const x=(v.x+1)/2*w,yy=(1-v.y)/2*h-3,show=v.z<1&&x>8&&x<w-8&&yy>30&&yy<h+4&&!taken.some(q=>Math.abs(q[0]-x)<25&&Math.abs(q[1]-yy)<25);
   p.style.visibility=show?'':'hidden';if(show){taken.push([x,yy]);p.style.transform='translate('+x.toFixed(1)+'px,'+yy.toFixed(1)+'px)';}
  }
 }
 function mark(k){
  wallFocus=k;sel.value=k;for(const i of ids)pins[i].classList.toggle('on',i===k);
  if(k){const o=O[k];open.href=path(o,y)+(device()==='other'?'/3d':'');open.textContent='Открыть: '+o.title+' →';open.hidden=false;status.textContent=o.n+' · '+o.title+' · '+y+'. Вращайте вокруг башни или переходите к соседней.';}
  else{open.hidden=true;status.textContent='Вся стена на плане Хотева. Коснитесь номера на макете или выберите башню в списке.';}
  place();
 }
 function go(k,instant){
  if(!k){const h=view.home();if(h)view.flyTo(h.t,h.p,instant?0:850);mark('');return;}
  // смотрим с той же стороны, что и обзор: север вверху, надписи плана читаются, соседние башни — простым сдвигом
  const a=map.anchors[k],target=new T.Vector3(a.x,(a.base+a.top)/2,a.z),h=view.home(),out=h?h.p.clone().sub(h.t).setY(0):new T.Vector3(0,0,1);
  if(out.lengthSq()<1e-9)out.set(0,0,1);out.normalize();
  const dist=Math.min(.34,Math.max(.14,a.size*5.2)),tilt=.98,pos=target.clone().addScaledVector(out,Math.sin(tilt)*dist);pos.y+=Math.cos(tilt)*dist;
  view.flyTo(target,pos,instant?0:900);mark(k);
 }
 wallReset=()=>mark('');
 if(!ids.includes(wallFocus))wallFocus='';
 view.onRender(place);
 go(wallFocus,true);
}
function detail(o,y,missing,auto3d){
 disposeScene();year=y;const section=$('detail');section.replaceChildren();const stamp=sceneNumber;
 section.append(cameFrom==='guide'?A('#guide','← К списку экскурсовода','back'):A('#route','← К маршруту','back'));
 const head=E('div','detail-head'),left=E('div');
 left.append(E('p','eyebrow',o.id==='wall'?'Макет всего маршрута · '+y:'Остановка '+pad(o.n)+' · '+y+' · '+o.type),E('h1','',o.title),E('p','location',o.location));
 const ys=E('div','years');ys.setAttribute('role','group');ys.setAttribute('aria-label','Год реконструкции');
 fillYears(ys,y,o.versions,v=>{if(v!==y)location.hash=path(o,v)+(sceneView?'/3d':'');});head.append(left,ys);section.append(head);
 if(o.absence)section.append(note((missing?'Показан ближайший доступный срез. ':'')+o.absence,'availability unavailable'));
 const v=o.versions[y],cols=E('div','detail-columns'),visual=E('div','visual'),stage=E('div','stage'),poster=E('img');
 poster.src=v.poster;poster.alt='Реконструкция · '+o.title+' · '+y+'. Снимок модели';poster.width=1200;poster.height=790;poster.decoding='async';
 const web=E('div','webgl'),status=E('p','status');status.setAttribute('role','status');const modelbar=E('div','modelbar');modelbar.hidden=true;
 const go=btn('Вращать в 3D',openScene,'secondary load');go.append(E('span','arr',' ↻'));
 const mn=modelNote(o,y);const badge=mn?E('p','model-note'+(mn.hyp?' hyp':''),mn.t):null;
 stage.append(poster,web,go);if(badge)stage.append(badge);visual.append(stage,modelbar,status);
 const {x,h,z}=sizeText(v);visual.append(note('Масштаб 1:'+v.scale+' · '+x+' × '+z+' см в плане · высота '+h+' см при открытии в AR. Масштаб можно изменить.','dims'));
 for(const [op,label,alt] of [['left','↶','Повернуть влево'],['right','↷','Повернуть вправо'],['in','+','Приблизить'],['out','−','Отдалить'],['home','Исходный вид','Вернуть исходный вид']]){
  const b=btn(label,()=>{sceneView?.step(op);if(op==='home'&&wallReset)wallReset();});b.setAttribute('aria-label',alt);modelbar.append(b);
 }
 const keys=E('p','caption keys','Клавиши в окне модели: ← → поворот, + − масштаб, 0 исходный вид.');keys.hidden=true;visual.append(keys);
 async function openScene(){
  go.disabled=true;go.textContent='Открываем модель…';status.textContent='';
  try{
   await modelAssets();if(stamp!==sceneNumber)return;
   sceneView=window.TowerViewer(web,{whole:o.id==='wall'});const mine=sceneView;
   if(!await mine.load(v.glb)||stamp!==sceneNumber)return;
   poster.hidden=true;go.hidden=true;modelbar.hidden=false;keys.hidden=false;
   status.textContent='Модель открыта. Поверните её пальцем, мышью или кнопками.';
   mine.renderer.domElement.tabIndex=0;
   mine.renderer.domElement.addEventListener('keydown',ev=>{const m={ArrowLeft:'left',ArrowRight:'right','+':'in','=':'in','-':'out','0':'home'}[ev.key];if(m){ev.preventDefault();mine.step(m);if(m==='home'&&wallReset)wallReset();}});
   if(o.id==='wall')wallNav(mine,y,{stage,visual,modelbar,status,badge,keys,stamp});
  }catch(e){
   if(stamp===sceneNumber){
    if(sceneView){sceneView.close();sceneView=null;}
    poster.hidden=false;go.disabled=false;go.textContent='Повторить загрузку';
    status.textContent=navigator.onLine===false?'Нет сети. Снимок модели остаётся на экране; подключитесь и повторите загрузку.':'Модель не загрузилась. Снимок остаётся на экране; повторите загрузку или скачайте файл ниже.';
   }
  }
 }
 const copy=E('aside');copy.append(E('p','aside-label','Что рассмотреть · '+y),note(o.eraText[y],'detail-note'));
 copy.append(arBlock(o,y));
 const talk=E('div','tour-say');talk.append(E('span','aside-label','Вопрос группе'),E('p','',o.guide));copy.append(talk);
 cols.append(visual,copy);section.append(cols);
 const foot=E('div','detail-foot'),leftFoot=E('div'),right=E('div','evidence'),strip=E('div','filmstrip');
 leftFoot.append(E('h2','','Из архива'));for(const id of o.photos.slice(0,4))strip.append(plate(D.media[id]));leftFoot.append(strip);
 if(o.photos.every(n=>['план','живопись','чертёж'].includes(D.media[n].kind)))leftFoot.append(note('Для этого места есть только планы или изобразительные источники; так они и подписаны.','caption'));
 if(o.archiveIds.length)leftFoot.append(details('Ещё в музейных собраниях',exhibitList(o.archiveIds.map(n=>D.exhibition.find(p=>p.id===n)).filter(Boolean))));
 right.append(E('h2','','Как мы это знаем'),details('Что подтверждено',o.known),details('Что восстановлено приблизительно',o.inferred),details('Хронология',o.chron),details('Источники и листы',sources(o)));
 foot.append(leftFoot,right);section.append(foot);
 const ids=ordered(y),idx=ids.indexOf(o.id),nav=E('nav','adjacent');nav.setAttribute('aria-label','Соседние остановки маршрута');
 if(idx>0){const prev=O[ids[idx-1]],a=A(path(prev,y),'');a.append(E('small','','← Ранее на маршруте'),E('span','',prev.title));nav.append(a);}
 if(idx<ids.length-1){const next=O[ids[idx+1]],a=A(path(next,y),'');a.append(E('small','','Дальше по маршруту →'),E('span','',next.title));nav.append(a);}
 section.append(nav);fade(stage,250);
 const fromAR=new URLSearchParams(location.search).get('ar_fallback')==='1';
 if(fromAR){const clean=new URL(location.href);clean.searchParams.delete('ar_fallback');history.replaceState(null,'',clean.pathname+clean.search+clean.hash);status.textContent='Открываем эту модель в браузере.';}
 if(fromAR||auto3d)openScene();
}

/* ---------- маршрутизация по #hash ---------- */
function route(){
 if(location.hash==='#main'){$('main').focus();return;}
 let [section,slug,y,mode]=location.hash.slice(1).split('/');section=section||'start';
 if(!['start','route','guide','archive','object'].includes(section))section='start';
 if(section==='object'&&!bySlug[slug])section='route';
 if(section==='object'&&lastSection&&lastSection!=='object')cameFrom=lastSection==='guide'?'guide':'route';
 if(section!=='object')disposeScene();
 for(const [id,show] of [['home',section==='start'||section==='route'],['field',section==='guide'],['photo-room',section==='archive'],['detail',section==='object']])$(id).hidden=!show;
 if(section==='object'){
  const o=bySlug[slug],requested=yearNumber(y),v=o.versions[requested]?requested:o.versions[year]?year:+Object.keys(o.versions)[0];
  if(!requested||requested!==v)history.replaceState(null,'',location.pathname+location.search+path(o,v)+(mode==='3d'?'/3d':''));
  detail(o,v,!!requested&&requested!==v,mode==='3d');document.title=o.title+' · '+v+' · MoscowWalks';
  returnTo=o.slug;
 }else{
  if(section==='guide')quickGuide();else if(section==='archive')gallery();else home();
  document.title=section==='guide'?'Экскурсоводу · Китайгородская стена':section==='archive'?'Фототека · Китайгородская стена':'Китайгородская стена · Москва сквозь время';
 }
 const sameObject=section==='object'&&lastSection==='object'&&slug===lastDetail;
 // Возврат из карточки: та же строка списка остаётся перед глазами.
 const back=lastSection==='object'&&(section==='route'||section==='guide')&&returnTo;
 if(back){
  const sel=section==='guide'?'#field-list [data-slug="'+returnTo+'"]':'#route-list [data-slug="'+returnTo+'"]';
  requestAnimationFrame(()=>{const row=document.querySelector(sel);if(row){row.scrollIntoView({block:'center'});const f=row.matches('a')?row:row.querySelector('a');if(f)f.focus({preventScroll:true});row.classList.add('was-here');}else window.scrollTo(0,0);});
 }else if(!sameObject){if(section==='route')requestAnimationFrame(()=>$('route').scrollIntoView());else window.scrollTo(0,0);}
 if(lastSection&&!sameObject&&!back){const hdr=(section==='object'?$('detail'):section==='route'?$('route'):section==='guide'?$('field'):section==='archive'?$('photo-room'):$('home')).querySelector('h1,h2');if(hdr){hdr.tabIndex=-1;hdr.focus({preventScroll:true});}}
 lastSection=section;lastDetail=slug;
}
$('hero-photo').addEventListener('click',()=>showPhoto(D.media.I07));
window.addEventListener('hashchange',route);route();
})();
