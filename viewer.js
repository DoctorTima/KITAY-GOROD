/* One local WebGL scene at a time. No CDN, telemetry or camera permission. */
window.TowerViewer = function (container, options = {}) {
  const T = window.THREE;
  const renderer = new T.WebGLRenderer({ antialias:true, alpha:false, preserveDrawingBuffer:!!options.poster, powerPreference:'low-power' });
  renderer.outputEncoding = T.sRGBEncoding;
  renderer.setClearColor(0xeae5db);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, options.poster ? 1 : 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-label','Трёхмерная реконструкция. Вращение перетаскиванием или кнопками под моделью.');
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(34, 1, .001, 15);
  const controls = new T.OrbitControls(camera, renderer.domElement);
  controls.enableDamping=false; controls.enablePan=false; controls.maxPolarAngle=Math.PI*.487;
  scene.add(new T.HemisphereLight(0xfffcf1,0xcac2b6,1.12));
  const key = new T.DirectionalLight(0xffefd5,1.37);
  key.position.set(-2.3,3.8,-2.7);key.castShadow=true;key.shadow.mapSize.set(1536,1536);key.shadow.bias=-.00015;
  scene.add(key,key.target);
  const fill=new T.DirectionalLight(0xdde8f2,.36);fill.position.set(2,1,1);scene.add(fill);
  const floor=new T.Mesh(new T.PlaneGeometry(80,80),new T.ShadowMaterial({opacity:.19}));
  floor.rotation.x=-Math.PI/2; floor.receiveShadow=true;scene.add(floor);
  let model=null, extent=null, disposed=false, started=false, observer=null, initial=null, anim=0;
  const hooks=[];
  function draw(){if(disposed)return;renderer.render(scene,camera);for(const f of hooks)f();}
  function resize(){
    const w=Math.max(container.clientWidth,20),h=Math.max(container.clientHeight,20);
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();if(extent) fit();else draw();
  }
  function fit(){
    if(!extent)return;
    const sz=extent.getSize(new T.Vector3()), center=extent.getCenter(new T.Vector3());
    const span=Math.max(sz.x,sz.y,sz.z);
    const whole=options.whole;
    const dir=whole?new T.Vector3(.25,1.5,.98):new T.Vector3(.62,.38,-1);
    const dest=center.clone();dest.y-=sz.y*(whole?0:.045);
    const look=new T.PerspectiveCamera(camera.fov,camera.aspect,.001,20);
    look.position.copy(dest).add(dir.clone().normalize().multiplyScalar(3));look.lookAt(dest);look.updateMatrixWorld();
    const basisRight=new T.Vector3().setFromMatrixColumn(look.matrixWorld,0);
    const basisUp=new T.Vector3().setFromMatrixColumn(look.matrixWorld,1);
    const front=new T.Vector3().setFromMatrixColumn(look.matrixWorld,2);
    const ty=Math.tan(camera.fov*Math.PI/360),tx=ty*camera.aspect;
    let distance=0;
    for(const x of [extent.min.x,extent.max.x]) for(const y of [extent.min.y,extent.max.y]) for(const z of [extent.min.z,extent.max.z]){
      const c=new T.Vector3(x,y,z).sub(dest);
      distance=Math.max(distance,c.dot(front)+Math.max(Math.abs(c.dot(basisRight))/tx,Math.abs(c.dot(basisUp))/ty)*1.10);
    }
    controls.target.copy(dest);camera.position.copy(dest).addScaledVector(dir.normalize(),distance);
    camera.near=Math.max(.00035,span*.002);camera.far=span*24+3;camera.updateProjectionMatrix();
    controls.minDistance=span*(whole?.05:.3);controls.maxDistance=span*8;
    key.position.copy(center).add(new T.Vector3(-1.2,2.1,-1.4).multiplyScalar(span));
    key.target.position.copy(center);const sc=key.shadow.camera;
    sc.left=sc.bottom=-span;sc.right=sc.top=span;sc.near=span*.03;sc.far=span*6;sc.updateProjectionMatrix();key.shadow.normalBias=span*.001;
    floor.position.y=extent.min.y-span*.002;
    controls.update();initial={p:camera.position.clone(),t:controls.target.clone()};draw();
  }
  function release(root){
    const geo=new Set(),mats=new Set(),maps=new Set();
    root.traverse(o=>{if(o.geometry)geo.add(o.geometry);const m=o.material;(m?(Array.isArray(m)?m:[m]):[]).forEach(v=>{mats.add(v);Object.values(v).forEach(t=>{if(t&&t.isTexture)maps.add(t);});});});
    maps.forEach(t=>{if(t.image&&typeof t.image.close==='function')t.image.close();t.dispose();});mats.forEach(m=>m.dispose());geo.forEach(g=>g.dispose());
  }
  controls.addEventListener('change',draw);
  controls.addEventListener('start',()=>cancelAnimationFrame(anim));
  resize();if(window.ResizeObserver){ observer=new ResizeObserver(resize);observer.observe(container);}
  async function load(url){
    if(started)throw Error('Выберите новую сцену.');started=true;
    const g=await new T.GLTFLoader().loadAsync(url);
    if(disposed){release(g.scene);return false;}
    model=g.scene;scene.add(model);
    model.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;}});
    model.updateMatrixWorld(true);extent=new T.Box3().setFromObject(model);
    fit();draw();return true;
  }
  function step(op){
    if(!extent)return;cancelAnimationFrame(anim);
    if(op==='home'){camera.position.copy(initial.p);controls.target.copy(initial.t);}
    else {
      const v=camera.position.clone().sub(controls.target);
      if(op==='left'||op==='right')v.applyAxisAngle(new T.Vector3(0,1,0),op==='left'?-.33:.33);
      else v.setLength(T.MathUtils.clamp(v.length()*(op==='in'?.81:1.23),controls.minDistance,controls.maxDistance));
      camera.position.copy(controls.target).add(v);
    }
    controls.update();draw();
  }
  /* Плавный перелёт камеры: цель и точка обзора; при prefers-reduced-motion — сразу. */
  function flyTo(target,position,ms=800){
    cancelAnimationFrame(anim);
    const still=!ms||window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(still){controls.target.copy(target);camera.position.copy(position);controls.update();draw();return;}
    const t0=controls.target.clone(),s0=new T.Spherical().setFromVector3(camera.position.clone().sub(t0)),s1=new T.Spherical().setFromVector3(position.clone().sub(target));
    let dth=s1.theta-s0.theta;dth=Math.atan2(Math.sin(dth),Math.cos(dth));
    const r0=Math.log(Math.max(s0.radius,1e-6)),r1=Math.log(Math.max(s1.radius,1e-6)),start=performance.now();
    const tick=now=>{
      const k=Math.min(1,(now-start)/ms),e=k<.5?4*k*k*k:1-Math.pow(-2*k+2,3)/2;
      const t=t0.clone().lerp(target,e),sp=new T.Spherical(Math.exp(r0+(r1-r0)*e),s0.phi+(s1.phi-s0.phi)*e,s0.theta+dth*e);
      controls.target.copy(t);camera.position.copy(t).add(new T.Vector3().setFromSpherical(sp));controls.update();draw();
      if(k<1&&!disposed)anim=requestAnimationFrame(tick);
    };
    anim=requestAnimationFrame(tick);
  }
  return { load, step, draw, flyTo, renderer, scene, camera, controls,
    get model(){return model;}, home(){return initial?{t:initial.t.clone(),p:initial.p.clone()}:null;},
    onRender(f){hooks.push(f);},
    close(){disposed=true;cancelAnimationFrame(anim);hooks.length=0;if(observer)observer.disconnect();controls.dispose();release(scene);renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();} };
};
