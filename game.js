(() => {
  const $ = (id) => document.getElementById(id);
  const defaults = {
    gold:500, elixir:500, gems:50, trophies:0, level:1, builders:1,
    buildings:[
      {id:1,type:"townhall",name:"Ратуша",icon:"🏰",level:1,x:2,y:1,desc:"Сердце деревни"},
      {id:2,type:"goldmine",name:"Золотая шахта",icon:"⛏️",level:1,x:0,y:0,desc:"Добывает золото"},
      {id:3,type:"elixir",name:"Сборщик эликсира",icon:"🧪",level:1,x:4,y:0,desc:"Добывает эликсир"},
      {id:4,type:"barracks",name:"Казарма",icon:"🛖",level:1,x:1,y:2,desc:"Обучает войска"},
      {id:5,type:"cannon",name:"Пушка",icon:"💣",level:1,x:3,y:2,desc:"Защищает деревню"},
      {id:6,type:"goldstorage",name:"Хранилище золота",icon:"🪙",level:1,x:0,y:3,desc:"Хранит золото"},
      {id:7,type:"elixirstorage",name:"Хранилище эликсира",icon:"🛢️",level:1,x:4,y:3,desc:"Хранит эликсир"},
      {id:8,type:"armycamp",name:"Армейский лагерь",icon:"⛺",level:1,x:8,y:2,desc:"Размещает и собирает обученные войска"}
    ],
    selected:1, trained:0, queue:[], tasks:{build:false,train:false,battle:false}, shieldUntil:0,
    playerName:"Исследователь",settings:{haptics:true,confirmDelete:true,compactEffects:true},inbox:[],troopRoster:{fighter:0,archer:0,giant:0}
  };
  let state;
  try { state = Object.assign({}, defaults, JSON.parse(localStorage.getItem("crashbash-save") || "{}")); } catch { state = structuredClone(defaults); }
  if (!Array.isArray(state.buildings) || !state.buildings.length) state.buildings = defaults.buildings;
  // Migration: every village starts with one real army camp; preserve all existing player buildings.
  if (!state.buildings.some(building => building.type === "armycamp")) {
    const nextBuildingId = state.buildings.reduce((max, building) => Math.max(max, Number(building.id) || 0), 0) + 1;
    state.buildings.push({id:nextBuildingId,type:"armycamp",name:"Армейский лагерь",icon:"⛺",level:1,x:8,y:2,desc:"Размещает и собирает обученные войска"});
  }
  state.playerName=String(state.playerName||"Исследователь").slice(0,16);
  state.settings=Object.assign({},defaults.settings,state.settings||{});
  if(!Array.isArray(state.inbox))state.inbox=[];
  state.troopRoster=Object.assign({fighter:0,archer:0,giant:0},state.troopRoster||{});
  state.queue=Array.isArray(state.queue)?state.queue.map(unit=>Object.assign({type:"fighter",startedAt:(Number(unit.doneAt)||Date.now())-10000,duration:10000},unit)):[];
  document.body.classList.toggle("reduced-effects",!!state.settings.compactEffects);
  let pendingBuild=null, buildMode=false;
  let toastTimeout = null;
  const MAP_WIDTH=24, MAP_HEIGHT=20;
  let editMode=false, draggedBuilding=null, suppressBuildingClick=false;
  let pressToMove=null, moveLongPressTimer=null;
  let hasBuildingSelection=false;
  let editSnapshot=null, editUndo=[];
  let multiSelectMode=false;
  const selectedBuildingIds=new Set();

  const catalog = [
    {type:"goldmine",name:"Золотая шахта",icon:"⛏️",cost:150,currency:"gold",desc:"Добывает золото",th:1,limit:3},
    {type:"elixir",name:"Сборщик эликсира",icon:"🧪",cost:150,currency:"gold",desc:"Добывает эликсир",th:1,limit:3},
    {type:"barracks",name:"Казарма",icon:"🛖",cost:200,currency:"gold",desc:"Обучает войска",th:1,limit:1},
    {type:"cannon",name:"Пушка",icon:"💣",cost:250,currency:"gold",desc:"Защищает деревню",th:1,limit:2},
    {type:"goldstorage",name:"Хранилище золота",icon:"🪙",cost:200,currency:"elixir",desc:"Хранит золото",th:1,limit:1},
    {type:"elixirstorage",name:"Хранилище эликсира",icon:"🛢️",cost:200,currency:"gold",desc:"Хранит эликсир",th:1,limit:1},
    {type:"wall",name:"Стена",icon:"🧱",cost:50,currency:"gold",desc:"Укрепляет оборону",th:1,limit:100},
    {type:"archertower",name:"Башня лучниц",icon:"🏹",cost:450,currency:"gold",desc:"Дальняя оборона",th:2,limit:2},
    {type:"armycamp",name:"Армейский лагерь",icon:"⛺",cost:500,currency:"elixir",desc:"Размещает обученные войска · вместимость 20",th:1,limit:1},
    {type:"mortar",name:"Мортира",icon:"🎯",cost:800,currency:"gold",desc:"Мощная оборона по площади",th:3,limit:1}
  ];
  let cloudSaveTimer = null, telegramInitData = "", telegramAuthReady = false;
  const saveLocal = () => { try { localStorage.setItem("crashbash-save", JSON.stringify(state)); } catch {} };
  const save = () => {
    saveLocal();
    if (!telegramAuthReady || !telegramInitData) return;
    if (cloudSaveTimer === null) {
      cloudSaveTimer = setTimeout(() => {
        cloudSaveTimer = null;
        saveVillageToServer();
      }, 2500);
    }
  };
  const money = n => Math.floor(n).toLocaleString("ru-RU");
  const costFor = b => Math.round(100 * Math.pow(1.65, Math.max(0,(b.level||1)-1)));
  function toast(message) {
    $("toast").textContent = message; $("toast").classList.add("show");
    clearTimeout(toastTimeout); toastTimeout = setTimeout(() => $("toast").classList.remove("show"), 1900);
  }
  function renderResources() {
    $("gold").textContent=money(state.gold); $("elixir").textContent=money(state.elixir);
    $("gems").textContent=money(state.gems); $("playerLevel").textContent=state.level;
    const busyBuilders=state.buildings.filter(b=>b.upgradeFinishesAt&&Date.parse(b.upgradeFinishesAt)>Date.now()).length;
    const builderText=Math.max(0,1-busyBuilders)+"/1";
    const legacyBuilders=$("builders");if(legacyBuilders)legacyBuilders.textContent=builderText; const trophyCount=$("trophies");if(trophyCount)trophyCount.textContent=state.trophies;
    const setText=(id,value)=>{const el=$(id);if(el)el.textContent=value;};
    setText("villageBuilders",builderText);
    const shieldText=state.shieldUntil>Date.now()?Math.ceil((state.shieldUntil-Date.now())/3600000)+" ч.":"Нет щита";
    setText("villageShield",shieldText);
    setText("villagePlayerLevel",state.level);setText("villageTrophies",money(state.trophies));
    const playerName=document.querySelector(".village-player-card .player-meta>b");if(playerName)playerName.textContent=state.playerName;
    setText("hudGold",money(state.gold));setText("hudElixir",money(state.elixir));setText("hudGems",money(state.gems));
    const legacyShield=$("shield");if(legacyShield)legacyShield.textContent=state.shieldUntil>Date.now() ? Math.ceil((state.shieldUntil-Date.now())/3600000)+" ч." : "Нет";
  }
  const FOOTPRINTS = {townhall:[4,4],goldmine:[3,3],elixir:[3,3],barracks:[3,3],cannon:[3,3],goldstorage:[3,3],elixirstorage:[3,3],wall:[1,1],archertower:[3,3],mortar:[3,3],armycamp:[4,4]};
  const footprint = (b) => FOOTPRINTS[b.type] || [2,2];
  function villageCellAt(clientX,clientY){
    const api=window.CRASHBASH_VILLAGE;
    if(api?.screenToCell)return api.screenToCell(clientX,clientY);
    const grid=$("villageGrid");if(!grid)return null;
    const rect=grid.getBoundingClientRect();
    const x=Math.floor((clientX-rect.left)/(rect.width/MAP_WIDTH));
    const y=Math.floor((clientY-rect.top)/(rect.height/MAP_HEIGHT));
    return x>=0&&y>=0&&x<MAP_WIDTH&&y<MAP_HEIGHT?{x,y}:null;
  }
  function fitsBuilding(x,y,w,h,ignoreId=null){
    if(x<0||y<0||x+w>MAP_WIDTH||y+h>MAP_HEIGHT)return false;
    return !state.buildings.some(other=>{
      if(ignoreId!==null&&String(other.id)===String(ignoreId))return false;
      const [ow,oh]=footprint(other),ox=Number(other.x)||0,oy=Number(other.y)||0;
      return x<ox+ow&&x+w>ox&&y<oy+oh&&y+h>oy;
    });
  }
  function normalizeBuildingLayout(){
    let changed=false;
    state.buildings.forEach((b,index)=>{
      const [w,h]=footprint(b),x=Math.max(0,Number(b.x)||0),y=Math.max(0,Number(b.y)||0);
      const prior=state.buildings.slice(0,index);
      const overlaps=prior.some(o=>{const [ow,oh]=footprint(o),ox=Number(o.x)||0,oy=Number(o.y)||0;return x<ox+ow&&x+w>ox&&y<oy+oh&&y+h>oy;});
      if(!overlaps&&fitsBuilding(x,y,w,h,b.id))return;
      outer: for(let yy=0;yy<=MAP_HEIGHT-h;yy++)for(let xx=0;xx<=MAP_WIDTH-w;xx++){
        if(fitsBuilding(xx,yy,w,h,b.id)){if(b.x!==xx||b.y!==yy)changed=true;b.x=xx;b.y=yy;break outer;}
      }
    });
    if(changed)save();
    return changed;
  }
  function wallConnections(building){
    const x=Number(building.x),y=Number(building.y);
    return {
      north:state.buildings.some(v=>v.type==="wall"&&Number(v.x)===x&&Number(v.y)===y-1),
      east:state.buildings.some(v=>v.type==="wall"&&Number(v.x)===x+1&&Number(v.y)===y),
      south:state.buildings.some(v=>v.type==="wall"&&Number(v.x)===x&&Number(v.y)===y+1),
      west:state.buildings.some(v=>v.type==="wall"&&Number(v.x)===x-1&&Number(v.y)===y)
    };
  }
  function wallArtwork(building){
    const n=wallConnections(building);
    const arm=(show,path)=>show?'<path d="'+path+'" fill="#aaa58f" stroke="#514d42" stroke-width="3"/><path d="'+path+'" fill="none" stroke="#e5dfc8" stroke-width="2" opacity=".8"/>':'';
    return '<svg viewBox="0 0 120 100" aria-hidden="true"><ellipse cx="60" cy="82" rx="38" ry="7" fill="#152516" opacity=".3"/>'+
      arm(n.north,'M47 48 60 41 73 48 60 55Z')+
      arm(n.east,'M60 55 73 48 88 56 75 64Z')+
      arm(n.south,'M47 62 60 69 73 62 60 55Z')+
      arm(n.west,'M32 56 47 48 60 55 45 63Z')+
      '<path d="M43 49 60 40 77 49 60 59Z" fill="#d6d1bc" stroke="#514d42" stroke-width="3"/><path d="M43 49v14l17 10V59Z" fill="#999582" stroke="#514d42" stroke-width="3"/><path d="M60 59v14l17-10V49Z" fill="#666557" stroke="#514d42" stroke-width="3"/><path d="m49 49 11-6 11 6-11 6Z" fill="#eee8d5"/><path d="M51 56v5m8-1v6m8-11v5" stroke="#f4edda" stroke-width="2"/></svg>';
  }
  function buildingArtwork(type){
    const colors={
      townhall:["#d9b36f","#b77b45","#8e4d32","#b84635"],
      archertower:["#c5b18a","#96794d","#624a32","#9b6b43"],mortar:["#aab4b6","#69777b","#3f4a50","#58666b"],armycamp:["#d8b27b","#a77a4e","#704a30","#a85d36"],
      goldmine:["#c5a06a","#98704b","#68482f","#9a713d"],
      elixir:["#d0a4e8","#8e60b8","#604080","#8753bd"],
      barracks:["#d8b27b","#a77a4e","#704a30","#a85d36"],
      cannon:["#aab4b6","#69777b","#3f4a50","#58666b"],
      goldstorage:["#e3c16c","#b28a3f","#75552b","#bd8d37"],
      elixirstorage:["#d7a2ed","#a45cc7","#663c84","#9851b9"],
      wall:["#d6d1bc","#999582","#666557","#a49e88"]
    };
    const c=colors[type]||colors.barracks;
    const ground='<ellipse cx="60" cy="91" rx="49" ry="7" fill="#152516" opacity=".35"/><path d="M8 68 60 40 112 68 60 96Z" fill="#5a7540" stroke="#30472d" stroke-width="2"/><path d="M8 68 60 96v-8L8 60Z" fill="#3c5934"/><path d="M60 96 112 68v-8L60 88Z" fill="#29462e"/><path d="M13 65 60 43 107 65 60 89Z" fill="#8da95b"/>';
    const plinth='<path d="M17 63 60 41 103 63 60 85Z" fill="#d0b77e" stroke="#594d38" stroke-width="3"/><path d="M17 63v9l43 23v-10Z" fill="#8c7957" stroke="#594d38" stroke-width="2"/><path d="M60 85v10l43-23v-9Z" fill="#6d6048" stroke="#594d38" stroke-width="2"/>';
    if(type==="wall") return wallArtwork({x:0,y:0});
    if(type==="cannon") return '<svg viewBox="0 0 120 100" aria-hidden="true">'+ground+plinth+'<path d="M35 57 60 44 85 57 60 71Z" fill="#69777b" stroke="#303b40" stroke-width="3"/><path d="M39 54 62 42 86 53 63 66Z" fill="#aeb9b8"/><path d="M53 49 69 40 96 23 105 33 77 57Z" fill="#536168" stroke="#27343a" stroke-width="4"/><path d="M91 24 103 17 111 27 99 35Z" fill="#202c32"/><path d="M52 48 69 39 76 43 60 53Z" fill="#d6e0d9"/><circle cx="60" cy="62" r="10" fill="#4a585d" stroke="#29373c" stroke-width="3"/><circle cx="60" cy="62" r="4" fill="#aeb8b6"/></svg>';
    const body='<path d="M28 48 60 31 92 48v27L60 92 28 75Z" fill="'+c[1]+'" stroke="#60472f" stroke-width="3"/><path d="M28 48 60 65v27L28 75Z" fill="'+c[2]+'" stroke="#60472f" stroke-width="2"/><path d="M60 65 92 48v27L60 92Z" fill="'+c[1]+'" stroke="#60472f" stroke-width="2"/><path d="M33 48 60 34 87 48 60 62Z" fill="'+c[0]+'"/>';
    const roof='<path d="M20 43 60 12 100 43 60 64Z" fill="'+c[3]+'" stroke="#623a2b" stroke-width="3"/><path d="M20 43 60 64v-8L20 35Z" fill="#733d30"/><path d="M60 64 100 43v-8L60 56Z" fill="#572e2b"/><path d="M60 12 100 43 60 56Z" fill="'+c[3]+'" opacity=".65"/><path d="M28 41 60 18 92 41" fill="none" stroke="#f4d49a" stroke-width="2" opacity=".7"/>';
    if(type==="townhall") return '<svg viewBox="0 0 120 100" aria-hidden="true">'+ground+plinth+body+'<path d="M34 46V23l14-10 14 10v27" fill="'+c[0]+'" stroke="#69472e" stroke-width="3"/><path d="M32 24 48 5 64 24Z" fill="#a83c31" stroke="#62352d" stroke-width="3"/><path d="M65 48V23l14-10 14 10v25" fill="'+c[0]+'" stroke="#69472e" stroke-width="3"/><path d="M63 24 79 5 95 24Z" fill="#a83c31" stroke="#62352d" stroke-width="3"/><path d="M48 75V55q12-19 24 0v30Z" fill="#4b3027" stroke="#e0bd7d" stroke-width="3"/><path d="M55 57h10v28H55Z" fill="#9d6940"/><path d="M45 39h9v10h-9zm23 0h9v10h-9z" fill="#9ed8e8" stroke="#6b4c32" stroke-width="2"/><path d="M59 12V1h3v11" stroke="#f5d77e" stroke-width="3"/></svg>';
    if(type==="barracks"||type==="goldmine"||type==="elixir") return '<svg viewBox="0 0 120 100" aria-hidden="true">'+ground+plinth+body+roof+'<path d="M49 85V63q11-17 22 0v22Z" fill="#493127" stroke="#d4b17a" stroke-width="2"/><path d="M37 55h10v12H37zM73 55h10v12H73z" fill="#a7d8df" stroke="#684b31" stroke-width="2"/>'+(type==="goldmine"?'<path d="M85 19 96 7 101 21 91 28Z" fill="#eac15e" stroke="#835d2b" stroke-width="2"/><path d="M87 31 104 14" stroke="#76502a" stroke-width="4"/>':type==="elixir"?'<path d="M89 14q-15 17 0 24q15-7 0-24Z" fill="#9af0e1" stroke="#4d9d9a" stroke-width="2"/><circle cx="89" cy="25" r="3" fill="#fff"/>':'<path d="M52 19 60 13 68 19" fill="none" stroke="#f4d79a" stroke-width="3"/>')+'</svg>';
    const barrel=type==="elixirstorage";
    return '<svg viewBox="0 0 120 100" aria-hidden="true">'+ground+plinth+'<path d="M37 42q23-16 46 0v33L60 91 37 75Z" fill="'+c[1]+'" stroke="#563c32" stroke-width="3"/><path d="M37 42v33L60 91V58Z" fill="'+c[2]+'"/><path d="M60 58 83 42v33L60 91Z" fill="'+c[1]+'"/><ellipse cx="60" cy="42" rx="23" ry="10" fill="'+c[0]+'" stroke="#563c32" stroke-width="3"/><path d="M38 52q22 13 44 0M38 68q22 13 44 0" fill="none" stroke="'+(barrel?"#e9c2ff":"#f5d88b")+'" stroke-width="4"/><path d="M50 38h20" stroke="#fff4d0" stroke-width="3"/><path d="M44 32 60 25 76 32" fill="none" stroke="#fff1cb" stroke-width="2"/></svg>';
  }

  function editorSnapshot(){
    return JSON.parse(JSON.stringify({buildings:state.buildings,gold:state.gold,elixir:state.elixir,selected:state.selected}));
  }
  function pushEditorUndo(){
    if(!editMode)return;
    editUndo.push(editorSnapshot());
    if(editUndo.length>30)editUndo.shift();
    updateEditorToolbar();
  }
  function restoreEditorSnapshot(snapshot){
    if(!snapshot)return;
    state.buildings=JSON.parse(JSON.stringify(snapshot.buildings));
    state.gold=snapshot.gold;state.elixir=snapshot.elixir;state.selected=snapshot.selected;
    selectedBuildingIds.clear();
    renderAll();
  }
  function ensureEditorToolbar(){
    let bar=$("editorToolbar");
    if(bar)return bar;
    const frame=$("villageGrid")?.closest(".village-frame");
    if(!frame)return null;
    bar=document.createElement("div");bar.id="editorToolbar";bar.className="editor-toolbar";
    bar.innerHTML='<div class="editor-toolbar-title">✥ РЕДАКТОР ДЕРЕВНИ</div><div class="editor-toolbar-actions"><button type="button" data-editor="undo">↶ ОТМЕНИТЬ</button><button type="button" data-editor="multi">☷ ВЫБРАТЬ НЕСКОЛЬКО</button><button type="button" data-editor="cancel">✕ ОТМЕНИТЬ ВСЁ</button><button type="button" data-editor="save">✓ СОХРАНИТЬ</button></div>';
    bar.addEventListener("click",event=>{
      const button=event.target.closest("[data-editor]");if(!button)return;
      const action=button.dataset.editor;
      if(action==="undo"){
        const previous=editUndo.pop();if(previous){restoreEditorSnapshot(previous);toast("Последнее действие отменено");}else toast("Пока нечего отменять");
        updateEditorToolbar();
      }else if(action==="multi"){
        multiSelectMode=!multiSelectMode;
        button.classList.toggle("active",multiSelectMode);
        button.textContent=multiSelectMode?"☷ ВЫБОР ВКЛЮЧЁН":"☷ ВЫБРАТЬ НЕСКОЛЬКО";
        toast(multiSelectMode?"Нажимай на здания, чтобы добавить или убрать их из группы":"Выбор группы завершён");
      }else if(action==="cancel"){
        if(editSnapshot)restoreEditorSnapshot(editSnapshot);
        editSnapshot=null;editUndo=[];pendingBuild=null;selectedBuildingIds.clear();
        setEditMode(false,false);toast("Изменения расстановки отменены");
      }else if(action==="save"){
        setEditMode(false,true);toast("Расстановка сохранена");
      }
    });
    frame.appendChild(bar);return bar;
  }
  function updateEditorToolbar(){
    const bar=$("editorToolbar");if(!bar)return;
    const undo=bar.querySelector('[data-editor="undo"]');
    if(undo)undo.disabled=!editUndo.length;
    bar.classList.toggle("multi-active",multiSelectMode);
  }
  function setEditMode(active,commit=true){
    const entering=!!active;
    if(entering&&!editMode){buildMode=false;pendingBuild=null;document.body.classList.remove("shop-open");editSnapshot=editorSnapshot();editUndo=[];selectedBuildingIds.clear();multiSelectMode=false;}
    if(!entering&&editMode&&commit){save();editSnapshot=null;editUndo=[];}
    editMode=entering;
    document.body.classList.toggle("edit-mode",editMode);
    const button=document.querySelector('[data-quick="edit"]');
    if(button){button.querySelector("b").textContent=editMode?"ГОТОВО":"РАССТАНОВКА";button.setAttribute("aria-label",editMode?"Завершить расстановку":"Редактировать деревню");}
    const buildingPanel=$("selectedPanel");
    if(editMode){
      hasBuildingSelection=false;pendingBuild=null;
      buildingPanel?.classList.remove("is-visible");
      buildingPanel?.style.setProperty("display","none","important");
      ensureEditorToolbar()?.classList.add("visible");
    }else{
      pendingBuild=null;selectedBuildingIds.clear();multiSelectMode=false;
      buildingPanel?.style.removeProperty("display");
      buildMode=false;
      document.body.classList.remove("shop-open");
      $("editorToolbar")?.classList.remove("visible","multi-active");
    }
    renderSelected();renderBuildList();updateEditorToolbar();
  }
  function startBuildingDrag(b,btn,grid,e){
    const [anchorW,anchorH]=footprint(b);
    const startCell=villageCellAt(e.clientX,e.clientY)||{x:Number(b.x),y:Number(b.y)};
    const offsetX=Math.max(0,Math.min(anchorW-1,startCell.x-Number(b.x)));
    const offsetY=Math.max(0,Math.min(anchorH-1,startCell.y-Number(b.y)));
    try{btn.setPointerCapture(e.pointerId);}catch(_){}
    const members=editMode&&selectedBuildingIds.has(String(b.id))&&selectedBuildingIds.size>1
      ?state.buildings.filter(item=>selectedBuildingIds.has(String(item.id))):[b];
    const movingIds=new Set(members.map(item=>String(item.id)));
    const previews=members.map(item=>{
      const preview=document.createElement("div");preview.className="placement-preview";grid.appendChild(preview);
      const memberBtn=grid.querySelector('[data-building-id="'+String(item.id)+'"]');
      memberBtn?.classList.add("dragging");
      return {building:item,btn:memberBtn,preview,dx:Number(item.x)-Number(b.x),dy:Number(item.y)-Number(b.y)};
    });
    draggedBuilding={id:b.id,pointerId:e.pointerId,startX:e.clientX,startY:e.clientY,moved:false,x:Number(b.x),y:Number(b.y),originX:Number(b.x),originY:Number(b.y),valid:true,btn,building:b,grid,previews,offsetX,offsetY,members,movingIds};
    // Keep the original building as the click target; pointer capture on the grid
    // changes iOS click targeting and makes simple taps appear unresponsive.
    updateBuildingDrag(e);
  }
  function updateBuildingDrag(e){
    const drag=draggedBuilding;if(!drag||drag.pointerId!==e.pointerId)return;
    const cell=villageCellAt(e.clientX,e.clientY);
    if(!cell)return;
    const [w,h]=footprint(drag.building);
    const rawX=cell.x-drag.offsetX;
    const rawY=cell.y-drag.offsetY;
    if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>6)drag.moved=true;
    if(!drag.moved)return;
    drag.x=rawX;drag.y=rawY;
    let valid=true;
    for(const member of drag.members){
      const itemX=rawX+(Number(member.x)-Number(drag.building.x)),itemY=rawY+(Number(member.y)-Number(drag.building.y));
      const [mw,mh]=footprint(member);
      if(itemX<0||itemY<0||itemX+mw>MAP_WIDTH||itemY+mh>MAP_HEIGHT){valid=false;break;}
      if(state.buildings.some(other=>{
        if(drag.movingIds.has(String(other.id)))return false;
        const [ow,oh]=footprint(other),ox=Number(other.x)||0,oy=Number(other.y)||0;
        return itemX<ox+ow&&itemX+mw>ox&&itemY<oy+oh&&itemY+mh>oy;
      })){valid=false;break;}
    }
    if(valid){
      for(let i=0;i<drag.members.length;i++)for(let j=i+1;j<drag.members.length;j++){
        const a=drag.members[i],b=drag.members[j],[aw,ah]=footprint(a),[bw,bh]=footprint(b);
        const ax=rawX+(Number(a.x)-Number(drag.building.x)),ay=rawY+(Number(a.y)-Number(drag.building.y));
        const bx=rawX+(Number(b.x)-Number(drag.building.x)),by=rawY+(Number(b.y)-Number(drag.building.y));
        if(ax<bx+bw&&ax+aw>bx&&ay<by+bh&&ay+ah>by){valid=false;break;}
      }
    }
    drag.valid=valid;
    drag.previews.forEach(item=>{
      const [mw,mh]=footprint(item.building);
      const x=rawX+item.dx,y=rawY+item.dy,showX=Math.max(0,Math.min(MAP_WIDTH-mw,x)),showY=Math.max(0,Math.min(MAP_HEIGHT-mh,y));
      if(item.btn){
        item.btn.dataset.gridX=String(showX);item.btn.dataset.gridY=String(showY);
        item.btn.classList.toggle("dragging-valid",valid);item.btn.classList.toggle("dragging-invalid",!valid);
        window.CRASHBASH_VILLAGE?.previewBuildingPosition(item.building.id,showX,showY);
      }
      item.preview.style.display="none";
    });
    e.preventDefault();
  }
  function finishBuildingDrag(e,cancelled=false){
    const drag=draggedBuilding;if(!drag||drag.pointerId!==e.pointerId)return;
    draggedBuilding=null;
    drag.previews.forEach(item=>{item.preview?.remove();item.btn?.classList.remove("dragging","dragging-valid","dragging-invalid");});
    // A stationary pointer is a tap, not a move: preserve the DOM so its click fires.
    if(!drag.moved&&!cancelled)return;
    suppressBuildingClick=true;
    if(!cancelled&&drag.moved&&drag.valid){
      pushEditorUndo();
      drag.members.forEach(member=>{member.x=drag.x+(Number(member.x)-drag.originX);member.y=drag.y+(Number(member.y)-drag.originY);});
      hasBuildingSelection=false;
      if(!editMode)save();
      renderAll();toast(drag.members.length>1?"Группа зданий перемещена":drag.building.name+" перемещено!");
    }else{
      drag.members.forEach(member=>window.CRASHBASH_VILLAGE?.previewBuildingPosition(member.id,Number(member.x),Number(member.y)));
      renderVillage();
      if(!cancelled&&drag.moved)toast("Красная зона занята — выбери зелёное место");
    }
    setTimeout(()=>{suppressBuildingClick=false;},120);
  }
  function attachBuildingDrag(btn,b,grid){
    btn.addEventListener("pointerdown",e=>{
      if(e.pointerType==="mouse"&&e.button!==0)return;
      // Buildings can only be dragged inside the explicitly opened layout editor.
      // A long press during normal play/building must never switch modes.
      if(!editMode)return;
      e.stopPropagation();
      startBuildingDrag(b,btn,grid,e);
    });
  }
  let placementPreview=null;
  function clearPlacementPreview(){placementPreview?.remove();placementPreview=null;}
  function updatePlacementPreview(event){
    if(!pendingBuild||!buildMode||editMode){clearPlacementPreview();return;}
    const grid=$("villageGrid");if(!grid)return;
    const cell=villageCellAt(event.clientX,event.clientY);
    if(!cell){clearPlacementPreview();return;}
    const x=cell.x,y=cell.y;
    const [w,h]=footprint(pendingBuild);
    if(!placementPreview){placementPreview=document.createElement("div");placementPreview.className="placement-preview";placementPreview.setAttribute("aria-hidden","true");grid.appendChild(placementPreview);}
    const projected=window.CRASHBASH_VILLAGE?.projectCellRect(x,y,w,h);
    if(projected){
      placementPreview.style.position="absolute";placementPreview.style.gridColumn="auto";placementPreview.style.gridRow="auto";
      placementPreview.style.left=projected.left+"px";placementPreview.style.top=projected.top+"px";
      placementPreview.style.width=Math.max(16,projected.width)+"px";placementPreview.style.height=Math.max(16,projected.height)+"px";
    }
    const valid=fitsBuilding(x,y,w,h);
    placementPreview.classList.toggle("invalid",!valid);
    placementPreview.title=valid?"Можно построить":"Место занято или не хватает клеток";
  }
  function renderVillage() {
    const grid=$("villageGrid"); clearPlacementPreview(); grid.innerHTML="";
    if(!grid.dataset.dragHandlers){
      grid.dataset.dragHandlers="1";
      grid.addEventListener("pointermove",e=>{updateBuildingDrag(e);updatePlacementPreview(e);},{passive:false});
      grid.addEventListener("pointerleave",()=>{if(!draggedBuilding)clearPlacementPreview();});
      grid.addEventListener("pointerup",e=>finishBuildingDrag(e,false));
      grid.addEventListener("pointercancel",e=>finishBuildingDrag(e,true));
      grid.addEventListener("lostpointercapture",e=>{if(draggedBuilding?.pointerId===e.pointerId)finishBuildingDrag(e,true);});
    }
    grid.style.gridTemplateColumns="repeat("+MAP_WIDTH+",minmax(0,1fr))";
    grid.style.gridTemplateRows="repeat("+MAP_HEIGHT+",minmax(0,1fr))";
    normalizeBuildingLayout();
    const occupied=new Set();
    state.buildings.forEach(b=>{const [w,h]=footprint(b);for(let yy=Number(b.y);yy<Number(b.y)+h;yy++)for(let xx=Number(b.x);xx<Number(b.x)+w;xx++)occupied.add(xx+","+yy);});
    for(let y=0;y<MAP_HEIGHT;y++)for(let x=0;x<MAP_WIDTH;x++){
      const cell=document.createElement("button");cell.type="button";cell.className="plot"+(occupied.has(x+","+y)?" occupied":" empty");
      cell.style.gridColumn=String(x+1);cell.style.gridRow=String(y+1);cell.dataset.x=String(x);cell.dataset.y=String(y);
      if(!occupied.has(x+","+y)){
        cell.setAttribute("aria-label","Свободная клетка "+(x+1)+", "+(y+1));
        cell.addEventListener("click",()=>{
          if(pendingBuild){placeBuilding(pendingBuild,x,y);return;}
          if(buildMode&&!editMode){closeBuildMode();return;}
          if(!editMode){
            if(hasBuildingSelection){hasBuildingSelection=false;renderVillage();}
            return;
          }
          const moving=state.buildings.find(v=>String(v.id)===String(state.selected));
          if(!moving){toast("Сначала выбери здание");return;}
          const [w,h]=footprint(moving);
          if(!fitsBuilding(x,y,w,h,moving.id)){toast("Здесь недостаточно свободного места");return;}
          moving.x=x;moving.y=y;save();renderAll();toast(moving.name+" перемещено!");
        });
      }else cell.disabled=true;
      grid.appendChild(cell);
    }
    const campAssignments=new Map();
    const remainingTroops={fighter:state.troopRoster.fighter||0,archer:state.troopRoster.archer||0,giant:state.troopRoster.giant||0};
    state.buildings.filter(b=>b.type==="armycamp").forEach(camp=>{
      let free=20*Math.max(1,Number(camp.level)||1);const assigned=[];
      ["fighter","archer","giant"].forEach(type=>{const space=type==="giant"?5:1;while(remainingTroops[type]>0&&free>=space){assigned.push(type);remainingTroops[type]--;free-=space;}});
      campAssignments.set(String(camp.id),assigned.join(","));
    });
    state.buildings.forEach(b=>{
      const [w,h]=footprint(b),btn=document.createElement("button");
      btn.type="button";btn.className="building"+(hasBuildingSelection&&String(b.id)===String(state.selected)?" selected":"")+(selectedBuildingIds.has(String(b.id))?" group-selected":"");
      btn.style.gridColumn=(Number(b.x)+1)+" / span "+w;btn.style.gridRow=(Number(b.y)+1)+" / span "+h;
      btn.dataset.buildingType=b.type;btn.dataset.gridX=String(Number(b.x));btn.dataset.gridY=String(Number(b.y));btn.dataset.gridW=String(w);btn.dataset.gridH=String(h);btn.dataset.buildingId=String(b.id);
      btn.innerHTML='<span class="building-art"></span><span class="building-label"></span>';
      btn.querySelector(".building-art").innerHTML=b.type==="wall"?wallArtwork(b):buildingArtwork(b.type);
      btn.querySelector(".building-label").textContent=b.name;
      btn.dataset.buildingLevel=String(b.level);
      if(b.type==="barracks"){const active=state.queue.map(unit=>unit.type||"fighter");btn.dataset.trainingTypes=active.join(",");btn.dataset.trainingCount=String(active.length);}
      if(b.type==="armycamp")btn.dataset.campTroops=campAssignments.get(String(b.id))||"";
      btn.setAttribute("aria-label",b.name+", уровень "+b.level+", размер "+w+" на "+h+" клетки");
      attachBuildingDrag(btn,b,grid);
      btn.addEventListener("click",()=>{
        if(suppressBuildingClick)return;
        if(editMode){
          if(multiSelectMode){
            const key=String(b.id);
            if(selectedBuildingIds.has(key))selectedBuildingIds.delete(key);else selectedBuildingIds.add(key);
            btn.classList.toggle("group-selected",selectedBuildingIds.has(key));
            updateEditorToolbar();return;
          }
          selectedBuildingIds.clear();selectedBuildingIds.add(String(b.id));state.selected=b.id;
          renderVillage();return;
        }
        state.selected=b.id;hasBuildingSelection=true;pendingBuild=null;save();renderVillage();renderSelected();renderBuildList();
      });
      grid.appendChild(btn);
    });
    renderSelected();
  }
  // Tapping the open ground closes the building card; taps on buildings and HUD controls are preserved.
  const villageFrame=$("villageGrid")?.closest(".village-frame");
  villageFrame?.addEventListener("click",event=>{
    if(event.target.closest(".building,.village-hud,.selected-panel,.village-quick-actions,#editorToolbar,.build-list"))return;
    const cell=villageCellAt(event.clientX,event.clientY);
    if(pendingBuild&&buildMode&&!editMode){
      if(cell)placeBuilding(pendingBuild,cell.x,cell.y);
      return;
    }
    if(editMode){
      const moving=state.buildings.find(item=>String(item.id)===String(state.selected));
      if(moving&&cell){
        const [w,h]=footprint(moving);
        if(fitsBuilding(cell.x,cell.y,w,h,moving.id)){
          pushEditorUndo();moving.x=cell.x;moving.y=cell.y;save();renderAll();toast(moving.name+" перемещено");
        }else toast("Это место занято");
      }
      return;
    }
    if(hasBuildingSelection){hasBuildingSelection=false;renderVillage();}
  });
  function renderSelected() {
    const panel=$("selectedPanel");
    if(!hasBuildingSelection||editMode){
      panel?.classList.remove("is-visible");
      if(editMode)panel?.style.setProperty("display","none","important");
      else panel?.style.removeProperty("display");
      return;
    }
    panel?.style.removeProperty("display");
    const b=state.buildings.find(v=>String(v.id)===String(state.selected)); if(!b)return;
    panel?.classList.add("is-visible");
    $("selectedIcon").textContent=b.icon; $("selectedName").textContent=b.name;
    $("selectedLevel").textContent="Уровень "+b.level+" · "+b.desc;
    const [buildingW,buildingH]=footprint(b);
    const detailLines={
      townhall:["Главное здание деревни","Открывает новые постройки и уровни."],
      goldmine:["Добыча: "+(0.5*b.level).toFixed(1)+" золота/сек.","Добывает золото автоматически."],
      elixir:["Добыча: "+(0.5*b.level).toFixed(1)+" эликсира/сек.","Добывает эликсир автоматически."],
      barracks:["Назначение: обучение бойцов.","Очередь войск доступна во вкладке «Армия»."],
      cannon:["Тип: оборонительное сооружение.","Защищает деревню от нападений."],
      goldstorage:["Ресурс: золото.","Защищает накопленное золото."],
      elixirstorage:["Ресурс: эликсир.","Защищает накопленный эликсир."],
      wall:["Сегмент стены · уровень "+b.level+".","Соседние сегменты автоматически соединяются в непрерывную линию. Выбери «Стена» в строительстве и размещай следующие клетки подряд."],
      archertower:["Тип: оборонительная башня.","Защищает территорию деревни."],
      mortar:["Тип: оборонительное сооружение.","Наносит урон по области."],
      armycamp:["Вместимость: "+(20*b.level)+" бойцов.","Здесь размещается обученная армия."]
    };
    const details=detailLines[b.type]||["Здание деревни.","Уровень: "+b.level];
    const detailsEl=$("selectedDetails");
    if(detailsEl)detailsEl.innerHTML="<div><b>РАЗМЕР</b><span>"+buildingW+" × "+buildingH+" клетки</span></div><div><b>ХАРАКТЕРИСТИКИ</b><span>"+details[0]+"</span></div><div><b>НАЗНАЧЕНИЕ</b><span>"+details[1]+"</span></div>";
    const cost=costFor(b),hall=state.buildings.find(v=>v.type==="townhall"),hallLevel=hall?.level||1;
    const finish=b.upgradeFinishesAt?Date.parse(b.upgradeFinishesAt):0;
    const busy=state.buildings.some(v=>v!==b&&v.upgradeFinishesAt&&Date.parse(v.upgradeFinishesAt)>Date.now());
    const maxLevel=b.type==="townhall"?10:Math.min(10,hallLevel+1);
    if(finish>Date.now()){
      $("upgradeButton").textContent="⏳ "+Math.ceil((finish-Date.now())/1000)+" сек.";
      $("upgradeButton").disabled=true;$("upgradeButton").onclick=null;
    }else if(b.level>=maxLevel){
      $("upgradeButton").textContent="МАКС. УРОВЕНЬ";$("upgradeButton").disabled=true;$("upgradeButton").onclick=null;
    }else if(busy){
      $("upgradeButton").textContent="СТРОИТЕЛЬ ЗАНЯТ";$("upgradeButton").disabled=true;$("upgradeButton").onclick=null;
    }else{
      $("upgradeButton").textContent="⬆ "+money(cost)+" 🪙";
      $("upgradeButton").disabled=state.gold<cost;
      $("upgradeButton").onclick=()=>{
        if(state.gold<cost){toast("Недостаточно золота");return;}
        if(state.buildings.some(v=>v.upgradeFinishesAt&&Date.parse(v.upgradeFinishesAt)>Date.now())){toast("Строитель уже занят");return;}
        state.gold-=cost;
        b.upgradeFinishesAt=new Date(Date.now()+15000*Math.pow(2,Math.max(0,b.level-1))).toISOString();
        save();renderAll();toast("Улучшение началось · строитель занят");
      };
    }
  }
  $("buildingInfoButton")?.addEventListener("click",()=>toast("Характеристики выбранного здания показаны в этой панели."));
  $("deleteBuildingButton")?.addEventListener("click",()=>{
    const b=state.buildings.find(v=>String(v.id)===String(state.selected));
    if(!b)return;
    if(b.type==="townhall"){toast("Ратушу нельзя убрать");return;}
    const item=catalog.find(v=>v.type===b.type),refund=item?Math.floor(item.cost*.5):0,currency=item?.currency||"gold";
    if(state.settings.confirmDelete&&!window.confirm("Убрать здание «"+b.name+"»? Вернётся "+refund+" "+(currency==="gold"?"золота":"эликсира")+". Это действие нельзя отменить."))return;
    state.buildings=state.buildings.filter(v=>String(v.id)!==String(b.id));
    if(refund)state[currency]+=refund;
    hasBuildingSelection=false;pendingBuild=null;state.selected=state.buildings[0]?.id||null;
    save();renderAll();toast("Здание убрано · возвращено "+refund+" ресурсов");
  });
  function closeBuildMode(showMessage=true){
    if(!buildMode)return;
    buildMode=false;pendingBuild=null;clearPlacementPreview();
    document.body.classList.remove("shop-open");
    const shopButton=document.querySelector('[data-quick="shop"]');
    if(shopButton){shopButton.querySelector("b").textContent="СТРОИТЬ";shopButton.setAttribute("aria-label","Открыть строительство");}
    renderBuildList();renderVillage();
    if(showMessage)toast("Строительство закрыто");
  }
  function renderBuildList() {
    const el=$("buildList");el.innerHTML="";
    if(buildMode){
      const close=document.createElement("button");close.type="button";close.className="build-close-card";
      close.innerHTML="<span>✕</span><b>ЗАКРЫТЬ</b>";
      close.addEventListener("click",()=>closeBuildMode());el.appendChild(close);
    }
    catalog.forEach(item=>{
      const count=state.buildings.filter(b=>b.type===item.type).length;
      const hallLevel=state.buildings.find(b=>b.type==="townhall")?.level||1;
      const locked=hallLevel<(item.th||1),capped=count>=(item.limit||100);
      const btn=document.createElement("button");btn.className="build-card"+(pendingBuild?.type===item.type?" selected-build":"");btn.disabled=locked||capped;
      btn.innerHTML='<span class="build-icon"></span><span class="build-meta"><b></b><small></small></span>';
      btn.querySelector(".build-icon").textContent=item.icon;btn.querySelector("b").textContent=item.name;
      btn.querySelector("small").textContent=locked?"Откроется на Ратуше "+item.th+" уровня":capped?"Лимит построек достигнут":(count?"Есть: "+count+" · ":"")+(item.type==="wall"?"Ставь сегменты подряд · ":"")+"Размер: "+(FOOTPRINTS[item.type]||[2,2]).join("×")+" · Цена: "+item.cost+(item.currency==="gold"?" 🪙":" 🧪");
      btn.addEventListener("click",()=>{if(locked||capped)return;if(pendingBuild?.type===item.type){pendingBuild=null;clearPlacementPreview();renderBuildList();toast("Выбор постройки отменён");return;}if(state[item.currency]<item.cost){toast("Недостаточно ресурсов");return;}if(!buildMode){toast("Сначала открой строительство");return;}pendingBuild=item;clearPlacementPreview();renderBuildList();toast(item.name+" · "+(FOOTPRINTS[item.type]||[2,2]).join("×")+" клетки · выбери место");});el.appendChild(btn);
    });
  }
  function placeBuilding(item,x,y) {
    if(!buildMode||editMode){toast("Открой обычный режим строительства");return;}
    if(state[item.currency]<item.cost){toast("Недостаточно ресурсов");return;}
    if(state.buildings.length>=100){toast("Достигнут лимит построек");return;}
    const hallLevel=state.buildings.find(b=>b.type==="townhall")?.level||1;
    const count=state.buildings.filter(b=>b.type===item.type).length;
    if(hallLevel<(item.th||1)||count>=(item.limit||100)){toast("Эта постройка пока недоступна");return;}
    const [w,h]=footprint(item);if(!fitsBuilding(x,y,w,h)){toast("Здание не помещается: нужно "+w+"×"+h+" свободных клеток");return;}
    pushEditorUndo();
    state[item.currency]-=item.cost;
    const b={id:Date.now(),type:item.type,name:item.name,icon:item.icon,level:1,x,y,desc:item.desc};
    state.buildings.push(b);state.selected=b.id;
    const remaining=state[item.currency];
    const nextCount=count+1;
    pendingBuild=(editMode||buildMode)&&remaining>=item.cost&&nextCount<(item.limit||100)?item:null;
    if(!editMode)save();
    renderAll();toast(item.name+" построена!"+(pendingBuild?" Выбери место для следующей.":""));
  }
  const TROOPS={fighter:{name:"Боец",icon:"🪖",cost:50,time:10000,space:1,desc:"Надёжный воин ближнего боя"},archer:{name:"Лучница",icon:"🏹",cost:80,time:15000,space:1,desc:"Стреляет на расстоянии"},giant:{name:"Гигант",icon:"🗿",cost:250,time:30000,space:5,desc:"Медленный, но очень выносливый"}};
  function armyCapacity(){return state.buildings.filter(b=>b.type==="armycamp").reduce((sum,b)=>sum+20*Math.max(1,b.level),0)||20;}
  function armyUsed(){const roster=state.troopRoster;return (roster.fighter||0)+(roster.archer||0)+(roster.giant||0)*5+state.queue.reduce((sum,u)=>sum+(TROOPS[u.type||"fighter"]?.space||1),0);}
  function renderQueue() {
    const capacity=armyCapacity();
    $("campCount").textContent=armyUsed()+" / "+capacity;$("armyCount").textContent=state.trained+" войск";
    const q=$("trainingQueue");q.innerHTML="";
    const roster=$("troopRoster");
    if(roster)roster.textContent="🪖 "+(state.troopRoster.fighter||0)+"  ·  🏹 "+(state.troopRoster.archer||0)+"  ·  🗿 "+(state.troopRoster.giant||0);
    if(!state.queue.length){q.className="queue-empty";q.textContent=state.trained?"Все бойцы готовы к бою.":"Пока никого нет в очереди.";return;}
    q.className="";
    state.queue.forEach((unit,i)=>{
      const troop=TROOPS[unit.type||"fighter"]||TROOPS.fighter;
      const remaining=Math.max(0,unit.doneAt-Date.now()),progress=Math.max(0,Math.min(100,100*(1-remaining/(unit.duration||troop.time))));
      const row=document.createElement("div");row.className="queue-unit training-unit";
      const info=document.createElement("div");info.className="training-unit-info";
      const name=document.createElement("b");name.textContent=troop.icon+" "+troop.name;
      const timer=document.createElement("small");timer.textContent=Math.ceil(remaining/1000)+" сек. · "+troop.space+" места";
      const track=document.createElement("div");track.className="training-progress";
      const fill=document.createElement("i");fill.style.width=progress+"%";track.appendChild(fill);
      info.append(name,timer,track);
      const cancel=document.createElement("button");cancel.type="button";cancel.className="training-cancel";cancel.dataset.cancelTraining=String(i);cancel.textContent="✕";
      row.append(info,cancel);q.appendChild(row);
    });
  }
  function train(type="fighter") {
    const troop=TROOPS[type]||TROOPS.fighter;
    if(!state.buildings.some(b=>b.type==="barracks")){toast("Сначала построй казарму");return;}
    if(armyUsed()+troop.space>armyCapacity()){toast("Недостаточно места в армейском лагере");return;}
    if(state.elixir<troop.cost){toast("Недостаточно эликсира");return;}
    state.elixir-=troop.cost;
    state.tasks.train=true;
    state.queue.push({type,startedAt:Date.now(),duration:troop.time,doneAt:Date.now()+troop.time});
    save();renderAll();toast(troop.name+" добавлен в очередь");
  }
  $("trainingQueue")?.addEventListener("click",event=>{
    const button=event.target.closest("[data-cancel-training]");if(!button)return;
    const index=Number(button.dataset.cancelTraining),unit=state.queue[index];if(!unit)return;
    const troop=TROOPS[unit.type||"fighter"]||TROOPS.fighter;
    state.queue.splice(index,1);state.elixir+=Math.floor(troop.cost*.5);
    save();renderAll();toast("Обучение отменено · возвращено "+Math.floor(troop.cost*.5)+" эликсира");
  });
  document.querySelectorAll("[data-train-unit]").forEach(button=>button.addEventListener("click",()=>train(button.dataset.trainUnit)));
  function tick() {
    const now=Date.now();let changed=false,trainingChanged=false;
    state.queue=state.queue.filter(unit=>{if(unit.doneAt<=now){state.trained++;const type=unit.type||"fighter";state.troopRoster[type]=(state.troopRoster[type]||0)+1;changed=true;trainingChanged=true;return false;}return true;});
    state.buildings.forEach(b=>{if(b.upgradeFinishesAt&&Date.parse(b.upgradeFinishesAt)<=now){b.level++;b.upgradeFinishesAt=null;state.tasks.build=true;state.level=Math.max(state.level,Math.floor((state.buildings.reduce((a,v)=>a+v.level,0)-5)/3)+1);const node=document.querySelector('[data-building-id="'+String(b.id)+'"]');if(node){node.classList.remove("upgrade-complete");void node.offsetWidth;node.classList.add("upgrade-complete");}changed=true;toast(b.name+" улучшена!");}});
    const last=Number(state.lastTick||now), elapsed=Math.min(3600,(now-last)/1000);
    if(elapsed>0){state.buildings.forEach(b=>{if(b.type==="goldmine")state.gold+=elapsed*0.5*b.level;if(b.type==="elixir")state.elixir+=elapsed*0.5*b.level;});state.lastTick=now;changed=true;}
    if(changed){save();renderResources();renderQueue();renderSelected();if(trainingChanged)renderVillage();}
    else {renderQueue();renderSelected();}
  }
  function showScreen(id) {
    document.querySelectorAll(".screen").forEach(s=>s.classList.toggle("active",s.id===id));
    document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.screen===id));
  }
  document.querySelectorAll(".nav-item").forEach(btn=>btn.addEventListener("click",()=>{showScreen(btn.dataset.screen);if(btn.dataset.screen==="battleScreen")loadBattleOverview();}));
  document.querySelectorAll("[data-back-village]").forEach(button=>button.addEventListener("click",()=>showScreen("villageScreen")));
  document.querySelectorAll("[data-quick]").forEach(btn=>btn.addEventListener("click",()=>{
    const action=btn.dataset.quick;
    if(action==="battle"){showScreen("battleScreen");loadBattleOverview();}
    else if(action==="army")showScreen("armyScreen");
    else if(action==="tasks")showScreen("tasksScreen");
    else if(action==="shop"){
      showScreen("villageScreen");
      if(buildMode)closeBuildMode();
      else{if(editMode)setEditMode(false);buildMode=true;pendingBuild=null;document.body.classList.add("shop-open");btn.querySelector("b").textContent="ЗАКРЫТЬ";btn.setAttribute("aria-label","Закрыть строительство");renderBuildList();toast("Выбери постройку — призрак покажет её увеличенный размер");}
    }
    else if(action==="edit"){showScreen("villageScreen");if(buildMode){buildMode=false;pendingBuild=null;document.body.classList.remove("shop-open");}setEditMode(!editMode);if(editMode)toast("Перетаскивай здания пальцем или коснись свободной клетки");}
  }));
  const gameModal=$("gameModal");
  function closeGameModal(){if(gameModal){gameModal.classList.remove("visible");gameModal.setAttribute("aria-hidden","true");}}
  function openGameModal(kind){
    if(!gameModal)return;
    const panel=$("gameModalContent");panel.innerHTML="";
    const head=document.createElement("div");head.className="game-modal-head";
    const title=document.createElement("h2");title.textContent=kind==="profile"?"ПРОФИЛЬ ИГРОКА":kind==="settings"?"НАСТРОЙКИ":kind==="mail"?"ПОЧТА":"УВЕДОМЛЕНИЯ";
    const close=document.createElement("button");close.type="button";close.className="game-modal-close";close.textContent="✕";close.addEventListener("click",closeGameModal);
    head.append(title,close);panel.appendChild(head);
    if(kind==="profile"){
      const stats=document.createElement("div");stats.className="profile-stats";
      stats.innerHTML='<div><small>УРОВЕНЬ</small><b>'+money(state.level)+'</b></div><div><small>ТРОФЕИ</small><b>'+money(state.trophies)+'</b></div><div><small>ПОСТРОЙКИ</small><b>'+state.buildings.length+'</b></div><div><small>ВОЙСКА</small><b>'+money(state.trained)+'</b></div>';
      const label=document.createElement("label");label.className="modal-label";label.textContent="ИМЯ ИГРОКА";
      const input=document.createElement("input");input.className="modal-input";input.maxLength=16;input.minLength=3;input.value=state.playerName;input.placeholder="От 3 до 16 символов";
      const hint=document.createElement("small");hint.className="modal-hint";hint.textContent="Имя отображается над твоей деревней. Изменение сохраняется на этом устройстве.";
      const saveBtn=document.createElement("button");saveBtn.type="button";saveBtn.className="modal-primary";saveBtn.textContent="СОХРАНИТЬ ИМЯ";
      saveBtn.addEventListener("click",()=>{const name=input.value.trim().replace(/\s+/g," ");if(name.length<3||name.length>16){toast("Имя должно содержать от 3 до 16 символов");return;}state.playerName=name;save();renderResources();closeGameModal();toast("Имя игрока изменено");});
      panel.append(stats,label,input,hint,saveBtn);
    }else if(kind==="settings"){
      const rows=[["haptics","Виброотклик","Включить тактильный отклик при действиях"],["confirmDelete","Подтверждать удаление","Спрашивать перед удалением зданий"],["compactEffects","Упрощённые эффекты","Меньше визуальных эффектов для плавной игры"]];
      rows.forEach(([key,name,desc])=>{const row=document.createElement("label");row.className="setting-row";const copy=document.createElement("span");copy.innerHTML="<b>"+name+"</b><small>"+desc+"</small>";const input=document.createElement("input");input.type="checkbox";input.checked=!!state.settings[key];input.addEventListener("change",()=>{state.settings[key]=input.checked;save();if(key==="compactEffects")document.body.classList.toggle("reduced-effects",input.checked);if(key==="haptics"&&input.checked&&window.Telegram?.WebApp?.HapticFeedback)window.Telegram.WebApp.HapticFeedback.impactOccurred("light");});row.append(copy,input);panel.appendChild(row);});
      const note=document.createElement("p");note.className="modal-hint";note.textContent="Настройки сохраняются на устройстве. Звук появится вместе с аудиосистемой игры.";panel.appendChild(note);
    }else{
      const items=kind==="mail"?state.inbox:[{title:"Добро пожаловать в CRASH BASH",body:"Развивай деревню, тренируй войска и готовься к сражениям.",date:"Сегодня"}];
      if(!items.length){const empty=document.createElement("p");empty.className="modal-empty";empty.textContent="Пока новых сообщений нет.";panel.appendChild(empty);}
      items.slice().reverse().forEach(item=>{const card=document.createElement("article");card.className="inbox-item";const h=document.createElement("b");h.textContent=item.title||"Сообщение";const p=document.createElement("p");p.textContent=item.body||"";const date=document.createElement("small");date.textContent=item.date||"Сегодня";card.append(h,p,date);panel.appendChild(card);});
    }
    gameModal.classList.add("visible");gameModal.setAttribute("aria-hidden","false");
  }
  gameModal?.addEventListener("click",e=>{if(e.target===gameModal)closeGameModal();});
  document.addEventListener("keydown",e=>{if(e.key==="Escape")closeGameModal();});
  document.querySelectorAll("[data-hud]").forEach(btn=>btn.addEventListener("click",()=>{const action=btn.dataset.hud;if(["profile","settings","mail","alerts"].includes(action))openGameModal(action);}));
  
  const BATTLE_URL = "https://pbdppuxjfyatpyneyacz.supabase.co/functions/v1/crashbash-battle";
  let battleSearchBusy = false;
  let currentBattleId = null, currentBattleState = null, currentBattleUnits = 0, battleActionBusy = false;
  const battlePost = async (payload) => {
    const res = await fetch(BATTLE_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,initData:telegramInitData})});
    const data = await res.json().catch(()=>({}));
    if(!res.ok || !data.ok) throw new Error(data.error || "Ошибка боевого сервера");
    return data;
  };
  async function loadBattleOverview(){
    if(!telegramAuthReady||!telegramInitData)return;
    const historyEl=$("battleHistory"),leagueEl=$("leagueInfo");
    if(historyEl)historyEl.textContent="Загружаем историю...";
    try{
      const data=await battlePost({action:"get_history"});
      const league=data.league;
      if(leagueEl)leagueEl.textContent=league
        ? "🏆 Лига: "+league.title+" · "+data.trophies+" трофеев · сезонная награда: "+league.reward_per_season
        : "Лига пока не определена.";
      const all=data.history||[];
      const defenses=all.filter(item=>!item.is_attacker);
      const defenseEl=$("defenseHistory");
      if(defenseEl){
        defenseEl.innerHTML="";
        if(!defenses.length){defenseEl.className="queue-empty";defenseEl.textContent="Пока никто не нападал на твою деревню.";}
        else{
          defenseEl.className="";
          defenses.forEach(item=>{
            const row=document.createElement("div");row.className="queue-unit";
            const title=document.createElement("span");title.textContent="⚔️ "+(item.attacker_name||"Соперник");
            const result=item.result||{};
            const detail=document.createElement("b");detail.textContent=Number(result.stars||0)+" ⭐ · "+Number(result.percent||0)+"% · "+new Date(item.created_at).toLocaleDateString("ru-RU");
            row.append(title,detail);defenseEl.appendChild(row);
          });
        }
      }
      const shieldEl=$("defenseShieldInfo");
      if(shieldEl){
        const until=Number(state.shieldUntil||0);
        shieldEl.textContent=until>Date.now()?"Щит активен до "+new Date(until).toLocaleString("ru-RU"):"Щит сейчас не активен.";
      }
      if(!historyEl)return;
      historyEl.innerHTML="";
      if(!all.length){historyEl.className="queue-empty";historyEl.textContent="Пока нет завершённых боёв.";return;}
      historyEl.className="";
      all.forEach(item=>{
        const row=document.createElement("div");row.className="queue-unit";
        const isAttack=!!item.is_attacker;
        const result=item.result||{};
        const title=document.createElement("span");
        title.textContent=(isAttack?"⚔️ Атака: ":"🛡 Оборона: ")+(isAttack?(item.defender_name||"соперник"):(item.attacker_name||"соперник"));
        const detail=document.createElement("b");
        detail.textContent=Number(result.stars||0)+" ⭐ · "+Number(result.percent||0)+"% · "+new Date(item.created_at).toLocaleDateString("ru-RU");
        row.append(title,detail);historyEl.appendChild(row);
      });
    }catch(e){if(historyEl)historyEl.textContent="Не удалось загрузить журнал боёв.";console.error("Battle history:",e);}
  }
  function showBattleTab(name){
    document.querySelectorAll(".battle-tab").forEach(btn=>btn.classList.toggle("active",btn.dataset.battleTab===name));
    ["attack","defense","journal"].forEach(key=>{
      const panel=$(key==="attack"?"attackPanel":key==="defense"?"defensePanel":"journalPanel");
      if(panel)panel.classList.toggle("hidden",key!==name);
    });
    if(name!=="attack")loadBattleOverview();
  }
  document.querySelectorAll(".battle-tab").forEach(btn=>btn.addEventListener("click",()=>showBattleTab(btn.dataset.battleTab)));
  $("refreshBattleHistory")?.addEventListener("click",loadBattleOverview);
  $("refreshDefense")?.addEventListener("click",loadBattleOverview);
  const buildingNames={townhall:"Ратуша",goldmine:"Золотая шахта",elixir:"Сборщик эликсира",barracks:"Казарма",cannon:"Пушка",goldstorage:"Хранилище золота",elixirstorage:"Хранилище эликсира",wall:"Стена",archertower:"Башня лучниц",mortar:"Мортира",armycamp:"Армейский лагерь"};
  const buildingIcons={townhall:"🏰",goldmine:"⛏️",elixir:"🧪",barracks:"🛖",cannon:"💣",goldstorage:"🪙",elixirstorage:"🛢️",wall:"🧱",archertower:"🏹",mortar:"🎯",armycamp:"⛺"};
  let selectedDeployLane=2;
  function renderBattleBoard(){
    const board=$("battleBoard");board.innerHTML="";
    const buildings=currentBattleState?.buildings||[];
    const cols=MAP_WIDTH,rows=MAP_HEIGHT;
    board.style.gridTemplateColumns="repeat("+cols+",minmax(0,1fr))";
    board.style.gridTemplateRows="repeat("+rows+",minmax(14px,1fr))";
    for(let i=0;i<cols*rows;i++){
      const ground=document.createElement("div");ground.className="battle-ground-cell";ground.setAttribute("aria-hidden","true");board.appendChild(ground);
    }
    buildings.forEach((b,index)=>{
      const btn=document.createElement("button");btn.className="battle-building"+(Number(b.hp)<=0?" destroyed":"");
      btn.dataset.buildingId=String(b.id);
      const [bw,bh]=footprint({type:b.type});
      const x=Math.max(0,Math.min(cols-bw,Number(b.x||0))),y=Math.max(0,Math.min(rows-bh,Number(b.y||0)));
      btn.style.gridColumn=(x+1)+" / span "+bw;btn.style.gridRow=(y+1)+" / span "+bh;
      const title=document.createElement("b");title.textContent=(buildingIcons[b.type]||"🏚️")+" "+(buildingNames[b.type]||"Постройка");
      const hp=document.createElement("small");hp.textContent=Number(b.hp)<=0?"РАЗРУШЕНО":"УР. "+b.level+" · "+b.hp+"/"+b.max_hp;
      const bar=document.createElement("span");bar.className="battle-hp";const fill=document.createElement("i");fill.style.width=Math.max(0,Math.min(100,Number(b.hp)/Math.max(1,Number(b.max_hp))*100))+"%";bar.appendChild(fill);
      btn.append(title,hp,bar);btn.disabled=Number(b.hp)<=0||battleActionBusy||currentBattleUnits<=Number(currentBattleState.deployed||0);
      btn.addEventListener("click",()=>attackBuilding(b.id));board.appendChild(btn);
    });
    const used=Number(currentBattleState?.deployed||0),left=Math.max(0,currentBattleUnits-used);
    $("battleStats").textContent="🪖 Бойцы: "+left+" осталось · "+used+" отправлено";
    $("startBattle").classList.add("hidden");$("finishBattle").classList.remove("hidden");
    $("finishBattle").disabled=used===0||battleActionBusy;
    const lanes=$("battleLanes");
    if(lanes){
      lanes.innerHTML="";
      for(let i=0;i<cols;i++){
        const lane=document.createElement("button");lane.type="button";lane.className="battle-lane"+(i===selectedDeployLane?" active":"");
        lane.textContent=""+(i+1);lane.setAttribute("aria-label","Точка высадки "+(i+1));
        lane.addEventListener("click",()=>{selectedDeployLane=i;renderBattleBoard();});
        lanes.appendChild(lane);
      }
    }
  }
  async function animateTroopTo(buildingId){
    const board=$("battleBoard");
    const target=Array.from(board.querySelectorAll(".battle-building")).find(el=>el.dataset.buildingId===String(buildingId));
    if(!board||!target)return;
    const boardRect=board.getBoundingClientRect(),targetRect=target.getBoundingClientRect();
    const troop=document.createElement("span");troop.className="battle-troop";troop.textContent="🏃";troop.setAttribute("aria-label","Боец бежит к зданию");
    board.appendChild(troop);
    const cols=MAP_WIDTH;
    const lane=Math.max(0,Math.min(cols-1,selectedDeployLane));
    const startX=(lane+.5)*boardRect.width/cols-17,startY=boardRect.height-42;
    const endX=targetRect.left-boardRect.left+targetRect.width/2-17,endY=targetRect.top-boardRect.top+targetRect.height/2-17;
    troop.style.left=startX+"px";troop.style.top=startY+"px";
    if(troop.animate){
      await troop.animate([
        {transform:"translate(0,0) scale(.8)",opacity:0},
        {transform:"translate("+(endX-startX)+"px,"+(endY-startY)+"px) scale(1.08)",opacity:1}
      ],{duration:1050,easing:"cubic-bezier(.2,.7,.25,1)"}).finished.catch(()=>{});
      troop.textContent="⚔️";troop.classList.add("battle-attacking");
      for(let hit=0;hit<3;hit++){
        target.classList.add("battle-hit");
        await new Promise(resolve=>setTimeout(resolve,180));
        target.classList.remove("battle-hit");
        await new Promise(resolve=>setTimeout(resolve,110));
      }
    }
    const dust=document.createElement("span");dust.className="battle-impact";dust.textContent="💥";dust.style.left=endX+"px";dust.style.top=endY+"px";board.appendChild(dust);
    setTimeout(()=>dust.remove(),650);troop.remove();
  }
  async function attackBuilding(buildingId){
    if(battleActionBusy)return;
    battleActionBusy=true;renderBattleBoard();
    try{
      const data=await battlePost({action:"attack_building",battle_id:currentBattleId,building_id:buildingId});
      await animateTroopTo(buildingId);
      currentBattleState=data.battle_state;renderBattleBoard();toast("Боец атаковал постройку!");
    }
    catch(e){toast(e.message||"Не удалось отправить бойца");}
    finally{battleActionBusy=false;renderBattleBoard();}
  }
  $("findBattle").addEventListener("click", async () => {
    if (battleSearchBusy) return;
    if (!telegramAuthReady || !telegramInitData) { toast("Сначала подключи аккаунт Telegram"); return; }
    if (state.trained < 1) { toast("Сначала обучи хотя бы одного бойца"); return; }
    battleSearchBusy = true;
    $("findBattle").disabled = true;
    $("findBattle").textContent = "ПОИСК...";
    try {
      await saveVillageToServer();
      const res = await fetch(BATTLE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "find_opponent", initData: telegramInitData })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        toast(data.error || "Не удалось найти противника");
        return;
      }
      if (!data.found) {
        toast("Пока нет доступных соперников. Попробуй позже.");
        return;
      }
      currentBattleId=data.battle.id;currentBattleState=null;currentBattleUnits=state.trained;
      $("battlePrep").classList.remove("hidden");
      $("battleOpponentInfo").textContent="Найден соперник: "+(data.opponent.first_name||"Игрок")+" · 🏆 "+data.opponent.trophies+" · Ратуша "+data.opponent.town_hall_level+". Нажми «НАЧАТЬ БОЙ», затем выбирай постройки для атаки.";
      $("battleBoard").innerHTML="";$("battleStats").textContent="Доступно бойцов: "+currentBattleUnits;
      $("battleResult").textContent="";$("startBattle").classList.remove("hidden");$("startBattle").disabled=false;$("finishBattle").classList.add("hidden");
      toast("Противник найден!");
    } catch (error) {
      console.error("CRASH BASH matchmaking:", error);
      toast("Нет связи с сервером поиска");
    } finally {
      battleSearchBusy = false;
      $("findBattle").disabled = false;
      $("findBattle").textContent = "НАЙТИ ПРОТИВНИКА";
    }
  });
  $("startBattle").addEventListener("click",async()=>{
    if(!currentBattleId||battleActionBusy)return;
    battleActionBusy=true;$("startBattle").disabled=true;
    try{const data=await battlePost({action:"start_battle",battle_id:currentBattleId});currentBattleState=data.battle_state;renderBattleBoard();toast("Бой начался!");}
    catch(e){toast(e.message||"Не удалось начать бой");$("startBattle").disabled=false;}
    finally{battleActionBusy=false;if(currentBattleState)renderBattleBoard();else $("startBattle").disabled=false;}
  });
  $("finishBattle").addEventListener("click",async()=>{
    if(!currentBattleId||battleActionBusy)return;
    battleActionBusy=true;$("finishBattle").disabled=true;
    try{
      const data=await battlePost({action:"finish_battle",battle_id:currentBattleId}),result=data.result;
      state.gold+=Number(result.loot_gold||0);state.elixir+=Number(result.loot_elixir||0);state.trophies+=Number(result.trophies||0);
      state.trained=Math.max(0,state.trained-Number(result.troops_used||0));saveLocal();renderAll();
      $("battleBoard").innerHTML="";$("battleStats").textContent="Разрушено построек: "+result.destroyed+" / "+result.total+" ("+result.percent+"%)";
      $("battleResult").textContent="Итог: "+result.stars+" ⭐ · +"+result.loot_gold+" золота · +"+result.loot_elixir+" эликсира · +"+result.trophies+" трофеев.";
      $("finishBattle").classList.add("hidden");currentBattleId=null;currentBattleState=null;toast("Бой завершён!");
    }catch(e){toast(e.message||"Не удалось завершить бой");$("finishBattle").disabled=false;}
    finally{battleActionBusy=false;}
  });
  document.querySelectorAll("[data-add]").forEach(b=>b.addEventListener("click",()=>toast("Кристаллы и покупки подключим на следующем этапе.")));
  function renderTasks(){
    $("taskBuildStatus").textContent=state.tasks.build?"1/1 ✓":"0/1";
    $("taskTrainStatus").textContent=state.tasks.train?"1/1 ✓":"0/1";
    $("taskBattleStatus").textContent=state.tasks.battle?"1/1 ✓":"0/1";
  }
  const GameUI={
    renderVillage(){renderVillage();},
    renderArmy(){renderQueue();},
    renderResources(){renderResources();},
    renderProgress(){renderTasks();},
    renderAll(){this.renderResources();this.renderVillage();renderBuildList();this.renderArmy();this.renderProgress();}
  };
  function renderAll(){GameUI.renderAll();}
  const TELEGRAM_AUTH_URL = "https://pbdppuxjfyatpyneyacz.supabase.co/functions/v1/crashbash-telegram-auth";
  const tgApp = window.Telegram && window.Telegram.WebApp ? window.Telegram.WebApp : null;
  const fullscreenButton = $("fullscreenButton");
  function applyTelegramSafeArea(){
    if(!tgApp)return;
    const safe=tgApp.safeAreaInset||{};
    const content=tgApp.contentSafeAreaInset||{};
    const top=Math.max(48,(Number(safe.top)||0)+(Number(content.top)||0));
    const left=(Number(safe.left)||0)+(Number(content.left)||0);
    const right=(Number(safe.right)||0)+(Number(content.right)||0);
    document.documentElement.style.setProperty("--cb-telegram-top-inset",top+"px");
    document.documentElement.style.setProperty("--cb-telegram-left-inset",left+"px");
    document.documentElement.style.setProperty("--cb-telegram-right-inset",right+"px");
  }
  function syncFullscreenButton(){
    if(!fullscreenButton)return;
    const active=!!(tgApp&&tgApp.isFullscreen);
    fullscreenButton.classList.toggle("is-on",active);
    fullscreenButton.textContent=active?"✓ ПОЛНЫЙ ЭКРАН":"⛶ НА ВЕСЬ ЭКРАН";
  }
  if(tgApp){
    try{
      tgApp.ready();tgApp.expand();applyTelegramSafeArea();
      if(typeof tgApp.disableVerticalSwipes==="function")tgApp.disableVerticalSwipes();
      tgApp.setHeaderColor("#17251d");tgApp.setBackgroundColor("#111a16");
      if(typeof tgApp.setBottomBarColor==="function")tgApp.setBottomBarColor("#17231c");
    }catch(e){console.warn("CRASH BASH Telegram init:",e);}
  }
  async function enterGameFullscreen(){
    let requested=false;
    try{
      if(tgApp&&typeof tgApp.requestFullscreen==="function"&&typeof tgApp.isVersionAtLeast==="function"&&tgApp.isVersionAtLeast("8.0")){
        tgApp.requestFullscreen();requested=true;
      }else if(document.documentElement.requestFullscreen){
        await document.documentElement.requestFullscreen();requested=true;
      }else if(tgApp&&typeof tgApp.expand==="function")tgApp.expand();
    }catch(e){console.warn("CRASH BASH fullscreen request:",e);}
    syncFullscreenButton();
    toast(requested?"Запрос полного экрана отправлен":"Telegram оставил доступную область экрана");
  }
  fullscreenButton?.addEventListener("click",enterGameFullscreen);
  if(tgApp&&typeof tgApp.onEvent==="function"){
    tgApp.onEvent("fullscreenChanged",()=>{applyTelegramSafeArea();syncFullscreenButton();});
    tgApp.onEvent("contentSafeAreaChanged",applyTelegramSafeArea);
    tgApp.onEvent("safeAreaChanged",applyTelegramSafeArea);
    tgApp.onEvent("fullscreenFailed",(event)=>{
      console.warn("CRASH BASH fullscreen failed:",event&&event.error);
      syncFullscreenButton();toast("Нажми «НА ВЕСЬ ЭКРАН», если Telegram не развернул игру");
    });
  }
  // Ask Telegram for immersive full-screen mode on launch; expand() is the fallback.
  if(tgApp&&typeof tgApp.requestFullscreen==="function"&&typeof tgApp.isVersionAtLeast==="function"&&tgApp.isVersionAtLeast("8.0")){
    try{tgApp.requestFullscreen();}catch(e){console.warn("CRASH BASH automatic fullscreen:",e);}
  }
  syncFullscreenButton();
  async function authenticateTelegram(){
    const tg = window.Telegram && window.Telegram.WebApp;
    if(!tg) return;
    const initData = tg.initData;
    if(!initData){toast("Открой CRASH BASH через Telegram");return;}
    try {
      const res = await fetch(TELEGRAM_AUTH_URL, {
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({initData})
      });
      const data = await res.json().catch(()=>({}));
      if(!res.ok || !data.ok || !data.village){
        const message = data.error || "Не удалось подключить аккаунт";
        toast(message);
        console.error("CRASH BASH auth:", res.status, message);
        return;
      }
      state.gold = Number(data.village.gold ?? state.gold);
      state.elixir = Number(data.village.elixir ?? state.elixir);
      state.gems = Number(data.village.gems ?? state.gems);
      state.trophies = Number(data.village.trophies ?? state.trophies);
      state.shieldUntil = data.village.shield_until ? new Date(data.village.shield_until).getTime() : 0;
      if (Array.isArray(data.buildings) && data.buildings.length) {
        state.buildings = data.buildings.map(row => {
          const type = String(row.building_type || "");
          const template = defaults.buildings.find(b => b.type === type) || catalog.find(b => b.type === type);
          if (!template) return null;
          return {
            id: String(row.client_building_id),
            type,
            name: template.name,
            icon: template.icon,
            desc: template.desc,
            level: Number(row.level) || 1,
            x: Number(row.grid_x),
            y: Number(row.grid_y),
            upgradeFinishesAt: row.upgrade_finishes_at || null
          };
        }).filter(Boolean);
        if (!state.buildings.length) state.buildings = defaults.buildings.map(b => ({...b}));
        state.selected = state.buildings.some(b => String(b.id) === String(state.selected))
          ? String(state.selected)
          : state.buildings[0].id;
      }
      if (data.army) {
        state.trained = Math.max(0, Number(data.army.trained) || 0);
        state.queue = Array.isArray(data.army.queue)
          ? data.army.queue.filter(unit => unit && Number.isFinite(Number(unit.doneAt))).map(unit => ({ doneAt: Number(unit.doneAt) }))
          : [];
      }
      state.telegramPlayer = data.player;
      telegramInitData = initData;
      telegramAuthReady = true;
      saveLocal();
      renderAll();
      if (!Array.isArray(data.buildings) || data.buildings.length === 0) save();
      toast("Аккаунт подключён");
      loadBattleOverview();
    } catch(error) {
      console.error("CRASH BASH auth network error:", error);
      toast("Нет связи с сервером. Повтори запуск позже.");
    }
  }
  async function saveVillageToServer(){
    if(!telegramAuthReady || !telegramInitData) return;
    const payload = {
      action:"save", initData:telegramInitData,
      village:{
        gold:Math.max(0,Math.floor(Number(state.gold)||0)),
        elixir:Math.max(0,Math.floor(Number(state.elixir)||0)),
        gems:Math.max(0,Math.floor(Number(state.gems)||0)),
        trophies:Math.max(0,Math.floor(Number(state.trophies)||0)),
        shield_until:state.shieldUntil>Date.now()?new Date(state.shieldUntil).toISOString():null
      },
      army:{
        trained:Math.max(0,Math.floor(Number(state.trained)||0)),
        queue:Array.isArray(state.queue)?state.queue.map(unit=>({doneAt:Math.max(0,Math.floor(Number(unit.doneAt)||0))})): []
      },
      buildings:Array.isArray(state.buildings)?state.buildings.map(b=>({
        id:String(b.id),
        type:String(b.type),
        level:Math.max(1,Math.floor(Number(b.level)||1)),
        x:Math.floor(Number(b.x)||0),
        y:Math.floor(Number(b.y)||0),
        upgradeFinishesAt:b.upgradeFinishesAt||null
      })): []
    };
    try {
      const res = await fetch(TELEGRAM_AUTH_URL,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const data = await res.json().catch(()=>({}));
      if(!res.ok || !data.ok){
        console.error("CRASH BASH save:",res.status,data.error||"save failed",data.details||"");
        toast("Сохранение: "+String(data.error||"ошибка сервера").slice(0,90)); return;
      }
    } catch(error) {
      console.error("CRASH BASH save network error:",error);
      toast("Нет связи: прогресс пока сохранён на телефоне");
    }
  }
  state.lastTick=state.lastTick||Date.now();renderAll();setInterval(tick,1000);authenticateTelegram();
})();