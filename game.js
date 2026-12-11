// CAPITALIS — resilient game bootstrap
// The purchase UI is initialized before optional 3D imports so a CDN failure
// cannot disable the main game controls.

const $ = (selector) => document.querySelector(selector);
const host = $('#city');
const balanceEl = $('#balance');
const incomeEl = $('#income');
const countEl = $('#owned-count');
const buildingEl = $('#building-stat');
const catalogEl = $('#catalog-list');
const notice = $('#notice');
const splash = $('#splash');

const gameRoot = document.getElementById('game');
const openMenuButton = document.getElementById('open-menu');
const closeMenuButton = document.getElementById('close-menu');
function setMenuOpen(open) {
  if (!gameRoot || !openMenuButton) return;
  gameRoot.classList.toggle('menu-open', open);
  openMenuButton.setAttribute('aria-expanded', String(open));
  const symbol = openMenuButton.querySelector('.menu-symbol');
  const label = openMenuButton.querySelector('.menu-copy strong');
  const chevron = openMenuButton.querySelector('.menu-chevron');
  if (symbol) symbol.textContent = open ? '✕' : '☰';
  if (label) label.textContent = open ? 'ЗАКРЫТЬ' : 'МЕНЮ';
  if (chevron) chevron.textContent = open ? '↓' : '↑';
}
if (openMenuButton) openMenuButton.addEventListener('click', () => {
  setMenuOpen(!gameRoot.classList.contains('menu-open'));
});
if (closeMenuButton) closeMenuButton.addEventListener('click', () => setMenuOpen(false));

const splashStartedAt = Date.now();

const SUPABASE_FUNCTION_URL = 'https://pbdppuxjfyatpyneyacz.supabase.co/functions/v1/capitalis-telegram';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_NKPIvCrACMZHoRfIyva1HQ_ovUgVO_2';
const telegram = window.Telegram && window.Telegram.WebApp;

let balance = 10000;
let serverBalance = 10000;
let lastServerSync = Date.now();
let lastIncomeAtMs = Date.now();
let incomeSyncTimer = null;
let owned = 0;
let incomePerHour = 0;
let catalog = [];
let playerReady = false;
let purchasePending = false;
let addOwnedBuilding = null;
let ownedBusinesses = [];
let refreshCityProperties = null;

const format = (n) => Math.floor(n).toLocaleString('ru-RU');
const businessCategory = (type) => String(type || '').replace(/_[0-9]+$/, '');
function ownedCategoryCount(type) {
  const category = businessCategory(type);
  return ownedBusinesses.filter(item => businessCategory(item.business_type) === category).length;
}

// Заставкой управляет короткий inline-таймер в index.html,
 // чтобы её показ не зависел от загрузки этого ES-модуля.

function currentBalance() {
  // Баланс меняется только после ответа сервера, а не рассчитывается на телефоне.
  return serverBalance;
}

function refresh() {
  balance = currentBalance();
  if (balanceEl) balanceEl.textContent = format(balance);
  if (incomeEl) incomeEl.innerHTML = format(incomePerHour) + ' <small>₡/час</small>';
  if (countEl) countEl.textContent = 'ЗДАНИЙ: ' + owned;
  if (buildingEl) buildingEl.textContent = owned;
  if (catalogEl) {
    catalogEl.querySelectorAll('.buy-building').forEach((button) => {
      const item = catalog.find((entry) => Number(entry.id) === Number(button.dataset.id));
      const categoryCount = item ? ownedCategoryCount(item.business_type) : 0;
      const limitReached = categoryCount >= 3;
      button.disabled = !playerReady || purchasePending || !item || balance < Number(item.purchase_price) || limitReached;
      button.textContent = !playerReady ? 'Подключение...' :
        purchasePending ? 'Покупаем...' :
        limitReached ? 'Лимит 3/3' :
        !item || balance < Number(item.purchase_price) ? 'Недостаточно средств' : 'Купить ↗';
    });
  }
}

function showError(error) {
  const code = error && error.message ? error.message : 'UNKNOWN_ERROR';
  if (code === 'OPEN_IN_TELEGRAM') return 'Открой CAPITALIS через Telegram, чтобы загрузить свой профиль.';
  if (code.includes('INSUFFICIENT_FUNDS')) return 'Недостаточно средств для покупки.';
  if (code.includes('BUSINESS_CATEGORY_LIMIT_REACHED')) return 'Лимит покупки достигнут: можно владеть максимум тремя объектами этой категории.';
  if (code.includes('TELEGRAM_AUTH_DATA_EXPIRED')) return 'Сессия Telegram устарела. Закрой игру и открой её снова.';
  if (code.includes('TELEGRAM_SIGNATURE_INVALID') || code.includes('TELEGRAM_HASH_MISSING')) return 'Не удалось подтвердить Telegram. Перезапусти игру через бота.';
  return 'Не удалось связаться с сервером. Проверь интернет и попробуй снова.';
}

async function serverRequest(action, extra = {}) {
  if (!telegram || !telegram.initData) throw new Error('OPEN_IN_TELEGRAM');
  const response = await fetch(SUPABASE_FUNCTION_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': SUPABASE_PUBLISHABLE_KEY
    },
    body: JSON.stringify({ initData: telegram.initData, action, ...extra })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) throw new Error(data.error || 'SERVER_REQUEST_FAILED');
  return data;
}

function renderCatalog() {
  if (!catalogEl) return;
  catalogEl.innerHTML = catalog.map((item, index) => {
    const descriptions = {
      office: 'Небольшое здание для начала городской империи.',
      cafe: 'Уютная кофейня с постоянным потоком посетителей.',
      shop: 'Магазин повседневных товаров в оживлённом районе.',
      supermarket: 'Крупный супермаркет с высоким оборотом.',
      business_center: 'Современный деловой центр с высокой доходностью.',
      gas_station_1: 'Заправка с постоянным потоком автомобилистов.',
      gas_station_2: 'Премиальная автозаправочная станция.',
      gas_station_3: 'Крупная фирменная АЗС CAPITAL.',
      cafe_1: 'Небольшое уютное кафе.',
      cafe_2: 'Кафе в оживлённом городском квартале.',
      cafe_3: 'Премиальное кафе с высоким потоком гостей.',
      restaurant_1: 'Городской ресторан с постоянными посетителями.',
      restaurant_2: 'Ресторан с панорамным залом.',
      restaurant_3: 'Флагманский ресторан CAPITAL.',
      car_wash_1: 'Компактная автомойка.',
      car_wash_2: 'Автомойка с несколькими постами.',
      car_wash_3: 'Премиальный комплекс ухода за автомобилями.',
      entertainment_center_1: 'Развлекательный центр с игровыми зонами.',
      entertainment_center_2: 'Большой семейный центр отдыха.',
      entertainment_center_3: 'Крупный развлекательный комплекс CAPITAL.'
    };
    const hourlyIncome = Number(item.income_per_hour || 0);
    return `<article class="property-card">
      <div class="property-art"><div class="mini-building"></div><span>${String(index + 1).padStart(2,'0')}</span></div>
      <div class="property-info"><span class="tag">${item.business_type === 'office' ? 'СТАРТ' : 'ГОРОДСКОЙ БИЗНЕС'}</span>
      <h2>${item.name}</h2><p>${descriptions[item.business_type] || 'Новый объект недвижимости для твоего города.'}</p>
      <div class="property-bottom"><strong>${format(item.purchase_price)} ₡</strong><span class="income-label">+${format(hourlyIncome)} ₡/час</span>
      <span class="income-label">Куплено: ${ownedCategoryCount(item.business_type)}/3</span>
      <button class="buy-building" data-id="${item.id}">Купить ↗</button></div></div></article>`;
  }).join('');
  refresh();
}

function applyServerProfile(data) {
  const businesses = Array.isArray(data.businesses) ? data.businesses : [];
  ownedBusinesses = businesses;
  serverBalance = Number(data.player && data.player.balance || 0);
  lastServerSync = Date.now();
  const savedIncomeTime = data.player && data.player.last_income_at
    ? Date.parse(data.player.last_income_at)
    : NaN;
  lastIncomeAtMs = Number.isFinite(savedIncomeTime) ? savedIncomeTime : lastServerSync;
  owned = businesses.length;
  incomePerHour = businesses.reduce((sum, item) => sum + Number(item.income_per_hour || 0), 0);
  if (Array.isArray(data.catalog)) { catalog = data.catalog; renderCatalog(); }
  playerReady = true;
  refresh();
  scheduleIncomeSync();
}

function scheduleIncomeSync() {
  if (incomeSyncTimer) clearTimeout(incomeSyncTimer);
  if (!playerReady) return;
  // Запрашиваем баланс в момент следующего полного часа, а не перерисовываем его каждую секунду.
  const nextPayoutAt = lastIncomeAtMs + 60 * 60 * 1000;
  const delay = Math.max(1000, nextPayoutAt - Date.now() + 1000);
  incomeSyncTimer = setTimeout(syncServerProfile, delay);
}

async function syncServerProfile() {
  if (!playerReady || purchasePending) return;
  try {
    const profile = await serverRequest('profile');
    applyServerProfile(profile);
  } catch (error) {
    console.error('CAPITALIS hourly sync error:', error);
    // При временной ошибке повторяем запрос через минуту.
    incomeSyncTimer = setTimeout(syncServerProfile, 60000);
  }
}

async function loadPlayerProfile() {
  if (!telegram || !telegram.initData) {
    if (notice) notice.textContent = 'Открой игру через Telegram-бота CAPITALIS, чтобы подключить сохранение.';
    refresh();
    return;
  }
  telegram.ready();
  telegram.expand();
  // Не позволяем вертикальным свайпам по карте сворачивать Mini App в Telegram.
  if (typeof telegram.disableVerticalSwipes === 'function') {
    telegram.disableVerticalSwipes();
  }
  try {
    const profile = await serverRequest('profile');
    applyServerProfile(profile);
    if (notice) notice.textContent = 'Профиль подключён. Прогресс сохраняется на сервере.';
    if (refreshCityProperties) refreshCityProperties();
  } catch (error) {
    console.error('CAPITALIS profile error:', error);
    if (notice) notice.textContent = showError(error);
    refresh();
  }
}

if (catalogEl) {
  catalogEl.addEventListener('click', async (event) => {
    const button = event.target.closest('.buy-building');
    if (!button || !playerReady || purchasePending) return;
    const selected = catalog.find((item) => Number(item.id) === Number(button.dataset.id));
    if (!selected) return;
    if (currentBalance() < Number(selected.purchase_price)) {
      if (notice) notice.textContent = 'Недостаточно средств для этой покупки.';
      return;
    }
    purchasePending = true;
    refresh();
    try {
      const result = await serverRequest('purchase', { catalogId: Number(selected.id) });
      applyServerProfile({ player: result.player, businesses: result.businesses, catalog });
      if (notice) notice.textContent = 'Покупка сохранена! Доход будет начисляться и после выхода из игры.';
      if (refreshCityProperties) refreshCityProperties();
    } catch (error) {
      console.error('CAPITALIS purchase error:', error);
      if (notice) notice.textContent = showError(error);
    } finally {
      purchasePending = false;
      refresh();
    }
  });
}

// При возвращении в игру проверяем сервер. Он начислит доход только за полные часы.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && playerReady && Date.now() >= lastIncomeAtMs + 3600000) {
    syncServerProfile();
  }
});
refresh();
loadPlayerProfile();

async function startCity() {
  if (!host) return;
  try {
    // Дожидаемся загрузки style.css: до этого у #city может быть размер 0×0.
    await new Promise((resolve, reject) => {
      let frames = 0;
      const waitForLayout = () => {
        if (host.clientWidth > 10 && host.clientHeight > 10) return resolve();
        frames += 1;
        if (frames > 240) return reject(new Error('CITY_LAYOUT_NOT_READY'));
        requestAnimationFrame(waitForLayout);
      };
      waitForLayout();
    });
    const THREE = await import('https://unpkg.com/three@0.160.0/build/three.module.js');
    const { OrbitControls } = await import('https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js');
    const { RoundedBoxGeometry } = await import('https://unpkg.com/three@0.160.0/examples/jsm/geometries/RoundedBoxGeometry.js');

    const scene = new THREE.Scene();
    scene.fog = null; // Чистая видимость города даже на максимальном отдалении.
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    const camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 800);
    camera.up.set(0, 1, 0);
    camera.position.set(0, 92, 82);
    camera.lookAt(0, 6, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enableRotate = false;
    controls.enablePan = true;
    controls.minDistance = 66;
    controls.maxDistance = 150;
    controls.minPolarAngle = 1.16;
    controls.maxPolarAngle = 1.34;
    controls.panSpeed = 1.15;
    controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    controls.touches.ONE = THREE.TOUCH.PAN;
    controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    controls.target.set(0, 6, 0);
    controls.update();
    // Не даём перетаскиванием увести камеру за пределы игровой городской зоны.
    const cityPanLimit = 105;
    function keepCameraInsideCity() {
      const oldX = controls.target.x;
      const oldZ = controls.target.z;
      const nextX = THREE.MathUtils.clamp(oldX, -cityPanLimit, cityPanLimit);
      const nextZ = THREE.MathUtils.clamp(oldZ, -cityPanLimit, cityPanLimit);
      const shiftX = nextX - oldX;
      const shiftZ = nextZ - oldZ;
      if (shiftX !== 0 || shiftZ !== 0) {
        controls.target.x = nextX;
        controls.target.z = nextZ;
        camera.position.x += shiftX;
        camera.position.z += shiftZ;
      }
    }

    scene.add(new THREE.HemisphereLight(0xc9e0f5, 0x293746, 2.35));
    scene.add(new THREE.AmbientLight(0xffffff, 0.32));
    const sun = new THREE.DirectionalLight(0xffe7c2, 2.8);
    sun.position.set(-15, 30, 18);
    sun.castShadow = true;
    scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(230, 230),
      new THREE.MeshStandardMaterial({ color: 0x111c27, roughness: 0.95 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.12;
    ground.receiveShadow = true;
    scene.add(ground);
    // Убираем техническую сетку: вместо неё остаётся цельная городская поверхность.

    const roadMat = new THREE.MeshStandardMaterial({ color: 0x202a35, roughness: 0.9 });
    function road(x, z, w, d) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), roadMat);
      mesh.position.set(x, 0, z);
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    road(0, 0, 220, 8);
    road(0, 0, 8, 220);
    for (let offset = -90; offset <= 90; offset += 30) {
      if (offset !== 0) {
        road(0, offset, 220, 5);
        road(offset, 0, 5, 220);
      }
    }

    const palette = [0x29445a, 0x354b5e, 0x263a50, 0x405465, 0x1e3548];
    function makeBuilding(x, z, w, h, d, color, isOwned = false) {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const bodyMat = new THREE.MeshStandardMaterial({ color, metalness: 0.28, roughness: 0.48 });
      const body = new THREE.Mesh(
        new RoundedBoxGeometry(w, h, d, 3, 0.28),
        bodyMat
      );
      body.position.y = h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Нижний архитектурный пояс и верхний карниз делают силуэт менее «кубическим».
      const trimMat = new THREE.MeshStandardMaterial({ color: 0x172635, metalness: 0.55, roughness: 0.38 });
      const podium = new THREE.Mesh(new RoundedBoxGeometry(w + 0.45, 0.65, d + 0.45, 3, 0.12), trimMat);
      podium.position.y = 0.42;
      podium.castShadow = true;
      group.add(podium);
      const crown = new THREE.Mesh(new RoundedBoxGeometry(w + 0.24, 0.42, d + 0.24, 3, 0.1), trimMat);
      crown.position.y = h - 0.18;
      group.add(crown);

      const windowMat = new THREE.MeshStandardMaterial({
        color: isOwned ? 0xe7c77f : 0x8eafc2,
        emissive: isOwned ? 0x6b4815 : 0x142b3b,
        emissiveIntensity: isOwned ? 0.55 : 0.22,
        metalness: 0.42,
        roughness: 0.24
      });
      const floorStep = h > 20 ? 2.15 : 2.45;
      for (let y = 1.65; y < h - 0.9; y += floorStep) {
        // Главный фасад с более широкими окнами.
        for (let xx = -w / 2 + 0.72; xx <= w / 2 - 0.72; xx += 1.35) {
          const win = new THREE.Mesh(new RoundedBoxGeometry(0.82, 0.95, 0.055, 2, 0.035), windowMat);
          win.position.set(xx, y, d / 2 + 0.025);
          win.userData.propertyWindow = true;
          group.add(win);
        }
        // Боковые окна добавляют объём при взгляде сверху под небольшим углом.
        for (let zz = -d / 2 + 0.85; zz <= d / 2 - 0.85; zz += 1.45) {
          const sideWin = new THREE.Mesh(new RoundedBoxGeometry(0.055, 0.95, 0.82, 2, 0.035), windowMat);
          sideWin.position.set(w / 2 + 0.025, y, zz);
          sideWin.userData.propertyWindow = true;
          group.add(sideWin);
        }
      }

      // Тонкие вертикальные фасадные рёбра, как у современных офисных башен.
      const finMat = new THREE.MeshStandardMaterial({ color: 0x9baeb8, metalness: 0.72, roughness: 0.3 });
      for (const xx of [-w / 2 + 0.28, w / 2 - 0.28]) {
        const fin = new THREE.Mesh(new RoundedBoxGeometry(0.13, Math.max(1,h - 1.2), 0.13, 2, 0.04), finMat);
        fin.position.set(xx, h / 2, d / 2 + 0.08);
        group.add(fin);
      }

      // Кровля с небольшими техническими блоками вместо плоской пустой крышки.
      const roof = new THREE.Mesh(
        new RoundedBoxGeometry(w * 0.58, 0.48, d * 0.58, 3, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x172432, metalness: 0.42, roughness: 0.5 })
      );
      roof.position.y = h + 0.18;
      group.add(roof);
      const roofUnit = new THREE.Mesh(
        new RoundedBoxGeometry(Math.max(1.1,w*0.22), 0.8, Math.max(1.1,d*0.22), 2, 0.12),
        new THREE.MeshStandardMaterial({ color: 0x526575, metalness: 0.35, roughness: 0.55 })
      );
      roofUnit.position.set(0,h+0.75,0);
      group.add(roofUnit);

      scene.add(group);
      return group;
    }

    // Ровная сетка кварталов: все участки находятся между дорогами.
    // Расширенная сетка участков по центрам кварталов; дороги и сервисные площадки исключены.
    const gridCoords = [-105,-75,-45,-15,15,45,75,105];
    const propertyPositions = gridCoords.flatMap(z => gridCoords
      .filter(x => !(Math.abs(x) === 105 && Math.abs(z) === 105))
      .filter(x => !(Math.abs(x) === 75 && Math.abs(z) === 75))
      .map(x => [x,z]));
    const propertyGroups = [];
    const propertyMarkers = [];
    const heightPattern = [13,10,12,16,14,11,15,18,20,24,12,17];
    const propertyHeights = propertyPositions.map((_,i) => heightPattern[i % heightPattern.length]);
    function makeStatusMarker(label, ownedStatus) {
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = ownedStatus ? 'rgba(20,35,31,.96)' : 'rgba(20,23,29,.96)';
      ctx.strokeStyle = ownedStatus ? '#d8b56a' : '#9aa4b1';
      ctx.lineWidth = 7;
      ctx.beginPath(); ctx.roundRect(8,8,496,112,20); ctx.fill(); ctx.stroke();
      ctx.fillStyle = ownedStatus ? '#f0d18c' : '#d6dce4';
      ctx.font = label.length > 16 ? 'bold 25px Arial' : 'bold 38px Arial';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label,256,65);
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));
      sprite.scale.set(label.length > 16 ? 10.5 : 7.8,2.05,1);
      return sprite;
    }
    function propertyIsOwned(catalogId) {
      return ownedBusinesses.some(item => Number(item.catalog_id) === Number(catalogId));
    }
    function updatePropertyBuildings() {
      catalog.slice(0,propertyPositions.length).forEach((item,index) => {
        let group = propertyGroups[index];
        const isOwned = propertyIsOwned(item.id);
        const kind = String(item.business_type || '');
        const typeColor = kind.startsWith('gas_station') ? 0x99713b :
          kind.startsWith('cafe') ? 0x8c5a45 :
          kind.startsWith('restaurant') ? 0x7d3940 :
          kind.startsWith('car_wash') ? 0x317b89 :
          kind.startsWith('entertainment_center') ? 0x65508e : 0x25303b;
        const p = propertyPositions[index], h = propertyHeights[index];
        if (!group) {
          if (!p || !h) return;
          group = makeBuilding(p[0],p[1],7,h,7,isOwned ? 0x80663d : typeColor,isOwned);
          group.userData.property = item;
          group.userData.isOwned = isOwned;
          propertyGroups[index] = group;
          const marker = makeStatusMarker(isOwned ? 'ВАШ ОБЪЕКТ' : 'ЗАКРЫТО • НЕ КУПЛЕНО',isOwned);
          marker.position.set(0,h+2.3,0);
          group.add(marker);
          propertyMarkers[index] = marker;
        }
        group.userData.property = item;
        group.userData.isOwned = isOwned;
        const body = group.children[0];
        if (body && body.material) body.material.color.setHex(isOwned ? 0x80663d : typeColor);
        group.children.forEach(child => {
          if (child.userData && child.userData.propertyWindow && child.material) {
            child.material.color.setHex(isOwned ? 0xe0bd73 : 0x34414c);
            child.material.emissive.setHex(isOwned ? 0x6b4815 : 0x080d12);
            child.material.emissiveIntensity = isOwned ? 0.65 : 0.05;
          }
        });
        const old = propertyMarkers[index];
        if (old) {
          group.remove(old);
          if (old.material.map) old.material.map.dispose();
          old.material.dispose();
        }
        const marker = makeStatusMarker(isOwned ? 'ВАШ ОБЪЕКТ' : 'ЗАКРЫТО • НЕ КУПЛЕНО',isOwned);
        marker.position.set(0,h+2.3,0);
        group.add(marker);
        propertyMarkers[index] = marker;
      });
      // Каждая повторная покупка получает отдельное видимое здание на свободном участке.
      const seenPurchases = new Map();
      let extraSlot = catalog.length;
      for (const business of ownedBusinesses) {
        const catalogId = Number(business.catalog_id);
        const seen = seenPurchases.get(catalogId) || 0;
        seenPurchases.set(catalogId, seen + 1);
        const catalogItem = catalog.find(entry => Number(entry.id) === catalogId);
        if (seen === 0 && catalogItem) continue;
        const item = catalogItem || business;
        if (extraSlot >= propertyPositions.length) break;
        if (!propertyGroups[extraSlot]) {
          const p = propertyPositions[extraSlot];
          const h = propertyHeights[extraSlot] || 14;
          const group = makeBuilding(p[0],p[1],8,h,8,0x80663d,true);
          group.userData.property = item;
          group.userData.isOwned = true;
          const marker = makeStatusMarker('ВАШ ОБЪЕКТ',true);
          marker.position.set(0,h+2.3,0);
          group.add(marker);
          propertyGroups[extraSlot] = group;
        }
        extraSlot++;
      }
      // Остальные участки остаются городскими зданиями без права собственности.
      for (let i = extraSlot; i < propertyPositions.length; i++) {
        if (propertyGroups[i]) continue;
        const p = propertyPositions[i];
        const h = 9 + (i % 5) * 3;
        propertyGroups[i] = makeBuilding(p[0],p[1],8,h,8,palette[i % palette.length]);
      }
    }
    refreshCityProperties = updatePropertyBuildings;
    refreshCityProperties();
    makeBuilding(5, 5, 7, 32, 7, 0x526477);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xd8b56a })
    );
    beacon.position.set(5, 32.7, 5);

    scene.add(beacon);

    // Городская инфраструктура: разметка, тротуары, деревья, машины и пешеходы.
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x59616a, roughness: 0.95 });
    const lineMat = new THREE.MeshStandardMaterial({ color: 0xd8d0b8, roughness: 0.8 });
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x253d35, roughness: 1 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x60452f, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x315b48, roughness: 1 });
    // Тротуары вдоль главных улиц.
    for (const offset of [-5.2, 5.2]) {
      const curbA = new THREE.Mesh(new THREE.BoxGeometry(220, 0.18, 1.25), sidewalkMat);
      curbA.position.set(0, 0.02, offset);
      scene.add(curbA);
      const curbB = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 220), sidewalkMat);
      curbB.position.set(offset, 0.02, 0);
      scene.add(curbB);
    }
    // Прерывистая дорожная разметка.
    for (let p = -105; p <= 105; p += 9) {
      for (const z of [-0.18, 0.18]) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(5, 0.035, 0.12), lineMat);
        dash.position.set(p, 0.065, z);
        scene.add(dash);
      }
      for (const x of [-0.18, 0.18]) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 5), lineMat);
        dash.position.set(x, 0.065, p);
        scene.add(dash);
      }
    }

    function addTree(x, z, scale = 1) {
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16 * scale, 0.22 * scale, 1.4 * scale, 6), trunkMat);
      trunk.position.y = 0.7 * scale;
      tree.add(trunk);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.85 * scale, 7, 6), leafMat);
      crown.position.y = 1.8 * scale;
      crown.castShadow = true;
      tree.add(crown);
      scene.add(tree);
    }
    for (let p = -96; p <= 96; p += 14) {
      addTree(p, 7.4, 0.85);
      addTree(p, -7.4, 0.85);
      addTree(7.4, p, 0.85);
      addTree(-7.4, p, 0.85);
    }

    // Уличное освещение: тёплые фонари вдоль главных улиц.
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x303943, metalness: 0.72, roughness: 0.38 });
    const lampGlowMat = new THREE.MeshStandardMaterial({
      color: 0xffe6ad, emissive: 0xffbd63, emissiveIntensity: 2.1,
      roughness: 0.28
    });
    function addStreetLamp(x, z, rotate = false) {
      const lamp = new THREE.Group();
      lamp.position.set(x, 0, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 6.2, 8), poleMat);
      pole.position.y = 3.1;
      lamp.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.1, 0.1), poleMat);
      arm.position.set(0.58, 6.05, 0);
      lamp.add(arm);
      const shade = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, 0.42), poleMat);
      shade.position.set(1.18, 5.98, 0);
      lamp.add(shade);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), lampGlowMat);
      bulb.position.set(1.18, 5.82, 0);
      lamp.add(bulb);
      if (rotate) lamp.rotation.y = Math.PI / 2;
      scene.add(lamp);
      const glow = new THREE.PointLight(0xffd18a, 7, 23, 2);
      glow.position.set(x + (rotate ? 0 : 1.18), 5.7, z + (rotate ? 1.18 : 0));
      scene.add(glow);
    }
    for (const p of [-84, -42, 42, 84]) {
      addStreetLamp(p, 6.5);
      addStreetLamp(p, -6.5);
      addStreetLamp(6.5, p, true);
      addStreetLamp(-6.5, p, true);
    }

    const carPaints = [0xc7cbd0, 0x25384a, 0x8d3430, 0xd4b56e, 0x1d242b, 0x496b72];
    const movingCars = [];
    function addCar(x, z, color, speed, route) {
      const car = new THREE.Group();
      const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.32 });
      const glass = new THREE.MeshStandardMaterial({ color: 0x182b39, metalness: 0.45, roughness: 0.22 });
      const body = new THREE.Mesh(new RoundedBoxGeometry(2.7, 0.85, 1.25, 2, 0.12), paint);
      body.position.y = 0.68; car.add(body);
      const cabin = new THREE.Mesh(new RoundedBoxGeometry(1.35, 0.68, 1.05, 2, 0.12), glass);
      cabin.position.set(-0.12, 1.35, 0); car.add(cabin);
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.95 });
      for (const wx of [-0.82, 0.82]) for (const wz of [-0.68, 0.68]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.16, 8), wheelMat);
        wheel.rotation.x = Math.PI / 2; wheel.position.set(wx, 0.35, wz); car.add(wheel);
      }
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe6ae });
      for (const side of [-0.38, 0.38]) {
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.18, 0.22), lampMat);
        lamp.position.set(1.36, 0.72, side); car.add(lamp);
      }
      car.position.set(x,0,z); scene.add(car);
      movingCars.push({car,route,speed,index:0,wait:0});
    }

    // Сервисные точки с подъездами и парковочными местами — у машин появились понятные цели.
    const serviceStops = [
      {name:'АЗС CAPITAL',type:'gas',x:75,z:75,color:0xc59b50},
      {name:'АВТОМОЙКА',type:'wash',x:-75,z:75,color:0x4b9aa6},
      {name:'КАФЕ И ЕДА',type:'food',x:75,z:-75,color:0xc87948},
      {name:'МАРКЕТ',type:'shop',x:-75,z:-75,color:0x719a72}
    ];
    function makeServicePoint(site) {
      const group=new THREE.Group(); group.position.set(site.x,0,site.z);
      const base=new THREE.Mesh(new RoundedBoxGeometry(13,0.55,9,3,0.18),new THREE.MeshStandardMaterial({color:0x27333d,roughness:.85}));
      base.position.y=.28; group.add(base);
      const shop=new THREE.Mesh(new RoundedBoxGeometry(7,3.5,5,3,.25),new THREE.MeshStandardMaterial({color:site.color,metalness:.18,roughness:.58}));
      shop.position.set(-2,2,0); shop.castShadow=true; group.add(shop);
      const roof=new THREE.Mesh(new RoundedBoxGeometry(8,0.45,6,3,.12),new THREE.MeshStandardMaterial({color:0x172431,metalness:.25,roughness:.5}));
      roof.position.set(-2,4,0); group.add(roof);
      const windowMat=new THREE.MeshStandardMaterial({color:0xe8d6a4,emissive:0x72552a,emissiveIntensity:.5});
      const windowMesh=new THREE.Mesh(new RoundedBoxGeometry(3,1.25,.12,2,.06),windowMat);
      windowMesh.position.set(-2,2.1,2.56); group.add(windowMesh);
      if(site.type==='gas') {
        for(const px of [2.3,5]) {
          const pump=new THREE.Mesh(new RoundedBoxGeometry(.85,1.8,.8,3,.12),new THREE.MeshStandardMaterial({color:0xe5e8e8,metalness:.25}));
          pump.position.set(px,1,1.7); group.add(pump);
          const hose=new THREE.Mesh(new THREE.TorusGeometry(.32,.055,6,12,Math.PI),new THREE.MeshStandardMaterial({color:0x15191e}));
          hose.rotation.z=Math.PI/2; hose.position.set(px+.45,1.15,1.65); group.add(hose);
        }
      } else if(site.type==='wash') {
        const arch=new THREE.Mesh(new THREE.BoxGeometry(5,.35,.35),new THREE.MeshStandardMaterial({color:0x8bd2dc,metalness:.3}));
        arch.position.set(4,3,0); group.add(arch);
        for(const px of [2,6]) {const pillar=new THREE.Mesh(new THREE.BoxGeometry(.3,3,.3),new THREE.MeshStandardMaterial({color:0x8bd2dc}));pillar.position.set(px,1.5,0);group.add(pillar);}
      } else {
        const awning=new THREE.Mesh(new THREE.BoxGeometry(7,.3,1.1),new THREE.MeshStandardMaterial({color:site.color}));
        awning.position.set(-2,3.25,3); group.add(awning);
      }
      const parkingMat=new THREE.MeshStandardMaterial({color:0x3b4650});
      const parking=new THREE.Mesh(new THREE.BoxGeometry(7,.08,5),parkingMat);
      parking.position.set(3,.08,-3); group.add(parking);
      scene.add(group);
      // Подъездная полоса от магистрали до въезда.
      const access=new THREE.Mesh(new THREE.BoxGeometry(5,.07,9),roadMat);
      access.position.set(site.x,0.015,site.z+(site.z>0?-7:7)); scene.add(access);
      const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#f0d18c';ctx.font='bold 42px Arial';ctx.textAlign='center';ctx.fillText(site.name,256,78);
      const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
      const sign=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));
      sign.scale.set(10,2.5,1);sign.position.set(-2,6,0);group.add(sign);
      return {x:site.x+3,z:site.z-3};
    }
    const serviceDestinations=serviceStops.map(makeServicePoint);
    const routes=[
      [{x:-90,z:-1.7},{x:-30,z:-1.7},{x:-30,z:-30},{x:30,z:-30},{x:30,z:-1.7},{x:30,z:32},{x:33,z:36,dwell:5},{x:33,z:32},{x:90,z:32},{x:90,z:-1.7},{x:30,z:-1.7},{x:-30,z:-1.7}],
      [{x:90,z:1.7},{x:30,z:1.7},{x:30,z:30},{x:-30,z:30},{x:-30,z:1.7},{x:-30,z:32},{x:-27,z:36,dwell:4},{x:-27,z:32},{x:-90,z:32},{x:-90,z:1.7},{x:-30,z:1.7},{x:30,z:1.7}],
      [{x:-90,z:-31.7},{x:-30,z:-31.7},{x:30,z:-31.7},{x:30,z:-36},{x:33,z:-36,dwell:6},{x:33,z:-36},{x:90,z:-31.7},{x:90,z:31.7},{x:30,z:31.7},{x:-30,z:31.7},{x:-90,z:31.7}],
      [{x:90,z:31.7},{x:30,z:31.7},{x:-30,z:31.7},{x:-30,z:-36},{x:-27,z:-36,dwell:5},{x:-27,z:-36},{x:-90,z:-31.7},{x:-90,z:31.7},{x:90,z:31.7}]
    ];
    for(let i=0;i<8;i++){
      const route=routes[i%routes.length].map(p=>({...p}));
      const start=route[0];
      addCar(start.x+(i%3)*5,start.z+(i%2?0:0),carPaints[i%carPaints.length],3.2+(i%3)*.65,route);
    }

    const walkingPeople = [];
    const skinMats = [0xc58f6b, 0xe0b18d, 0x91664f];
    const coatMats = [0x334b63, 0x7b493b, 0x3f6656, 0x4b4c62, 0x9b8050];
    function addPedestrian(x, z, index) {
      const person = new THREE.Group();
      const coat = new THREE.MeshStandardMaterial({ color: coatMats[index % coatMats.length], roughness: 0.9 });
      const skin = new THREE.MeshStandardMaterial({ color: skinMats[index % skinMats.length], roughness: 0.95 });
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.85, 6), coat);
      torso.position.y = 0.78;
      person.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 7, 6), skin);
      head.position.y = 1.35;
      person.add(head);
      const legMat = new THREE.MeshStandardMaterial({ color: 0x202936, roughness: 1 });
      for (const side of [-0.12, 0.12]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.55, 5), legMat);
        leg.position.set(side, 0.25, 0);
        person.add(leg);
      }
      person.position.set(x, 0, z);
      scene.add(person);
      walkingPeople.push({person,x,z,phase:index*0.73,axis:index%2?'x':'z'});
    }
    for (let i = 0; i < 34; i++) {
      const p = -56 + (i * 23 % 112);
      addPedestrian(p, i % 2 ? 8.2 : -8.2, i);
      if (i < 16) addPedestrian(i % 2 ? 8.2 : -8.2, p, i + 7);
    }

    // Купленные объекты отображаются на своих участках, без дубликатов.


    // Тап по зданию открывает его карточку; свайп карты не считается нажатием.
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerStart = null;
    let propertyInfo = document.getElementById('property-info');
    if (!propertyInfo) {
      propertyInfo = document.createElement('div');
      propertyInfo.id = 'property-info';
      propertyInfo.style.cssText = 'display:none;position:absolute;z-index:6;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom) + 150px);padding:15px 17px;border:1px solid #d8b56a;border-radius:14px;background:rgba(10,17,26,.96);color:#f4f0e7;box-shadow:0 12px 35px #000b;backdrop-filter:blur(14px);font:12px Arial,sans-serif';
      host.appendChild(propertyInfo);
    }
    function showPropertyInfo(item,isOwned) {
      propertyInfo.innerHTML = '<button type="button" id="property-info-close" style="float:right;padding:5px 9px;background:#263342;color:#e8c77d">✕</button>' +
        '<div style="color:#d8b56a;font-size:9px;letter-spacing:2px;margin-bottom:7px">'+(isOwned?'ВАШ ОБЪЕКТ':'ОБЪЕКТ НЕДОСТУПЕН')+'</div>' +
        '<div style="font-size:19px;font-weight:700;margin-bottom:9px">'+item.name+'</div>' +
        '<div style="display:flex;justify-content:space-between;gap:10px;color:#c4ccd6;margin:5px 0"><span>Статус</span><b style="color:'+(isOwned?'#e8c77d':'#aab4c2')+'">'+(isOwned?'КУПЛЕНО':'ЗАКРЫТО • НЕ КУПЛЕНО')+'</b></div>' +
        '<div style="display:flex;justify-content:space-between;gap:10px;color:#c4ccd6;margin:5px 0"><span>Цена</span><b>'+format(item.purchase_price)+' ₡</b></div>' +
        '<div style="display:flex;justify-content:space-between;gap:10px;color:#c4ccd6;margin:5px 0"><span>Доход</span><b style="color:#9fc7ad">+'+format(item.income_per_hour)+' ₡/час</b></div>' +
        (isOwned?'<div style="margin-top:9px;color:#9fc7ad;font-size:10px">Здание принадлежит тебе и приносит доход.</div>':'<div style="margin-top:9px;color:#aab4c2;font-size:10px">Чтобы открыть объект, найди его в меню недвижимости и купи.</div>');
      propertyInfo.style.display='block';
      const close = document.getElementById('property-info-close');
      if(close) close.addEventListener('click',()=>propertyInfo.style.display='none');
    }
    renderer.domElement.addEventListener('pointerdown',event=>{pointerStart={x:event.clientX,y:event.clientY};});
    renderer.domElement.addEventListener('pointerup',event=>{
      if(!pointerStart || Math.hypot(event.clientX-pointerStart.x,event.clientY-pointerStart.y)>8){pointerStart=null;return;}
      pointerStart=null;
      const rect=renderer.domElement.getBoundingClientRect();
      pointer.x=((event.clientX-rect.left)/rect.width)*2-1;
      pointer.y=-((event.clientY-rect.top)/rect.height)*2+1;
      raycaster.setFromCamera(pointer,camera);
      const hit=raycaster.intersectObjects(propertyGroups,true).find(result=>{
        let node=result.object;
        while(node && !node.userData.property) node=node.parent;
        return Boolean(node && node.userData.property);
      });
      if(hit){
        let node=hit.object;
        while(node && !node.userData.property) node=node.parent;
        showPropertyInfo(node.userData.property,node.userData.isOwned);
      }
    });

    const zoomIn = document.getElementById('map-zoom-in');
    const zoomOut = document.getElementById('map-zoom-out');
    const centerMap = document.getElementById('map-center');
    function setMapZoom(factor) {
      const direction = camera.position.clone().sub(controls.target);
      direction.multiplyScalar(factor);
      const distance = THREE.MathUtils.clamp(direction.length(), controls.minDistance, controls.maxDistance);
      direction.setLength(distance);
      camera.position.copy(controls.target).add(direction);
      controls.update();
    }
    if (zoomIn) zoomIn.addEventListener('click', () => setMapZoom(0.78));
    if (zoomOut) zoomOut.addEventListener('click', () => setMapZoom(1.28));
    if (centerMap) centerMap.addEventListener('click', () => {
      controls.target.set(0, 6, 0);
      camera.position.set(0, 92, 82);
      controls.update();
    });

    function resize() {
      const w = Math.max(host.clientWidth, 1);
      const h = Math.max(host.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    }
    window.addEventListener('resize', resize);
    if (typeof ResizeObserver !== 'undefined') {
      const cityResizeObserver = new ResizeObserver(resize);
      cityResizeObserver.observe(host);
    }
    // Повторно выставляем размер после первого кадра, когда Telegram применит layout.
    requestAnimationFrame(resize);
    const trafficClock = new THREE.Clock();
    function animate() {
      requestAnimationFrame(animate);
      const dt=Math.min(trafficClock.getDelta(),0.05);
      const elapsed=trafficClock.elapsedTime;
      for(const person of walkingPeople){
        const phase=elapsed*0.32+person.phase;
        if(person.axis==='x'){
          person.person.position.x=person.x+Math.sin(phase)*3.8;
          person.person.position.z=person.z+Math.cos(phase*.65)*0.7;
        }else{
          person.person.position.z=person.z+Math.sin(phase)*3.8;
          person.person.position.x=person.x+Math.cos(phase*.65)*0.7;
        }
        person.person.rotation.y=Math.sin(phase)*0.18;
      }
      for(const item of movingCars){
        if(item.wait>0){item.wait-=dt;continue;}
        const target=item.route[item.index];
        const dx=target.x-item.car.position.x,dz=target.z-item.car.position.z;
        const distance=Math.hypot(dx,dz);
        const step=item.speed*dt;
        if(distance<=step+0.08){
          item.car.position.x=target.x;item.car.position.z=target.z;
          item.index=(item.index+1)%item.route.length;
          const next=item.route[item.index];
          if(target.dwell)item.wait=target.dwell;
          if(next){
            const ndx=next.x-target.x,ndz=next.z-target.z;
            item.car.rotation.y=Math.atan2(-ndz,ndx);
          }
        }else{
          item.car.position.x+=dx/distance*step;
          item.car.position.z+=dz/distance*step;
          item.car.rotation.y=Math.atan2(-dz,dx);
        }
      }
      controls.update();
      keepCameraInsideCity();
      renderer.render(scene,camera);
      const loadingFallback = host.querySelector('.city-fallback');
      if (loadingFallback) loadingFallback.remove();
    }
    animate();
  } catch (error) {
    console.error('CAPITALIS 3D city could not load:', error);
    // Keep the city visible even when WebGL or a 3D CDN is unavailable.
    if (host) {
      host.innerHTML = '';
      const fallback = document.createElement('div');
      fallback.className = 'city-fallback';
      fallback.innerHTML = '<div class="fallback-road fallback-road-a"></div><div class="fallback-road fallback-road-b"></div><div class="fallback-blocks">' +
        Array.from({length: 28}, (_, i) => '<div class="fallback-building" style="--h:' + (48 + ((i * 37) % 115)) + 'px;--w:' + (25 + ((i * 13) % 25)) + 'px;--x:' + ((i % 7) * 14) + '%;--y:' + (Math.floor(i / 7) * 25) + '%"><i></i></div>').join('') +
        '</div><div class="fallback-center">CAPITALIS <span>ГОРОД</span></div>';
      host.appendChild(fallback);
    }
    if (notice) notice.textContent = '3D-графика недоступна — включён облегчённый вид города. ' + (error && error.message ? error.message : '');
  } finally {
  }
}

startCity();