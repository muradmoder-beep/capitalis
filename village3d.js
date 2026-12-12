import("https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js").then((THREE) => {
  const frame=document.querySelector(".village-frame");
  const canvas=document.getElementById("village3d");
  const grid=document.getElementById("villageGrid");
  if(!frame||!canvas||!grid)return;
  let renderer,scene,camera,world,raf=0,resizeObserver,screenObserver,renderWidth=0,renderHeight=0,lastAspect=0;
  const villageScreen=document.getElementById("villageScreen");
  const lowPowerDevice=(navigator.hardwareConcurrency||4)<=6&&(navigator.maxTouchPoints||0)>0;
  const reducedMotion=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches||false;
  const frameInterval=lowPowerDevice?1000/30:1000/40;
  let lastFrameAt=0;
  let view={x:0,z:0,zoom:1.12};
  const smoothPan={x:0,z:0};
  let smoothZoom=1.12;
  const pointers=new Map();
  let panStart=null,lastTap=0,lastTapX=0,lastTapY=0,pinchStart=null,suppressNextClick=false;
  const objects=new Map();
  let animatedObjects=[];
  let villageResident=null;
  const windObjects=[];
  let sunLight=null;
  const clock=new THREE.Clock();
  const palette={
    grass:0x8bcf55,grass2:0x72b447,stone:0xe0d0a5,wood:0x986039,
    roof:0xd34f3c,gold:0xffd34f,elixir:0xb66be0,metal:0x82999b
  };
  const mat=(color,roughness=.86,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const materials={
    grass:mat(palette.grass),grass2:mat(palette.grass2),soil:mat(0x5b7540),
    stone:mat(palette.stone),stoneDark:mat(0x81785f),wood:mat(palette.wood),
    plaster:mat(0xf1d49a),redRoof:mat(0xc94b38),goldRoof:mat(0xd5a64a),
    purple:mat(0x9856bd),purpleLight:mat(0xd49bed),metal:mat(palette.metal,.45,.28),
    dark:mat(0x343b39),glass:mat(0x9bd9df,.25),leaf:mat(0x438d3d),leaf2:mat(0x72ad48),
    white:mat(0xf1e4bb),gold:mat(0xf0c34f),water:mat(0x63c6d1,.25)
  };
  const box=(w,h,d,m,x=0,y=h/2,z=0)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;return o;};
  function roof(group,w,d,h,m,y){
    const g=new THREE.ConeGeometry(1, h, 4);g.rotateY(Math.PI/4);
    const o=new THREE.Mesh(g,m);o.scale.set(w*.78,1,d*.78);o.position.y=y+h/2;o.castShadow=true;group.add(o);
  }
  function tree(x,z,scale=1){
    const g=new THREE.Group();g.position.set(x,0,z);g.scale.setScalar(scale);
    const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.13,.22,.92,10),materials.wood);
    trunk.position.y=.46;trunk.castShadow=true;trunk.receiveShadow=true;g.add(trunk);
    const foliage=[
      {x:0,y:1.13,z:0,r:.58,m:materials.leaf,sx:1.04,sy:1.02,sz:.98},
      {x:-.34,y:1.43,z:.04,r:.43,m:materials.leaf2,sx:1.05,sy:.96,sz:1},
      {x:.32,y:1.48,z:-.05,r:.46,m:materials.leaf,sx:1,sy:1.02,sz:1.04},
      {x:.02,y:1.78,z:.02,r:.35,m:materials.leaf2,sx:1,sy:1.05,sz:1}
    ];
    foliage.forEach(p=>{
      const crown=new THREE.Mesh(new THREE.SphereGeometry(p.r,14,11),p.m);
      crown.position.set(p.x,p.y,p.z);crown.scale.set(p.sx,p.sy,p.sz);
      crown.castShadow=true;crown.receiveShadow=true;g.add(crown);
    });
    g.userData.windPhase=(x*12.7+z*4.3)%6.28;g.userData.windStrength=.012+(Math.abs(x+z)%5)*.002;
    windObjects.push(g);world.add(g);return g;
  }
  function makeLevelBadge(level){
    const badgeCanvas=document.createElement("canvas");
    badgeCanvas.width=160;badgeCanvas.height=44;
    const ctx=badgeCanvas.getContext("2d");
    if(ctx){
      ctx.fillStyle="rgba(18,31,22,.78)";
      ctx.beginPath();ctx.roundRect(2,2,156,40,10);ctx.fill();
      ctx.strokeStyle="rgba(222,224,190,.48)";ctx.lineWidth=2;ctx.stroke();
      ctx.fillStyle="#f2edcf";ctx.font="bold 23px Arial";ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.fillText("УР. "+String(level),80,23);
    }
    const texture=new THREE.CanvasTexture(badgeCanvas);
    texture.colorSpace=THREE.SRGBColorSpace;
    const material=new THREE.SpriteMaterial({map:texture,transparent:true,opacity:.88,depthTest:true,depthWrite:false});
    const sprite=new THREE.Sprite(material);
    sprite.scale.set(1.02,.28,1);
    sprite.renderOrder=4;
    sprite.userData.ownedLevelBadge=true;
    return sprite;
  }
  function makeBuilding(type,w,h,level,trainingTypes=[],troopTypes=[]){
    const g=new THREE.Group(),W=Math.max(1,w)*1.04,D=Math.max(1,h)*1.04;
    const add=(o,x=0,y=0,z=0)=>{o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;g.add(o);return o;};
    const cyl=(rt,rb,height,m,x=0,y=0,z=0,n=12)=>add(new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,height,n),m),x,y,z);
    const sphere=(r,m,x=0,y=0,z=0)=>add(new THREE.Mesh(new THREE.SphereGeometry(r,14,10),m),x,y,z);
    const beam=(x,y,z,wid,hei,dep,m,rz=0)=>{const o=box(wid,hei,dep,m,x,y,z);o.rotation.z=rz;g.add(o);return o;};
    g.add(box(W,.2,D,materials.stone,0,.1,0));
    g.add(box(W*.9,.2,D*.9,materials.stoneDark,0,.28,0));
    if(type==="wall"){
      g.add(box(W*.92,.8,D*.92,materials.stone,0,.78,0));
      for(let x=-W*.36;x<=W*.36;x+=W*.24)g.add(box(.19,.28,D*.98,materials.white,x,1.22,0));
    }else if(type==="cannon"){
      cyl(.68,.78,.5,materials.metal,0,.65,0,12);
      cyl(.52,.62,.18,materials.dark,0,.98,0,12);
      const barrel=cyl(.24,.29,1.2,materials.dark,0,1.25,-.28,12);barrel.rotation.x=Math.PI/2.8;g.userData.cannonBarrel=barrel;
      const rim=new THREE.Mesh(new THREE.TorusGeometry(.25,.06,8,14),materials.metal);rim.position.set(0,1.52,-.78);rim.rotation.x=Math.PI/2.8;g.add(rim);
      for(const sx of [-.72,.72])g.add(box(.18,.36,.25,materials.wood,sx,.48,0));
      // Reinforced carriage and bright rivets make the cannon silhouette read clearly at village scale.
      for(const sx of [-.58,.58]){
        const wheel=new THREE.Mesh(new THREE.TorusGeometry(.24,.065,8,16),materials.wood);
        wheel.position.set(sx,.48,.02);wheel.rotation.y=Math.PI/2;g.add(wheel);
        cyl(.075,.075,.09,materials.gold,sx,.48,.02,10).rotation.z=Math.PI/2;
      }
      const breechBand=new THREE.Mesh(new THREE.TorusGeometry(.255,.045,8,16),materials.gold);
      breechBand.position.set(0,1.42,-.49);breechBand.rotation.x=Math.PI/2.8;g.add(breechBand);
      sphere(.11,materials.gold,0,1.04,.24);
    }else if(type==="archertower"){
      g.add(box(W*.72,.45,D*.72,materials.wood,0,.42,0));
      g.add(box(W*.48,2.1,D*.48,materials.plaster,0,1.55,0));
      g.add(box(W*.95,.18,D*.95,materials.wood,0,2.7,0));
      roof(g,W*.82,D*.82,.72,materials.redRoof,2.82);
      g.add(box(.12,.85,.12,materials.dark,0,3.55,0));
      g.add(box(.85,.12,.08,materials.gold,.35,3.75,0));
      for(const sx of [-.35,.35])g.add(box(.08,.55,.08,materials.wood,sx,2.1,.42));
      // Battlements, narrow lookout windows and a front target add a playful archer-tower identity.
      for(let i=-1;i<=1;i++)g.add(box(.2,.2,.2,materials.stoneDark,i*.31,2.98,.34));
      for(const sx of [-.23,.23]){
        g.add(box(.1,.42,.09,materials.dark,sx,1.88,.27));
        g.add(box(.18,.07,.11,materials.gold,sx,1.88,.32));
      }
      const target=new THREE.Mesh(new THREE.TorusGeometry(.16,.035,7,16),materials.redRoof);
      target.position.set(0,2.12,.47);g.add(target);g.userData.archerTarget=target;
      sphere(.055,materials.gold,0,2.12,.49);
    }else if(type==="mortar"){
      cyl(.92,1.02,.58,materials.metal,0,.48,0,14);
      cyl(.72,.78,.2,materials.dark,0,.86,0,14);
      const tube=cyl(.28,.36,1.25,materials.dark,0,1.22,-.12,12);tube.rotation.x=-.48;g.userData.mortarTube=tube;
      const rim=new THREE.Mesh(new THREE.TorusGeometry(.3,.06,8,14),materials.metal);rim.position.set(0,1.68,-.35);g.add(rim);
      // Heavy side braces and a gold elevation pin visually anchor the mortar tube.
      for(const sx of [-.52,.52]){
        beam(sx,.88,-.02,.16,.48,.2,materials.wood,-sx*.18);
        const bolt=new THREE.Mesh(new THREE.SphereGeometry(.09,10,8),materials.gold);
        bolt.position.set(sx,.88,.12);g.add(bolt);
      }
      const baseHoop=new THREE.Mesh(new THREE.TorusGeometry(.76,.055,8,18),materials.gold);
      baseHoop.rotation.x=Math.PI/2;baseHoop.position.y=.72;g.add(baseHoop);
    }else if(type==="barracks"){
      // A military timber barrack: broad wooden hall, stone foundation and a fortified red roof.
      g.add(box(W*.86,.18,D*.86,materials.wood,0,.42,0));
      g.add(box(W*.78,1.22,D*.72,materials.plaster,0,1.08,0));
      for(const sx of [-W*.38,W*.38])g.add(box(.16,1.28,.16,materials.wood,sx,1.08,D*.38));
      for(const z of [-D*.25,D*.25])g.add(box(W*.8,.12,.12,materials.wood,0,1.63,z));
      roof(g,W*.98,D*.94,.9,materials.redRoof,1.65);
      g.add(box(.38,.72,.12,materials.dark,0,.83,D*.37));
      g.add(box(.12,.58,.08,materials.gold,.12,.8,D*.44));
      for(const sx of [-.43,.43]){
        g.add(box(.28,.34,.08,materials.glass,sx,1.12,D*.37));
        g.add(box(.34,.07,.12,materials.wood,sx,1.12,D*.42));
      }
      beam(-.52,1.86,-.38,.8,.09,.09,materials.gold,-.55);
      beam(.52,1.86,-.38,.8,.09,.09,materials.gold,.55);
      // A small red-and-gold banner crowns the training hall and moves with the breeze.
      beam(0,2.05,-.2,.1,.62,.1,materials.metal);
      const barracksFlag=new THREE.Group();
      barracksFlag.position.set(.04,2.25,-.2);
      barracksFlag.add(box(.5,.27,.045,materials.redRoof,.25,0,0));
      barracksFlag.add(box(.34,.055,.055,materials.gold,.25,.075,.025));
      barracksFlag.add(box(.34,.055,.055,materials.gold,.25,-.075,.025));
      barracksFlag.add(sphere(.065,materials.gold,.25,0,.045));
      g.add(barracksFlag);g.userData.flag=barracksFlag;
      // Training yard: a timber practice dummy and a compact weapon rack.
      beam(-1.02,.92,.62,.12,1.05,.12,materials.wood);
      beam(-1.02,1.12,.62,.68,.12,.12,materials.wood);
      sphere(.2,materials.wood,-1.02,1.62,.62);
      const dummyShield=new THREE.Mesh(new THREE.ConeGeometry(.2,.3,5),materials.redRoof);
      dummyShield.position.set(-1.02,1.12,.72);dummyShield.rotation.z=Math.PI;g.add(dummyShield);
      beam(1.02,.65,.58,.72,.1,.1,materials.wood);
      beam(.72,.93,.58,.08,.62,.08,materials.wood);
      beam(1.32,.93,.58,.08,.62,.08,materials.wood);
      for(const sx of [.82,1.02,1.22]){
        const practiceBlade=box(.045,.58,.045,materials.metal,sx,.98,.62);
        practiceBlade.rotation.z=-.12;
        beam(sx,.67,.68,.2,.045,.055,materials.gold);
      }
      // Active trainees gather beside the doorway while the queue is running.
      const trainingFigures=[];
      trainingTypes.slice(0,3).forEach((troopType,index)=>{
        const figure=new THREE.Group(),x=-.48+index*.48;
        const coat=troopType==="archer"?materials.leaf:(troopType==="giant"?materials.redRoof:materials.plaster);
        const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.105,.22,3,6),coat);torso.position.y=.48;figure.add(torso);
        const head=new THREE.Mesh(new THREE.SphereGeometry(.09,8,7),materials.white);head.position.y=.72;figure.add(head);
        const cap=new THREE.Mesh(new THREE.SphereGeometry(.105,8,6,0,Math.PI*2,0,Math.PI*.55),materials.gold);cap.position.y=.78;figure.add(cap);
        for(const sx of [-.055,.055]){const leg=new THREE.Mesh(new THREE.CylinderGeometry(.035,.04,.2,6),materials.wood);leg.position.set(sx,.16,0);figure.add(leg);}
        if(troopType==="archer"){const bow=new THREE.Mesh(new THREE.TorusGeometry(.12,.018,5,10,Math.PI),materials.wood);bow.position.set(.13,.5,.05);bow.rotation.z=Math.PI/2;figure.add(bow);}
        else{const blade=box(.035,.28,.035,materials.metal,.14,.56,.05);blade.rotation.z=-.2;figure.add(blade);}
        figure.position.set(x,.04,.92);g.add(figure);trainingFigures.push(figure);
      });
      if(trainingFigures.length){const glow=new THREE.Mesh(new THREE.CircleGeometry(.72,20),new THREE.MeshBasicMaterial({color:0xffd66b,transparent:true,opacity:.13,depthWrite:false}));glow.rotation.x=-Math.PI/2;glow.position.set(0,.035,.92);g.add(glow);}
      g.userData.trainingFigures=trainingFigures;
      // Crossed golden beams and a bold shield mark the barracks entrance.
      beam(-.48,1.92,D*.405,.48,.075,.075,materials.gold,-.48);
      beam(.48,1.92,D*.405,.48,.075,.075,materials.gold,.48);
      const shield=new THREE.Mesh(new THREE.ConeGeometry(.22,.38,5),materials.gold);
      shield.position.set(0,1.88,D*.49);shield.rotation.z=Math.PI;shield.castShadow=true;g.add(shield);
      const shieldCore=new THREE.Mesh(new THREE.SphereGeometry(.075,10,8),materials.redRoof);
      shieldCore.position.set(0,1.91,D*.525);g.add(shieldCore);
    }else if(type==="goldmine"){
      // Open mine entrance with timber headframe, visible gold ore and a short minecart track.
      g.add(box(W*.86,.18,D*.82,materials.wood,0,.42,0));
      g.add(box(W*.66,.85,D*.18,materials.dark,0,.88,-D*.2));
      g.add(box(W*.72,.16,D*.12,materials.wood,0,1.35,-D*.2));
      for(const sx of [-W*.34,W*.34]){
        g.add(box(.14,1.55,.14,materials.wood,sx,1.2,-D*.2));
        beam(sx,1.78,-D*.2,.2,.16,.2,materials.gold);
      }
      beam(0,1.92,-D*.2,W*.9,.18,.18,materials.wood);
      cyl(.11,.11,.95,materials.metal,0,1.55,-D*.2,10).rotation.z=Math.PI/2;
      for(const sx of [-.36,.36])cyl(.14,.14,.12,materials.metal,sx,1.55,-D*.2,10);
      // Ore piles and gold nuggets beside the mine mouth.
      const ore1=new THREE.Mesh(new THREE.DodecahedronGeometry(.34,0),materials.stoneDark);add(ore1,-.48,.55,.48);
      const ore2=new THREE.Mesh(new THREE.DodecahedronGeometry(.28,0),materials.gold);add(ore2,-.55,.62,.42);
      sphere(.17,materials.gold,.52,.52,.42);sphere(.12,materials.gold,.7,.48,.32);
      for(let i=0;i<3;i++)g.add(box(.09,.08,.72,materials.wood,-.25+i*.22,.38,.72));
      g.add(box(.16,.42,.12,materials.dark,0,.72,D*.39));
    }else if(type==="elixir"){
      // Elixir collector: glass reservoir, purple liquid, pipes, gauges and a small pump.
      g.add(box(W*.84,.18,D*.82,materials.metal,0,.42,0));
      const tank=new THREE.Mesh(new THREE.CylinderGeometry(.42,.48,1.35,16),materials.glass);add(tank,0,1.15,0);
      const liquid=new THREE.Mesh(new THREE.CylinderGeometry(.385,.43,.82,16),materials.purple);add(liquid,0,.93,0);
      cyl(.49,.49,.12,materials.metal,0,1.88,0,16);
      cyl(.49,.49,.12,materials.metal,0,.47,0,16);
      for(const y of [.72,1.35]){const band=new THREE.Mesh(new THREE.TorusGeometry(.46,.045,8,18),materials.metal);band.position.y=y;g.add(band);}
      beam(-.58,.95,0,.12,.95,.12,materials.metal);
      beam(-.58,1.42,0,.5,.1,.1,materials.metal);
      const pipe=cyl(.075,.075,.7,materials.metal,.52,1.12,-.1,10);pipe.rotation.z=Math.PI/2;
      cyl(.16,.16,.18,materials.gold,.65,.7,.18,10);
      sphere(.2,materials.purpleLight,.12,1.95,.05);g.userData.orb=g.children[g.children.length-1];
      g.add(box(.34,.2,.34,materials.dark,.52,.52,.25));
    }else if(type==="goldstorage"){
      // Reinforced gold vault: squat golden silo with heavy hoops and a locked hatch.
      const drum=new THREE.Mesh(new THREE.CylinderGeometry(.65,.72,1.45,14),materials.gold);add(drum,0,1.02,0);
      for(const y of [.42,.78,1.35,1.72]){const band=new THREE.Mesh(new THREE.TorusGeometry(.66,.065,8,18),materials.wood);band.position.y=y;g.add(band);}
      cyl(.68,.68,.16,materials.goldRoof,0,1.8,0,14);
      g.add(box(.42,.48,.1,materials.wood,0,.95,D*.56));
      g.add(box(.16,.2,.08,materials.gold,.05,.95,D*.62));
      for(const sx of [-.35,.35])g.add(box(.1,.55,.1,materials.metal,sx,.9,D*.48));
      sphere(.16,materials.gold,.42,1.9,-.15);
    }else if(type==="elixirstorage"){
      // Purple elixir vault: rounded glass tank with luminous liquid and metal braces.
      const tank=new THREE.Mesh(new THREE.SphereGeometry(.78,18,14),materials.glass);tank.scale.y=.92;add(tank,0,1.18,0);
      const liquid=new THREE.Mesh(new THREE.SphereGeometry(.7,18,14),materials.purple);liquid.scale.y=.9;add(liquid,0,1.12,0);
      for(const sx of [-.48,.48])g.add(box(.12,1.42,.12,materials.metal,sx,1.16,0));
      for(const z of [-.48,.48])g.add(box(.12,1.42,.12,materials.metal,0,1.16,z));
      cyl(.28,.28,.2,materials.metal,0,1.98,0,12);
      const cap=new THREE.Mesh(new THREE.SphereGeometry(.27,12,8),materials.purpleLight);add(cap,0,2.1,0);
      const tap=cyl(.09,.09,.42,materials.metal,.72,.78,0,10);tap.rotation.z=Math.PI/2;
      g.add(box(.22,.32,.12,materials.wood,.76,.54,.12));
    }else if(type==="armycamp"){
      // Outdoor troop camp with two canvas tents, supply crates and a campfire.
      for(const sx of [-.52,.52]){
        const tent=new THREE.Mesh(new THREE.ConeGeometry(.58,1.45,4),sx<0?materials.redRoof:materials.plaster);
        tent.position.set(sx,.98,-.08);tent.rotation.y=Math.PI/4;tent.castShadow=true;g.add(tent);
        // Framed entrance, bright tent ridge and small guy ropes make each canvas shelter readable.
        g.add(box(.22,.6,.075,materials.dark,sx,.46,.47));
        beam(sx,.78,.515,.31,.075,.055,materials.gold);
        beam(sx,.48,.525,.045,.58,.055,materials.wood);
        beam(sx-.38,.34,.12,.045,.48,.045,materials.wood,.62);
        beam(sx+.38,.34,.12,.045,.48,.045,materials.wood,-.62);
        beam(sx,1.72,-.08,.1,.22,.1,materials.wood);
        sphere(.075,materials.gold,sx,.18,.1);
      }
      // Supply chest with visible reinforcing bands and a latch.
      g.add(box(.56,.38,.44,materials.wood,0,.49,.62));
      beam(0,.51,.85,.58,.07,.045,materials.gold);
      beam(-.2,.5,.625,.055,.4,.46,materials.gold);
      beam(.2,.5,.625,.055,.4,.46,materials.gold);
      g.add(box(.1,.13,.055,materials.gold,0,.55,.855));
      // Small supply barrels beside the tents.
      for(const sx of [-.82,.82]){
        cyl(.16,.19,.38,materials.wood,sx,.48,.12,10);
        cyl(.17,.17,.045,materials.gold,sx,.36,.12,10);
        cyl(.17,.17,.045,materials.gold,sx,.6,.12,10);
      }
      // Campfire stones, crossed logs and a warm animated flame.
      cyl(.32,.32,.12,materials.stoneDark,0,.37,-.72,10);
      beam(0,.48,-.72,.48,.09,.1,materials.wood,.42);
      beam(0,.48,-.72,.48,.09,.1,materials.wood,-.42);
      const flame=new THREE.Mesh(new THREE.ConeGeometry(.2,.55,7),materials.gold);add(flame,0,.68,-.72);g.userData.flame=flame;
      // A bright red-and-gold camp standard gently moves in the breeze.
      beam(0,2.1,-.25,.08,.8,.08,materials.wood);
      const campFlag=new THREE.Group();
      campFlag.position.set(.04,2.42,-.25);
      campFlag.add(box(.5,.3,.045,materials.redRoof,.25,0,0));
      campFlag.add(box(.34,.055,.055,materials.gold,.25,.08,.025));
      campFlag.add(box(.34,.055,.055,materials.gold,.25,-.08,.025));
      campFlag.add(sphere(.07,materials.gold,.25,0,.045));
      g.add(campFlag);g.userData.campFlag=campFlag;
      // Actual trained troops live in the camp and follow independent walking loops.
      const troopFigures=[];
      const makeCampTrooper=(kind,index)=>{
        const figure=new THREE.Group(),giant=kind==="giant",archer=kind==="archer";
        figure.scale.setScalar(giant?1.12:.82);
        const tunic=giant?materials.redRoof:(archer?materials.leaf:materials.plaster);
        const body=new THREE.Mesh(new THREE.CapsuleGeometry(giant?.19:.13,giant?.42:.28,3,6),tunic);body.position.y=.68;figure.add(body);
        const head=new THREE.Mesh(new THREE.SphereGeometry(giant?.19:.135,8,7),materials.white);head.position.y=1.08;figure.add(head);
        const helmet=new THREE.Mesh(new THREE.SphereGeometry(giant?.21:.16,8,6,0,Math.PI*2,0,Math.PI*.58),giant?materials.wood:materials.gold);helmet.position.y=1.16;figure.add(helmet);
        const legs=[];
        for(const sx of [-.09,.09]){const leg=new THREE.Mesh(new THREE.CylinderGeometry(.05,.06,.32,6),materials.wood);leg.position.set(sx,.22,0);figure.add(leg);legs.push(leg);}
        const arms=[];
        for(const sx of [-.19,.19]){const arm=new THREE.Mesh(new THREE.CylinderGeometry(.045,.055,.3,6),tunic);arm.position.set(sx,.76,.02);arm.rotation.z=sx<0?.35:-.35;figure.add(arm);arms.push(arm);}
        if(archer){const bow=new THREE.Mesh(new THREE.TorusGeometry(.18,.025,5,10,Math.PI),materials.wood);bow.position.set(.26,.78,.08);bow.rotation.z=Math.PI/2;figure.add(bow);}
        else{const sword=box(.045,.36,.045,materials.metal,.25,.86,.08);sword.rotation.z=-.22;figure.add(sword);}
        figure.userData.walk={phase:index*1.71,speed:.48+(index%4)*.045,legs,arms};
        const phase=figure.userData.walk.phase;
        figure.position.set(Math.sin(phase)*1.38,.02,Math.cos(phase*.82)*1.18);
        g.add(figure);troopFigures.push(figure);
      };
      troopTypes.slice(0,40).forEach((kind,index)=>makeCampTrooper(kind,index));
      g.userData.troopFigures=troopFigures;
    }else if(type==="townhall"){
      // Town hall is a small fortified keep, clearly larger and more elaborate than utility buildings.
      g.add(box(W*.82,1.15,D*.76,materials.plaster,0,.95,0));
      for(const sx of [-W*.38,W*.38]){
        g.add(box(.48,1.55,.5,materials.stoneDark,sx,1.15,-D*.16));
        roof(g,.62,.66,.72,materials.redRoof,1.75);
        g.add(box(.18,.5,.18,materials.gold,sx,2.55,-D*.16));
      }
      g.add(box(.42,.92,.16,materials.dark,0,.86,D*.39));
      g.add(box(.08,.48,.08,materials.gold,.12,.8,D*.46));
      roof(g,W*.96,D*.9,1.05,materials.redRoof,1.65);
      const flag=new THREE.Group();flag.position.set(0,2.72,0);flag.add(box(.045,.8,.045,materials.gold,0,.4,0));flag.add(box(.48,.27,.035,materials.redRoof,.22,.64,0));g.add(flag);g.userData.flag=flag;
      // Town-hall facade: bright windows, framed gate and a royal crest.
      for(const sx of [-.43,.43]){
        box(.34,.48,.09,materials.wood,sx,1.2,D*.395);
        box(.22,.34,.045,materials.glass,sx,1.2,D*.45);
        box(.055,.38,.055,materials.gold,sx,1.2,D*.48);
        box(.28,.055,.055,materials.gold,sx,1.2,D*.48);
      }
      box(.58,.12,.12,materials.gold,0,1.36,D*.48);
      box(.58,.12,.12,materials.gold,0,.36,D*.48);
      const crest=new THREE.Mesh(new THREE.OctahedronGeometry(.22,0),materials.gold);
      crest.position.set(0,2.18,D*.34);crest.castShadow=true;g.add(crest);
      const crestGem=new THREE.Mesh(new THREE.SphereGeometry(.09,10,8),materials.redRoof);
      crestGem.position.set(0,2.18,D*.39);g.add(crestGem);
    }else{
      g.add(box(W*.78,1.15,D*.78,materials.wood,0,.95,0));
      roof(g,W*.98,D*.98,.82,materials.redRoof,1.05);
    }
    // Shared cartoon craftsmanship: a raised stone footing, warm trim and rounded corner studs.
    if(type!=="wall"){
      const footing=materials.stoneDark;
      g.add(box(W*.96,.12,.12,footing,0,.34,D*.46));
      g.add(box(W*.96,.12,.12,footing,0,.34,-D*.46));
      g.add(box(.12,.12,D*.82,footing,W*.46,.34,0));
      g.add(box(.12,.12,D*.82,footing,-W*.46,.34,0));
      for(const sx of [-1,1])for(const sz of [-1,1]){
        const corner=new THREE.Mesh(new THREE.SphereGeometry(.085,10,8),materials.white);
        corner.position.set(sx*W*.455,.39,sz*D*.455);corner.castShadow=true;g.add(corner);
      }
      // A small front-facing wooden sign gives utility buildings a readable, storybook finish.
      if(!["cannon","mortar","archertower","barracks","townhall"].includes(type)){
        const sign=box(.42,.22,.07,materials.wood,0,1.72,D*.49);
        sign.rotation.z=0;
        const emblem=new THREE.Mesh(new THREE.OctahedronGeometry(.095,0),type==="elixir"||type==="elixirstorage"?materials.purpleLight:materials.gold);
        emblem.position.set(0,1.73,D*.535);emblem.castShadow=true;g.add(emblem);
      }
    }
    // Upgrade tiers add small, world-space craftsmanship details without changing footprints.
    if(type!=="wall"&&level>=2){
      const tierMat=level>=5?materials.gold:materials.goldRoof;
      for(const sx of [-1,1])for(const sz of [-1,1]){
        const stud=new THREE.Mesh(new THREE.SphereGeometry(.095,8,6),tierMat);
        stud.position.set(sx*W*.39,.43,sz*D*.39);stud.castShadow=true;g.add(stud);
      }
    }
    if(type!=="wall"&&level>=4){
      for(const sx of [-1,1]){
        const trim=box(.075,.62,.075,materials.gold,sx*W*.43,.78,D*.42);
        g.add(trim);
      }
    }
    if(type!=="wall"&&level>=6){
      const crest=new THREE.Mesh(new THREE.OctahedronGeometry(.2,0),materials.purpleLight);
      crest.position.set(0,2.65,D*.48);crest.castShadow=true;g.add(crest);
    }
    g.scale.setScalar(w<=1?.92:(w<=2?.88:.90));
    const selectionRing=new THREE.Mesh(new THREE.TorusGeometry(Math.max(W,D)*.52,.035,6,40),new THREE.MeshBasicMaterial({color:0xffdf72,transparent:true,opacity:.82,depthWrite:false}));
    selectionRing.rotation.x=Math.PI/2;selectionRing.position.y=.32;selectionRing.visible=false;g.add(selectionRing);g.userData.selectionRing=selectionRing;
    const levelBadge=makeLevelBadge(level);
    levelBadge.position.set(0,Math.max(1.65,D*.72),0);
    levelBadge.visible=view.zoom>=1.35;
    g.add(levelBadge);
    g.userData.levelBadge=levelBadge;
    return g;
  }
  function init(){
    try{
      renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:"high-performance"});
      // Crisp rendering on mobile: keep a higher internal resolution without blindly using full device DPR.
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,lowPowerDevice?2:2.5));
      renderer.shadowMap.enabled=!document.body.classList.contains("reduced-effects");renderer.shadowMap.autoUpdate=false;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
      renderer.outputColorSpace=THREE.SRGBColorSpace;
      renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.18;
      scene=new THREE.Scene();scene.background=null;scene.fog=new THREE.Fog(0x86b96b,42,76);
      camera=new THREE.OrthographicCamera(-18,18,11,-11,.1,150);
      camera.position.set(view.x,24,view.z+13);camera.lookAt(view.x,0,view.z);
      world=new THREE.Group();scene.add(world);
      scene.add(new THREE.HemisphereLight(0xfff2d5,0x557044,2.1));
      sunLight=new THREE.DirectionalLight(0xffe3ad,3.2);sunLight.position.set(-8,15,10);sunLight.castShadow=renderer.shadowMap.enabled;
      sunLight.shadow.mapSize.set(lowPowerDevice?768:1024,lowPowerDevice?768:1024);sunLight.shadow.camera.left=-24;sunLight.shadow.camera.right=24;sunLight.shadow.camera.top=24;sunLight.shadow.camera.bottom=-24;sunLight.shadow.normalBias=.035;sunLight.shadow.bias=-.00008;sunLight.shadow.radius=3;scene.add(sunLight);
      const floor=new THREE.Mesh(new THREE.PlaneGeometry(44,40),materials.grass);floor.rotation.x=-Math.PI/2;floor.position.y=-.04;floor.receiveShadow=true;world.add(floor);
      const inner=new THREE.Mesh(new THREE.PlaneGeometry(36.2,30.5),materials.grass2);inner.rotation.x=-Math.PI/2;inner.position.y=-.025;inner.receiveShadow=true;world.add(inner);
      // Instanced perimeter details add life to the forest edge without hundreds of draw calls.
      const detailGeo=new THREE.IcosahedronGeometry(.12,0);
      const pebbleGeo=new THREE.DodecahedronGeometry(.16,0);
      const grassInstances=new THREE.InstancedMesh(detailGeo,materials.leaf2,112);
      const pebbleInstances=new THREE.InstancedMesh(pebbleGeo,materials.stoneDark,56);
      const flowerInstances=new THREE.InstancedMesh(detailGeo,materials.gold,28);
      const detailDummy=new THREE.Object3D();
      for(let i=0;i<112;i++){
        const side=i%4,step=Math.floor(i/4),along=-17.5+(step%28)*1.3,jitter=((step*17)%7)*.11;
        const x=side<2?(side===0?-19.1-jitter:19.1+jitter):along;
        const z=side<2?along:(side===2?-16.2-jitter:16.2+jitter);
        detailDummy.position.set(x,.075,z);detailDummy.rotation.set(0,(i*1.73)%6.28,((i%5)-2)*.12);
        detailDummy.scale.set(.8+(i%3)*.18,.55+(i%4)*.16,.8+(i%2)*.2);
        detailDummy.updateMatrix();grassInstances.setMatrixAt(i,detailDummy.matrix);
      }
      for(let i=0;i<56;i++){
        const side=i%4,step=Math.floor(i/4),along=-18+(step%14)*2.55;
        const x=side<2?(side===0?-20.1:20.1):along,z=side<2?along:(side===2?-17.4:17.4);
        detailDummy.position.set(x,.11,z);detailDummy.rotation.set(.1,(i*2.13)%6.28,.08);
        detailDummy.scale.set(.8+(i%3)*.22,.55+(i%2)*.2,.7+(i%4)*.12);
        detailDummy.updateMatrix();pebbleInstances.setMatrixAt(i,detailDummy.matrix);
      }
      for(let i=0;i<28;i++){
        const side=i%4,step=Math.floor(i/4),along=-16.8+(step%7)*5.1;
        const x=side<2?(side===0?-18.55:18.55):along,z=side<2?along:(side===2?-15.7:15.7);
        detailDummy.position.set(x,.16,z);detailDummy.rotation.set(0,i*.8,0);
        detailDummy.scale.set(.7,.55,.7);detailDummy.updateMatrix();flowerInstances.setMatrixAt(i,detailDummy.matrix);
      }
      grassInstances.instanceMatrix.needsUpdate=true;pebbleInstances.instanceMatrix.needsUpdate=true;flowerInstances.instanceMatrix.needsUpdate=true;
      world.add(grassInstances,pebbleInstances,flowerInstances);
      // Small stones beside the main path make the town-hall approach feel hand-built.
      for(let i=0;i<12;i++){
        const side=i%2===0?-1:1,step=Math.floor(i/2);
        const pebble=new THREE.Mesh(new THREE.DodecahedronGeometry(.11+(step%3)*.035,0),materials.stoneDark);
        pebble.position.set(side*(1.15+(step%2)*.18),.045,1.1+step*.72);
        pebble.rotation.y=step*.9;pebble.scale.y=.45;world.add(pebble);
      }
      // Placement cells are handled by the HTML interaction layer; avoid a duplicate 3D grid.
      // Stone path leading to the town hall.
      for(let i=0;i<7;i++){const stone=new THREE.Mesh(new THREE.BoxGeometry(.8,.07,.55),materials.stone);stone.position.set((i-3)*.95,.035,3.6);stone.rotation.y=(i%2-.5)*.12;stone.receiveShadow=true;world.add(stone);}
      // Dense decorative forest ring. All foliage stays outside the 24 x 20 buildable board.
      function bush(x,z,s=1){
        const g=new THREE.Group();g.position.set(x,0,z);g.scale.setScalar(s);
        for(const [ox,oy,oz,r,m] of [[-.28,.38,0,.43,materials.leaf2],[.16,.42,.12,.48,materials.leaf],[.42,.3,-.12,.34,materials.leaf2]]){
          const leaf=new THREE.Mesh(new THREE.SphereGeometry(r,12,9),m);leaf.position.set(ox,oy,oz);leaf.scale.y=.82;leaf.castShadow=true;leaf.receiveShadow=true;g.add(leaf);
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

      // A small stylized village explorer gives the home base a living character.
      villageResident=new THREE.Group();
      const residentBody=new THREE.Mesh(new THREE.CapsuleGeometry(.28,.62,4,8),materials.plaster);
      residentBody.position.y=.78;residentBody.castShadow=true;villageResident.add(residentBody);
      const residentHead=new THREE.Mesh(new THREE.SphereGeometry(.25,14,12),mat(0xf0c49a));
      residentHead.position.set(0,1.34,.02);residentHead.castShadow=true;villageResident.add(residentHead);
      const residentHair=new THREE.Mesh(new THREE.SphereGeometry(.255,12,8),materials.wood);
      residentHair.scale.set(1,.48,1);residentHair.position.set(0,1.49,-.025);villageResident.add(residentHair);
      const residentScarf=new THREE.Mesh(new THREE.TorusGeometry(.23,.075,6,14),mat(0xc94e3d));
      residentScarf.position.y=1.08;residentScarf.rotation.x=Math.PI/2;villageResident.add(residentScarf);
      const residentPack=new THREE.Mesh(new THREE.BoxGeometry(.28,.4,.2),materials.wood);
      residentPack.position.set(0,.82,-.27);villageResident.add(residentPack);
      const armMat=mat(0xe4c58c);
      const leftArm=new THREE.Mesh(new THREE.CapsuleGeometry(.085,.42,3,6),armMat);
      leftArm.position.set(-.34,.86,0);leftArm.rotation.z=-.42;villageResident.add(leftArm);
      const rightArm=new THREE.Mesh(new THREE.CapsuleGeometry(.085,.42,3,6),armMat);
      rightArm.position.set(.34,.86,0);rightArm.rotation.z=.42;villageResident.add(rightArm);
      const legs=[];
      for(const sx of [-.13,.13]){
        const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.09,.32,3,6),materials.dark);
        leg.position.set(sx,.28,0);villageResident.add(leg);legs.push(leg);
      }
      const marker=new THREE.Mesh(new THREE.CircleGeometry(.48,24),new THREE.MeshBasicMaterial({color:0x27452a,transparent:true,opacity:.22,depthWrite:false}));
      marker.rotation.x=-Math.PI/2;marker.position.y=.025;villageResident.add(marker);
      villageResident.position.set(15.2,0,8.2);villageResident.rotation.y=-.55;
      villageResident.userData={leftArm,rightArm,legs,baseY:0};
      world.add(villageResident);
      syncBuildings();resize();
      const observer=new MutationObserver(syncBuildings);observer.observe(grid,{childList:true,subtree:true,attributes:true,attributeFilter:["data-grid-x","data-grid-y","data-training-types","data-camp-troops"]});
      resizeObserver=new ResizeObserver(resize);resizeObserver.observe(frame);
      setupMapGestures();
      const resumeIfActive=()=>{if(shouldRender()&&!raf){lastFrameAt=0;animate();}else if(!shouldRender()&&raf){cancelAnimationFrame(raf);raf=0;}};
      document.addEventListener("visibilitychange",resumeIfActive);
      if(villageScreen){screenObserver=new MutationObserver(resumeIfActive);screenObserver.observe(villageScreen,{attributes:true,attributeFilter:["class"]});}
      resumeIfActive();
    }catch(error){console.warn("CRASH BASH 3D scene unavailable",error);canvas.style.display="none";grid.querySelectorAll(".building-art").forEach(el=>el.style.opacity="1");}
  }
  function disposeBuildingObject(obj){
    obj.traverse(child=>{
      if(child.geometry)child.geometry.dispose();
      if(child.userData.ownedLevelBadge){
        child.material?.map?.dispose();
        child.material?.dispose();
      }
    });
  }
  function syncBuildings(){
    if(!world)return;
    let shadowSceneChanged=false;
    const nodes=[...grid.querySelectorAll(".building")],alive=new Set();
    nodes.forEach(node=>{
      const id=node.dataset.buildingId;if(!id)return;alive.add(id);
      const type=node.dataset.buildingType||"barracks",x=Number(node.dataset.gridX)||0,z=Number(node.dataset.gridY)||0,w=Number(node.dataset.gridW)||2,h=Number(node.dataset.gridH)||2,level=Number(node.dataset.buildingLevel)||1,selected=node.classList.contains("selected");
      const trainingTypes=type==="barracks"?(node.dataset.trainingTypes||"").split(",").filter(Boolean):[];
      const troopTypes=type==="armycamp"?(node.dataset.campTroops||"").split(",").filter(Boolean):[];
      const key=id+":"+type+":"+x+":"+z+":"+w+":"+h+":"+level+":"+trainingTypes.join(",")+":"+troopTypes.join(",");
      const old=objects.get(id);if(old?.userData.key===key){old.userData.selected=selected;if(old.userData.selectionRing)old.userData.selectionRing.visible=selected;return;}
      if(old){world.remove(old);disposeBuildingObject(old);}
      const obj=makeBuilding(type,w,h,level,trainingTypes,troopTypes);obj.position.set((x+w/2-12)*1.48,0,(z+h/2-10)*1.48);obj.userData.key=key;obj.userData.type=type;obj.userData.selected=selected;if(obj.userData.selectionRing)obj.userData.selectionRing.visible=selected;obj.userData.baseScale=obj.scale.x;if(!reducedMotion){obj.userData.spawnAt=performance.now();obj.scale.setScalar(obj.userData.baseScale*.12);}else{obj.userData.spawnAt=0;}world.add(obj);objects.set(id,obj);shadowSceneChanged=true;
    });
    for(const [id,obj] of objects){if(!alive.has(id)){world.remove(obj);disposeBuildingObject(obj);objects.delete(id);shadowSceneChanged=true;}}
    if(shadowSceneChanged&&renderer?.shadowMap.enabled)renderer.shadowMap.needsUpdate=true;
    animatedObjects=Array.from(objects.values()).filter(obj=>obj.userData.spawnAt||obj.userData.flag||obj.userData.orb||obj.userData.flame||obj.userData.campFlag||obj.userData.troopFigures||obj.userData.trainingFigures?.length||obj.userData.cannonBarrel||obj.userData.archerTarget||obj.userData.mortarTube||(obj.userData.selectionRing&&obj.userData.selected));
    // Keep DOM hit areas aligned whenever the building layer is rebuilt.
    updateGridOverlay();updateBuildingHitTargets();
  }
  // Reuse projection vectors: avoid allocating arrays and Vector3 objects while the camera moves.
  const overlayCorners=[
    new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()
  ];
  function updateGridOverlay(){
    if(!camera||!frame||!grid)return;
    camera.updateMatrixWorld(true);
    overlayCorners[0].set(-17.76,0,-14.8).project(camera);
    overlayCorners[1].set(17.76,0,-14.8).project(camera);
    overlayCorners[2].set(-17.76,0,14.8).project(camera);
    overlayCorners[3].set(17.76,0,14.8).project(camera);
    const w=frame.clientWidth||1,h=frame.clientHeight||1;
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(let n=0;n<4;n++){
      const p=overlayCorners[n],x=(p.x*.5+.5)*w,y=(-.5*p.y+.5)*h;
      if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
    }
    grid.style.setProperty("left",left+"px","important");
    grid.style.setProperty("top",top+"px","important");
    grid.style.setProperty("width",(right-left)+"px","important");
    grid.style.setProperty("height",(bottom-top)+"px","important");
    grid.style.setProperty("right","auto","important");
    grid.style.setProperty("bottom","auto","important");
  }
  function resize(){
    if(!renderer||!frame)return;
    const w=Math.max(1,frame.clientWidth),h=Math.max(1,frame.clientHeight),aspect=w/h;
    if(w!==renderWidth||h!==renderHeight){renderer.setSize(w,h,false);renderWidth=w;renderHeight=h;}
    if(Math.abs(aspect-lastAspect)>.001){
      const frustumH=aspect>1.3?27.5:30,frustumW=frustumH*aspect;
      camera.left=-frustumW/2;camera.right=frustumW/2;camera.top=frustumH/2;camera.bottom=-frustumH/2;
      lastAspect=aspect;
    }
    camera.zoom=smoothZoom;camera.updateProjectionMatrix();updateGridOverlay();updateBuildingHitTargets();
  }

  function applyView(){
    if(!camera)return;
    camera.zoom=smoothZoom;camera.updateProjectionMatrix();
    camera.position.set(smoothPan.x,24,smoothPan.z+13);
    camera.lookAt(smoothPan.x,0,smoothPan.z);camera.updateMatrixWorld(true);
  }
  function zoomAt(next){
    view.zoom=Math.max(.82,Math.min(2.6,next));
    document.body.classList.toggle("map-zoomed",view.zoom>=1.35);
    applyView();
  }
  function setupMapGestures(){
    frame.style.touchAction="none";
    const ignored=el=>!!el.closest(".village-quick-actions,.building");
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
      view.x+=velocityX;view.z+=velocityZ;clampView();
      smoothPan.x=view.x;smoothPan.z=view.z;applyView();
      velocityX*=.90;velocityZ*=.90;
      inertiaFrame=requestAnimationFrame(runInertia);
    };
    const panBy=(fromX,fromY,toX,toY)=>{
      const from=screenToGround(fromX,fromY),to=screenToGround(toX,toY);
      if(from&&to){view.x+=from.x-to.x;view.z+=from.z-to.z;}
      clampView();smoothPan.x=view.x;smoothPan.z=view.z;applyView();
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
        const anchor=screenToGround(pinchStart.midX,pinchStart.midY);
        if(pinchStart.distance>0){
          zoomAt(pinchStart.zoom*d/pinchStart.distance);
          smoothZoom=view.zoom;camera.zoom=smoothZoom;camera.updateProjectionMatrix();
        }
        const under=screenToGround(midX,midY);
        if(anchor&&under){view.x+=anchor.x-under.x;view.z+=anchor.z-under.z;}
        document.body.classList.toggle("map-zoomed",view.zoom>=1.35);
        pinchStart.distance=d;pinchStart.zoom=view.zoom;pinchStart.midX=midX;pinchStart.midY=midY;
        clampView();smoothPan.x=view.x;smoothPan.z=view.z;applyView();suppressNextClick=true;e.preventDefault();return;
      }
      if(panStart&&pointers.size===1){
        const dx=e.clientX-panStart.x,dy=e.clientY-panStart.y;
        if(Math.hypot(dx,dy)>7)panStart.moved=true;
        if(panStart.moved){
          const worldFrom=screenToGround(previous.x,previous.y),worldTo=screenToGround(e.clientX,e.clientY);
          panBy(previous.x,previous.y,e.clientX,e.clientY);
          const now=Date.now(),dt=Math.max(8,now-lastMoveTime);
          if(worldFrom&&worldTo){velocityX=(worldFrom.x-worldTo.x)*16/dt;velocityZ=(worldFrom.z-worldTo.z)*16/dt;}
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

  let lastOverlayX=NaN,lastOverlayZ=NaN,lastOverlayZoom=NaN;
  function shouldRender(){return !!renderer&&!document.hidden&&(!villageScreen||villageScreen.classList.contains("active"))&&frame.getClientRects().length>0;}
  function updateCamera(){
    const previousX=smoothPan.x,previousZ=smoothPan.z,previousZoom=smoothZoom;
    smoothPan.x+=(view.x-smoothPan.x)*.22;smoothPan.z+=(view.z-smoothPan.z)*.22;
    const nextZoom=smoothZoom+(view.zoom-smoothZoom)*.2;
    if(Math.abs(nextZoom-smoothZoom)>.0005){smoothZoom=nextZoom;camera.zoom=smoothZoom;camera.updateProjectionMatrix();}
    camera.position.set(smoothPan.x,24,smoothPan.z+13);camera.lookAt(smoothPan.x,0,smoothPan.z);camera.updateMatrixWorld(true);
    // Keep the HTML map and invisible building buttons aligned with every camera movement.
    if(Math.abs(smoothPan.x-previousX)+Math.abs(smoothPan.z-previousZ)+Math.abs(smoothZoom-previousZoom)>.00001){
      updateGridOverlay();
      updateBuildingHitTargets();
    }
  }
  let lastLevelBadgeZoomState=null;
  const hitCorners=[new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3(),new THREE.Vector3()];
  function updateBuildingHitTargets(){
    if(!camera||!grid||!frame)return;
    // Building hit areas are always projected from the 3D world, including in the editor.
    grid.style.transform="none";
    const gridRect=grid.getBoundingClientRect(),frameRect=frame.getBoundingClientRect();
    grid.dataset.projectedHitTargets="1";
    for(const btn of grid.querySelectorAll(".building")){
      const obj=objects.get(btn.dataset.buildingId);if(!obj)continue;
      const halfW=(Number(btn.dataset.gridW)||1)*1.48/2,halfD=(Number(btn.dataset.gridH)||1)*1.48/2;
      const cx=obj.position.x,cz=obj.position.z;
      hitCorners[0].set(cx-halfW,.08,cz-halfD).project(camera);
      hitCorners[1].set(cx+halfW,.08,cz-halfD).project(camera);
      hitCorners[2].set(cx-halfW,.08,cz+halfD).project(camera);
      hitCorners[3].set(cx+halfW,.08,cz+halfD).project(camera);
      let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      const screenCorners=[];
      for(const p of hitCorners){
        const sx=frameRect.width*(p.x+1)/2+frameRect.left;
        const sy=frameRect.height*(1-p.y)/2+frameRect.top;
        screenCorners.push({x:sx,y:sy});
        minX=Math.min(minX,sx);maxX=Math.max(maxX,sx);minY=Math.min(minY,sy);maxY=Math.max(maxY,sy);
      }
      const bw=Math.max(24,maxX-minX),bh=Math.max(24,maxY-minY);
      const polygon=[screenCorners[0],screenCorners[1],screenCorners[3],screenCorners[2]]
        .map(p=>(((p.x-minX)/bw)*100).toFixed(2)+"% "+(((p.y-minY)/bh)*100).toFixed(2)+"%").join(",");
      btn.style.position="absolute";btn.style.gridColumn="auto";btn.style.gridRow="auto";
      btn.style.left=(minX-gridRect.left)+"px";btn.style.top=(minY-gridRect.top)+"px";
      btn.style.width=bw+"px";btn.style.height=bh+"px";btn.style.clipPath="polygon("+polygon+")";
    }
  }
  const interactionRaycaster=new THREE.Raycaster();
  const groundPlane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
  const groundHit=new THREE.Vector3();
  function screenToGround(clientX,clientY){
    if(!camera||!frame)return null;
    const r=frame.getBoundingClientRect();
    const ndc=new THREE.Vector2(((clientX-r.left)/r.width)*2-1,-((clientY-r.top)/r.height)*2+1);
    camera.updateMatrixWorld(true);
    interactionRaycaster.setFromCamera(ndc,camera);
    if(!interactionRaycaster.ray.intersectPlane(groundPlane,groundHit))return null;
    return {x:groundHit.x,z:groundHit.z};
  }
  function screenToCell(clientX,clientY){
    const point=screenToGround(clientX,clientY);if(!point)return null;
    const x=Math.floor(point.x/1.48+12),y=Math.floor(point.z/1.48+10);
    if(x<0||y<0||x>=24||y>=20)return null;
    return {x,y};
  }
  function previewBuildingPosition(id,x,y){
    const obj=objects.get(String(id)),btn=grid.querySelector('[data-building-id="'+String(id)+'"]');
    if(!obj||!btn)return;
    const w=Number(btn.dataset.gridW)||1,h=Number(btn.dataset.gridH)||1;
    obj.position.set((x+w/2-12)*1.48,0,(y+h/2-10)*1.48);
    updateBuildingHitTargets();
  }
  function projectCellRect(x,y,w=1,h=1){
    if(!camera||!frame||!grid)return null;
    const fr=frame.getBoundingClientRect(),gr=grid.getBoundingClientRect();
    const corners=[
      new THREE.Vector3((x-12)*1.48,.04,(y-10)*1.48),
      new THREE.Vector3((x+w-12)*1.48,.04,(y-10)*1.48),
      new THREE.Vector3((x-12)*1.48,.04,(y+h-10)*1.48),
      new THREE.Vector3((x+w-12)*1.48,.04,(y+h-10)*1.48)
    ];
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(const p of corners){
      p.project(camera);
      const sx=fr.left+(p.x+1)*fr.width/2,sy=fr.top+(1-p.y)*fr.height/2;
      left=Math.min(left,sx);right=Math.max(right,sx);top=Math.min(top,sy);bottom=Math.max(bottom,sy);
    }
    return {left:left-gr.left,top:top-gr.top,width:right-left,height:bottom-top};
  }
  window.CRASHBASH_VILLAGE={
    screenToGround,
    screenToCell,
    projectCellRect,
    previewBuildingPosition,
    refreshHitTargets:()=>{updateGridOverlay();updateBuildingHitTargets();}
  };
  function updateAmbientAnimations(t,now){
    if(villageResident&&!reducedMotion){
      const d=villageResident.userData,step=Math.sin(t*2.1);
      villageResident.position.y=.025+Math.abs(Math.sin(t*2.1))*.035;
      d.leftArm.rotation.z=-.42+step*.12;d.rightArm.rotation.z=.42-step*.12;
      d.legs[0].rotation.x=step*.08;d.legs[1].rotation.x=-step*.08;
      villageResident.rotation.y=-.55+Math.sin(t*.32)*.09;
    }
    if(!reducedMotion){for(let i=0;i<windObjects.length;i++){const tree=windObjects[i];tree.rotation.z=Math.sin(t*.72+tree.userData.windPhase)*tree.userData.windStrength;}}
    const showLevels=view.zoom>=1.35;
    if(showLevels!==lastLevelBadgeZoomState){
      lastLevelBadgeZoomState=showLevels;
      for(const obj of objects.values()){
        const badge=obj.userData.levelBadge,visible=showLevels||!!obj.userData.selected;
        if(badge&&badge.visible!==visible)badge.visible=visible;
      }
    }
    for(let i=0;i<animatedObjects.length;i++){
      const obj=animatedObjects[i],data=obj.userData;
      if(data.spawnAt){const p=Math.min(1,(now-data.spawnAt)/480);const q=p-1;const bounce=1+2.35*q*q*q+1.35*q*q;obj.scale.setScalar(data.baseScale*(.12+.88*bounce));if(p>=1){obj.scale.setScalar(data.baseScale);data.spawnAt=0;}}
      if(!reducedMotion){
        if(data.flag)data.flag.rotation.z=Math.sin(t*1.8)*.08;
        if(data.orb)data.orb.position.y=1.95+Math.sin(t*2.2)*.09;
        if(data.campFlag)data.campFlag.rotation.z=Math.sin(t*1.6+obj.position.x)*.055;
        if(data.troopFigures)for(let n=0;n<data.troopFigures.length;n++){
          const soldier=data.troopFigures[n],walk=soldier.userData.walk,phase=t*walk.speed+walk.phase;
          const dx=Math.cos(phase)*1.38*walk.speed,dz=-Math.sin(phase*.82)*1.18*.82*walk.speed;
          soldier.position.x=Math.sin(phase)*1.38;soldier.position.z=Math.cos(phase*.82)*1.18;
          soldier.position.y=.018+Math.abs(Math.sin(phase*5))*.025;soldier.rotation.y=Math.atan2(dx,dz);
          for(let limb=0;limb<walk.legs.length;limb++)walk.legs[limb].rotation.x=Math.sin(phase*5+limb*Math.PI)*.34;
          for(let limb=0;limb<walk.arms.length;limb++)walk.arms[limb].rotation.x=Math.sin(phase*5+limb*Math.PI+Math.PI)*.22;
        }
        if(data.trainingFigures)for(let n=0;n<data.trainingFigures.length;n++)data.trainingFigures[n].position.y=.04+Math.abs(Math.sin(t*2.1+n*.9))*.035;
        if(data.flame){const pulse=1+Math.sin(t*9+obj.position.x)*.13;data.flame.scale.set(pulse,1+Math.sin(t*12)*.18,pulse);data.flame.rotation.y=t*1.7;}
        if(data.cannonBarrel)data.cannonBarrel.rotation.x=Math.PI/2.8+Math.sin(t*1.25+obj.position.x)*.012;
        if(data.archerTarget)data.archerTarget.rotation.z=Math.sin(t*.9+obj.position.z)*.12;
        if(data.mortarTube)data.mortarTube.rotation.x=-.48+Math.sin(t*.8+obj.position.x)*.009;
      }
      if(data.selectionRing&&data.selected)data.selectionRing.material.opacity=.68+Math.sin(t*2.6)*.14;
    }
  }
  function animate(now=0){
    raf=0;if(!shouldRender())return;
    raf=requestAnimationFrame(animate);
    if(now-lastFrameAt<frameInterval)return;
    lastFrameAt=now;const t=clock.getElapsedTime();
    updateCamera();
    if(Math.abs(smoothPan.x-lastOverlayX)>.012||Math.abs(smoothPan.z-lastOverlayZ)>.012||Math.abs(smoothZoom-lastOverlayZoom)>.002){
      // Update the overlay bounds first, then calculate hit areas against its new rectangle.
      updateGridOverlay();updateBuildingHitTargets();
      lastOverlayX=smoothPan.x;lastOverlayZ=smoothPan.z;lastOverlayZoom=smoothZoom;
    }
    updateAmbientAnimations(t,now);
    renderer.render(scene,camera);
  }
  init();
}).catch(() => {
  document.body.classList.add("village-3d-fallback");
  const canvas=document.getElementById("village3d");if(canvas)canvas.style.display="none";
  const grid=document.getElementById("villageGrid");
  if(grid){
    grid.style.left="";grid.style.top="";grid.style.width="";grid.style.height="";grid.style.right="";grid.style.bottom="";
    delete grid.dataset.projectedHitTargets;
    grid.querySelectorAll(".building").forEach(btn=>{
      btn.style.position="";btn.style.left="";btn.style.top="";btn.style.width="";btn.style.height="";btn.style.clipPath="";
      btn.style.gridColumn=(Number(btn.dataset.gridX)+1)+" / span "+(Number(btn.dataset.gridW)||1);
      btn.style.gridRow=(Number(btn.dataset.gridY)+1)+" / span "+(Number(btn.dataset.gridH)||1);
    });
  }
  document.querySelectorAll(".building-art").forEach(el=>el.style.opacity="1");
  console.warn("CRASH BASH 3D engine could not be loaded; using illustrated fallback.");
});