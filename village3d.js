import("https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js").then((THREE) => {
  const frame=document.querySelector(".village-frame");
  const canvas=document.getElementById("village3d");
  const grid=document.getElementById("villageGrid");
  if(!frame||!canvas||!grid)return;
  let renderer,scene,camera,world,raf=0,resizeObserver;
  let view={x:0,z:0,zoom:.94};
  const smoothPan={x:0,z:0};
  let smoothZoom=.94;
  const pointers=new Map();
  let panStart=null,lastTap=0,lastTapX=0,lastTapY=0,pinchStart=null,suppressNextClick=false;
  const objects=new Map();
  const clock=new THREE.Clock();
  const palette={
    grass:0x79a94b,grass2:0x65943e,stone:0xc9b88c,wood:0x80502e,
    roof:0xb94a35,gold:0xe9bd4c,elixir:0x9d58c9,metal:0x65777b
  };
  const mat=(color,roughness=.86,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const materials={
    grass:mat(palette.grass),grass2:mat(palette.grass2),soil:mat(0x5b7540),
    stone:mat(palette.stone),stoneDark:mat(0x81785f),wood:mat(palette.wood),
    plaster:mat(0xe4c58c),redRoof:mat(0xa94132),goldRoof:mat(0xb78a3f),
    purple:mat(0x9856bd),purpleLight:mat(0xd49bed),metal:mat(palette.metal,.45,.28),
    dark:mat(0x343b39),glass:mat(0x9bd9df,.25),leaf:mat(0x3e793a),leaf2:mat(0x629744),
    white:mat(0xf1e4bb),gold:mat(0xf0c34f),water:mat(0x63c6d1,.25)
  };
  const box=(w,h,d,m,x=0,y=h/2,z=0)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;return o;};
  function roof(group,w,d,h,m,y){
    const g=new THREE.ConeGeometry(1, h, 4);g.rotateY(Math.PI/4);
    const o=new THREE.Mesh(g,m);o.scale.set(w*.78,1,d*.78);o.position.y=y+h/2;o.castShadow=true;group.add(o);
  }
  function tree(x,z,scale=1){
    const g=new THREE.Group();g.position.set(x,0,z);g.scale.setScalar(scale);
    g.add(box(.22,.85,.22,materials.wood,0,.42,0));
    const a=new THREE.Mesh(new THREE.IcosahedronGeometry(.63,1),materials.leaf);a.position.y=1.15;a.scale.set(1,1.1,1);a.castShadow=true;g.add(a);
    const b=new THREE.Mesh(new THREE.IcosahedronGeometry(.43,1),materials.leaf2);b.position.set(.28,1.48,.04);b.castShadow=true;g.add(b);
    world.add(g);return g;
  }
  function makeBuilding(type,w,h){
    const g=new THREE.Group(),W=Math.max(1,w)*1.04,D=Math.max(1,h)*1.04;
    g.add(box(W,.2,D,materials.stone,0,.1,0));
    g.add(box(W*.9,.2,D*.9,materials.stoneDark,0,.28,0));
    const bodyH=type==="wall"?.8:type==="cannon"?.55:1.15;
    if(type==="wall"){
      g.add(box(W*.92,.8,D*.92,materials.stone,0,.78,0));
      for(let x=-W*.36;x<=W*.36;x+=W*.24)g.add(box(.19,.28,D*.98,materials.white,x,1.22,0));
    }else if(type==="cannon"){
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(.56,.68,.5,10),materials.metal)).position.y=.65;
      const barrel=new THREE.Mesh(new THREE.CylinderGeometry(.19,.25,1.15,10),materials.dark);
      barrel.rotation.x=Math.PI/2.8;barrel.position.set(0,1.02,-.35);barrel.castShadow=true;g.add(barrel);
      const rim=new THREE.Mesh(new THREE.TorusGeometry(.2,.055,8,12),materials.metal);rim.position.set(0,1.28,-.85);rim.rotation.x=Math.PI/2.8;g.add(rim);
    }else if(type==="archertower"){
      g.add(box(W*.72,.45,D*.72,materials.wood,0,.42,0));
      g.add(box(W*.48,2.1,D*.48,materials.plaster,0,1.55,0));
      g.add(box(W*.95,.18,D*.95,materials.wood,0,2.7,0));
      roof(g,W*.82,D*.82,.72,materials.redRoof,2.82);
      g.add(box(.12,.85,.12,materials.dark,0,3.55,0));
      g.add(box(.85,.12,.08,materials.gold,.35,3.75,0));
    }else if(type==="mortar"){
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(.82,.92,.55,12),materials.metal)).position.y=.48;
      const tube=new THREE.Mesh(new THREE.CylinderGeometry(.24,.34,1.25,12),materials.dark);
      tube.position.set(0,1.2,-.12);tube.rotation.x=-.48;g.add(tube);
      const rim=new THREE.Mesh(new THREE.TorusGeometry(.26,.06,8,14),materials.metal);rim.position.set(0,1.68,-.35);g.add(rim);
    }else if(type==="armycamp"){
      const tent=new THREE.Mesh(new THREE.ConeGeometry(Math.min(W,D)*.58,2.15,4),materials.redRoof);
      tent.position.y=1.15;tent.rotation.y=Math.PI/4;tent.castShadow=true;g.add(tent);
      g.add(box(.12,1.05,.12,materials.wood,0,1.15,D*.35));
      g.add(box(.72,.12,.05,materials.gold,.32,1.48,D*.35));
      for(const sx of [-.38,.38])g.add(box(.14,.55,.14,materials.wood,sx,.45,.2));
    }else if(type==="goldstorage"||type==="elixirstorage"){
      const liquid=type==="elixirstorage";
      const m=liquid?materials.purple:materials.gold;
      const drum=new THREE.Mesh(new THREE.CylinderGeometry(.55,.65,1.3,12),m);drum.position.y=.95;drum.castShadow=true;g.add(drum);
      for(const y of [.48,.95,1.42]){const band=new THREE.Mesh(new THREE.TorusGeometry(.59,.055,7,16),materials.wood);band.position.y=y;g.add(band);}
      const cap=new THREE.Mesh(new THREE.CylinderGeometry(.57,.57,.13,12),liquid?materials.purpleLight:materials.goldRoof);cap.position.y=1.67;g.add(cap);
    }else{
      const body=new THREE.Mesh(new THREE.BoxGeometry(W*.78,bodyH,D*.78),type==="townhall"?materials.plaster:materials.wood);
      body.position.y=.35+bodyH/2;body.castShadow=true;body.receiveShadow=true;g.add(body);
      if(type==="townhall"){
        g.add(box(.34,.95,.18,materials.dark,0,.85,D*.4));
        for(const sx of [-.38,.38]){g.add(box(.38,1.25,.42,materials.plaster,sx,.95,-D*.12));roof(g,.6,.62,.65,materials.redRoof,.95);}
        roof(g,W*.95,D*.95,.95,materials.redRoof,1.35);
        const flag=new THREE.Group();flag.position.set(0,2.4,0);flag.add(box(.045,.8,.045,materials.gold,0,.4,0));const cloth=box(.48,.27,.035,materials.redRoof,.22,.64,0);flag.add(cloth);g.add(flag);g.userData.flag=flag;
      }else{
        roof(g,W*.98,D*.98,.82,type==="elixir"?materials.purple:type==="goldmine"?materials.goldRoof:materials.redRoof,1.05);
        g.add(box(.35,.68,.08,materials.dark,0,.66,D*.405));
        if(type==="elixir"){const orb=new THREE.Mesh(new THREE.SphereGeometry(.2,12,10),materials.water);orb.position.set(.48,1.85,-.25);g.add(orb);g.userData.orb=orb;}
        if(type==="goldmine"){const pick=box(.75,.08,.08,materials.gold,.45,1.7,-.3);pick.rotation.z=.45;g.add(pick);}
        if(type==="barracks"){for(const x of [-.48,.48])g.add(box(.22,.32,.08,materials.glass,x,.95,D*.4));}
      }
    }
    g.scale.setScalar(w<=1?.92:(w<=2?.88:.90));
    return g;
  }
  function init(){
    try{
      renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:"low-power"});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
      renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
      renderer.outputColorSpace=THREE.SRGBColorSpace;
      renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.18;
      scene=new THREE.Scene();scene.background=null;scene.fog=new THREE.Fog(0x86b96b,58,112);
      camera=new THREE.OrthographicCamera(-18,18,11,-11,.1,150);
      camera.position.set(view.x,24,view.z+13);camera.lookAt(view.x,0,view.z);
      world=new THREE.Group();scene.add(world);
      scene.add(new THREE.HemisphereLight(0xfff2d5,0x557044,2.1));
      const sun=new THREE.DirectionalLight(0xffe3ad,3.2);sun.position.set(-8,15,10);sun.castShadow=true;
      sun.shadow.mapSize.set(1536,1536);sun.shadow.camera.left=-24;sun.shadow.camera.right=24;sun.shadow.camera.top=24;sun.shadow.camera.bottom=-24;sun.shadow.normalBias=.035;sun.shadow.bias=-.00008;sun.shadow.radius=3;scene.add(sun);
      const floor=new THREE.Mesh(new THREE.PlaneGeometry(64,58),materials.grass);floor.rotation.x=-Math.PI/2;floor.position.y=-.04;floor.receiveShadow=true;world.add(floor);
      const inner=new THREE.Mesh(new THREE.PlaneGeometry(36.2,30.5),materials.grass2);inner.rotation.x=-Math.PI/2;inner.position.y=-.025;inner.receiveShadow=true;world.add(inner);
      // Exact 24 x 20 placement grid; rendered only in edit mode.
      const gridPoints=[];
      for(let x=0;x<=24;x++){const px=(x-12)*1.48;gridPoints.push(new THREE.Vector3(px,.012,-14.8),new THREE.Vector3(px,.012,14.8));}
      for(let z=0;z<=20;z++){const pz=(z-10)*1.48;gridPoints.push(new THREE.Vector3(-17.76,.012,pz),new THREE.Vector3(17.76,.012,pz));}
      const tileGridGeometry=new THREE.BufferGeometry().setFromPoints(gridPoints);
      const tileGrid=new THREE.LineSegments(tileGridGeometry,new THREE.LineBasicMaterial({color:0xd9efae,transparent:true,opacity:.42}));
      world.add(tileGrid);
      tileGrid.visible=document.body.classList.contains("edit-mode");
      const editModeObserver=new MutationObserver(()=>{tileGrid.visible=document.body.classList.contains("edit-mode");});
      editModeObserver.observe(document.body,{attributes:true,attributeFilter:["class"]});
      // Stone path leading to the town hall.
      for(let i=0;i<7;i++){const stone=new THREE.Mesh(new THREE.BoxGeometry(.8,.07,.55),materials.stone);stone.position.set((i-3)*.95,.035,3.6);stone.rotation.y=(i%2-.5)*.12;stone.receiveShadow=true;world.add(stone);}
      // Dense decorative forest ring. All foliage stays outside the 24 x 20 buildable board.
      function bush(x,z,s=1){
        const g=new THREE.Group();g.position.set(x,0,z);g.scale.setScalar(s);
        for(const [ox,oy,oz,r,m] of [[-.28,.38,0,.43,materials.leaf2],[.16,.42,.12,.48,materials.leaf],[.42,.3,-.12,.34,materials.leaf2]]){
          const leaf=new THREE.Mesh(new THREE.IcosahedronGeometry(r,1),m);leaf.position.set(ox,oy,oz);leaf.scale.y=.78;leaf.castShadow=true;g.add(leaf);
        }
        world.add(g);
      }
      function borderRock(x,z,s=1){
        const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(.38*s,1),materials.stoneDark);
        rock.position.set(x,.12*s,z);rock.scale.set(1.25,.62,.9);rock.rotation.y=(x+z)*.17;rock.castShadow=true;rock.receiveShadow=true;world.add(rock);
      }
      for(let i=0;i<18;i++){
        const z=-22+i*2.55;
        tree(-21-(i%3)*1.45,z,.82+(i%4)*.17);
        tree(21+(i%3)*1.45,z+.7,.86+((i+2)%4)*.16);
        if(i%2===0){bush(-19.1,z+1.05,.9);bush(19.1,z-.8,.95);}
        if(i%3===0){borderRock(-18.9,z-.4,.8+(i%2)*.25);borderRock(18.9,z+1,.9);}
      }
      for(let i=0;i<22;i++){
        const x=-26+i*2.45;
        tree(x,-18.1-(i%3)*1.35,.8+(i%4)*.16);
        tree(x+.75,18.1+((i+1)%3)*1.35,.82+((i+2)%4)*.15);
        if(i%2===0){bush(x+.35,-17.1,.92);bush(x-.45,17.1,.9);}
      }
      for(let i=0;i<12;i++){
        const x=-25+i*4.5;
        tree(x,-23.2,.95+(i%3)*.18);tree(x+1.2,23.2,.9+((i+1)%3)*.18);
        borderRock(x+1,-17.2,.8);borderRock(x-1,17.2,.85);
      }
      syncBuildings();resize();
      const observer=new MutationObserver(syncBuildings);observer.observe(grid,{childList:true,subtree:true,attributes:true,attributeFilter:["style","data-grid-x","data-grid-y"]});
      resizeObserver=new ResizeObserver(resize);resizeObserver.observe(frame);
      setupMapGestures();
      document.addEventListener("visibilitychange",()=>{if(!document.hidden&&!raf)animate();});
      animate();
    }catch(error){console.warn("CRASH BASH 3D scene unavailable",error);canvas.style.display="none";grid.querySelectorAll(".building-art").forEach(el=>el.style.opacity="1");}
  }
  function syncBuildings(){
    if(!world)return;
    const nodes=[...grid.querySelectorAll(".building")],alive=new Set();
    nodes.forEach(node=>{
      const id=node.dataset.buildingId;if(!id)return;alive.add(id);
      const type=node.dataset.buildingType||"barracks",x=Number(node.dataset.gridX)||0,z=Number(node.dataset.gridY)||0,w=Number(node.dataset.gridW)||2,h=Number(node.dataset.gridH)||2;
      const key=id+":"+type+":"+x+":"+z+":"+w+":"+h;
      const old=objects.get(id);if(old?.userData.key===key)return;
      if(old){world.remove(old);old.traverse(o=>{if(o.geometry)o.geometry.dispose();});}
      const obj=makeBuilding(type,w,h);obj.position.set((x+w/2-12)*1.48,0,(z+h/2-10)*1.48);obj.userData.key=key;obj.userData.type=type;world.add(obj);objects.set(id,obj);
    });
    for(const [id,obj] of objects){if(!alive.has(id)){world.remove(obj);objects.delete(id);}}
  }
  function updateGridOverlay(){
    if(!camera||!frame||!grid)return;
    camera.updateMatrixWorld(true);
    const corners=[
      new THREE.Vector3(-17.76,0,-14.8).project(camera),
      new THREE.Vector3(17.76,0,-14.8).project(camera),
      new THREE.Vector3(-17.76,0,14.8).project(camera),
      new THREE.Vector3(17.76,0,14.8).project(camera)
    ];
    const w=frame.clientWidth||1,h=frame.clientHeight||1;
    const xs=corners.map(p=>(p.x*.5+.5)*w),ys=corners.map(p=>(-.5*p.y+.5)*h);
    const left=Math.min(...xs),top=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-top;
    grid.style.setProperty("left",left+"px","important");
    grid.style.setProperty("top",top+"px","important");
    grid.style.setProperty("width",width+"px","important");
    grid.style.setProperty("height",height+"px","important");
    grid.style.setProperty("right","auto","important");
    grid.style.setProperty("bottom","auto","important");
  }
  function resize(){
    if(!renderer||!frame)return;const w=Math.max(1,frame.clientWidth),h=Math.max(1,frame.clientHeight),aspect=w/h;
    renderer.setSize(w,h,false);
    const frustumH=aspect>1.3?30.5:34,frustumW=frustumH*aspect;
    camera.left=-frustumW/2;camera.right=frustumW/2;camera.top=frustumH/2;camera.bottom=-frustumH/2;camera.zoom=smoothZoom;camera.updateProjectionMatrix();updateGridOverlay();
  }

  function applyView(){
    if(camera)camera.updateProjectionMatrix();
  }
  function zoomAt(next){
    view.zoom=Math.max(.55,Math.min(2.6,next));
    applyView();
  }
  function setupMapGestures(){
    frame.style.touchAction="none";
    const ignored=el=>!!el.closest(".village-quick-actions")||!!(document.body.classList.contains("edit-mode")&&el.closest(".building"));
    const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
    let lastMoveTime=0,velocityX=0,velocityZ=0,inertiaFrame=0;
    const clampView=()=>{
      const halfW=(camera.right-camera.left)/(2*view.zoom);
      const halfH=(camera.top-camera.bottom)/(2*view.zoom);
      const limitX=Math.max(0,17.76-halfW*.45);
      const limitZ=Math.max(0,14.8-halfH*.45);
      view.x=Math.max(-limitX,Math.min(limitX,view.x));
      view.z=Math.max(-limitZ,Math.min(limitZ,view.z));
    };
    const stopInertia=()=>{if(inertiaFrame)cancelAnimationFrame(inertiaFrame);inertiaFrame=0;velocityX=0;velocityZ=0;};
    const runInertia=()=>{
      if(Math.hypot(velocityX,velocityZ)<.008){inertiaFrame=0;return;}
      view.x+=velocityX;view.z+=velocityZ;clampView();applyView();
      velocityX*=.90;velocityZ*=.90;
      inertiaFrame=requestAnimationFrame(runInertia);
    };
    const panBy=(dx,dy)=>{
      const scale=(camera.right-camera.left)/(frame.clientWidth||1)/view.zoom;
      view.x-=dx*scale;view.z-=dy*scale*1.1;clampView();applyView();
    };
    frame.addEventListener("pointerdown",e=>{
      if(ignored(e.target))return;
      if(e.pointerType==="mouse"&&e.button!==0)return;
      stopInertia();
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      try{(e.target.closest(".building,.plot")||frame).setPointerCapture(e.pointerId);}catch(_){}
      if(pointers.size===1){
        const now=Date.now();
        if(now-lastTap<330&&Math.hypot(e.clientX-lastTapX,e.clientY-lastTapY)<30){
          zoomAt(view.zoom>1.08?1:1.65);suppressNextClick=true;lastTap=0;
        }else lastTap=now;
        lastTapX=e.clientX;lastTapY=e.clientY;
        panStart={x:e.clientX,y:e.clientY,viewX:view.x,viewZ:view.z,moved:false};
        lastMoveTime=now;
      }else if(pointers.size===2){
        const pts=[...pointers.values()];
        pinchStart={distance:distance(pts[0],pts[1]),zoom:view.zoom,midX:(pts[0].x+pts[1].x)/2,midY:(pts[0].y+pts[1].y)/2};
        panStart=null;
      }
    },{passive:false});
    frame.addEventListener("pointermove",e=>{
      if(!pointers.has(e.pointerId))return;
      const previous=pointers.get(e.pointerId);
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      if(pointers.size>=2&&pinchStart){
        const pts=[...pointers.values()],d=distance(pts[0],pts[1]);
        const midX=(pts[0].x+pts[1].x)/2,midY=(pts[0].y+pts[1].y)/2;
        if(pinchStart.distance>0)zoomAt(pinchStart.zoom*d/pinchStart.distance);
        const scale=(camera.right-camera.left)/(frame.clientWidth||1)/view.zoom;
        view.x-=(midX-pinchStart.midX)*scale;
        view.z-=(midY-pinchStart.midY)*scale*1.1;
        pinchStart.midX=midX;pinchStart.midY=midY;
        clampView();applyView();suppressNextClick=true;e.preventDefault();return;
      }
      if(panStart&&pointers.size===1){
        const dx=e.clientX-panStart.x,dy=e.clientY-panStart.y;
        if(Math.hypot(dx,dy)>7)panStart.moved=true;
        if(panStart.moved){
          panBy(e.clientX-previous.x,e.clientY-previous.y);
          const now=Date.now(),dt=Math.max(8,now-lastMoveTime);
          const scale=(camera.right-camera.left)/(frame.clientWidth||1)/view.zoom;
          velocityX=-(e.clientX-previous.x)*scale*16/dt;
          velocityZ=-(e.clientY-previous.y)*scale*1.1*16/dt;
          lastMoveTime=now;suppressNextClick=true;e.preventDefault();
        }
      }
    },{passive:false});
    const finish=e=>{
      const wasPanning=!!panStart?.moved;
      pointers.delete(e.pointerId);
      if(pointers.size<2)pinchStart=null;
      if(!pointers.size){
        panStart=null;
        if(wasPanning&&Math.hypot(velocityX,velocityZ)>.025)inertiaFrame=requestAnimationFrame(runInertia);
      }
    };
    frame.addEventListener("pointerup",finish);
    frame.addEventListener("pointercancel",finish);
    frame.addEventListener("lostpointercapture",finish);
    frame.addEventListener("click",e=>{if(suppressNextClick){suppressNextClick=false;e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();}},true);
    frame.addEventListener("wheel",e=>{
      if(ignored(e.target))return;
      e.preventDefault();zoomAt(view.zoom*(e.deltaY<0?1.12:.89));
    },{passive:false});
  }

  function animate(){
    if(!renderer||document.hidden){raf=0;return;}
    raf=requestAnimationFrame(animate);const t=clock.getElapsedTime();
    smoothPan.x+=(view.x-smoothPan.x)*.22;smoothPan.z+=(view.z-smoothPan.z)*.22;
    const nextZoom=smoothZoom+(view.zoom-smoothZoom)*.2;
    if(Math.abs(nextZoom-smoothZoom)>.0005){smoothZoom=nextZoom;camera.zoom=smoothZoom;camera.updateProjectionMatrix();}
    camera.position.set(smoothPan.x,24,smoothPan.z+13);
    camera.lookAt(smoothPan.x,0,smoothPan.z);
    camera.updateMatrixWorld();updateGridOverlay();
    for(const obj of objects.values()){
      if(obj.userData.flag)obj.userData.flag.rotation.z=Math.sin(t*1.8)*.08;
      if(obj.userData.orb)obj.userData.orb.position.y=1.85+Math.sin(t*2.2)*.07;
    }
    renderer.render(scene,camera);
  }
  init();
}).catch(() => {
  const canvas=document.getElementById("village3d");if(canvas)canvas.style.display="none";
  document.querySelectorAll(".building-art").forEach(el=>el.style.opacity="1");
  console.warn("CRASH BASH 3D engine could not be loaded; using illustrated fallback.");
});