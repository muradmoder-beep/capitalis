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
let splashProfileReady = false;
let splashCityReady = false;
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

const format = (n) => Math.floor(n).toLocaleString('ru-RU');

function markSplashReady(part) {
  if (part === 'profile') splashProfileReady = true;
  if (part === 'city') splashCityReady = true;
  if (!splash || !splashProfileReady || !splashCityReady) return;
  const remaining = Math.max(0, 1500 - (Date.now() - splashStartedAt));
  setTimeout(() => splash.classList.add('is-hidden'), remaining);
}
if (splash) setTimeout(() => splash.classList.add('is-hidden'), 6500);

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
      button.disabled = !playerReady || purchasePending || !item || balance < Number(item.purchase_price);
      button.textContent = !playerReady ? 'Подключение...' :
        purchasePending ? 'Покупаем...' :
        !item || balance < Number(item.purchase_price) ? 'Недостаточно средств' : 'Купить ↗';
    });
  }
}

function showError(error) {
  const code = error && error.message ? error.message : 'UNKNOWN_ERROR';
  if (code === 'OPEN_IN_TELEGRAM') return 'Открой CAPITALIS через Telegram, чтобы загрузить свой профиль.';
  if (code.includes('INSUFFICIENT_FUNDS')) return 'Недостаточно средств для покупки.';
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
      business_center: 'Современный деловой центр с высокой доходностью.'
    };
    const hourlyIncome = Number(item.income_per_hour || 0);
    return `<article class="property-card">
      <div class="property-art"><div class="mini-building"></div><span>${String(index + 1).padStart(2,'0')}</span></div>
      <div class="property-info"><span class="tag">${item.business_type === 'office' ? 'СТАРТ' : 'ГОРОДСКОЙ БИЗНЕС'}</span>
      <h2>${item.name}</h2><p>${descriptions[item.business_type] || 'Новый объект недвижимости для твоего города.'}</p>
      <div class="property-bottom"><strong>${format(item.purchase_price)} ₡</strong><span class="income-label">+${format(hourlyIncome)} ₡/час</span>
      <button class="buy-building" data-id="${item.id}">Купить ↗</button></div></div></article>`;
  }).join('');
  refresh();
}

function applyServerProfile(data) {
  const businesses = Array.isArray(data.businesses) ? data.businesses : [];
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
    markSplashReady('profile');
    return;
  }
  telegram.ready();
  telegram.expand();
  try {
    const profile = await serverRequest('profile');
    applyServerProfile(profile);
    if (notice) notice.textContent = 'Профиль подключён. Прогресс сохраняется на сервере.';
    if (addOwnedBuilding) {
      for (let i = 1; i <= owned; i++) addOwnedBuilding(i);
    }
    markSplashReady('profile');
  } catch (error) {
    console.error('CAPITALIS profile error:', error);
    if (notice) notice.textContent = showError(error);
    refresh();
    markSplashReady('profile');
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
      if (addOwnedBuilding) addOwnedBuilding(owned);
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
    const THREE = await import('https://unpkg.com/three@0.160.0/build/three.module.js');
    const { OrbitControls } = await import('https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js');

    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0x0b1521, 35, 115);
    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 200);
    camera.position.set(24, 22, 29);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 15;
    controls.maxDistance = 65;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.target.set(0, 3, 0);

    scene.add(new THREE.HemisphereLight(0xb7d4ef, 0x18202b, 2.0));
    const sun = new THREE.DirectionalLight(0xffdfaa, 2.5);
    sun.position.set(-15, 30, 18);
    sun.castShadow = true;
    scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshStandardMaterial({ color: 0x111c27, roughness: 0.95 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.12;
    ground.receiveShadow = true;
    scene.add(ground);
    const grid = new THREE.GridHelper(100, 50, 0x34485a, 0x253442);
    grid.position.y = -0.08;
    scene.add(grid);

    const roadMat = new THREE.MeshStandardMaterial({ color: 0x202a35, roughness: 0.9 });
    function road(x, z, w, d) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), roadMat);
      mesh.position.set(x, 0, z);
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    road(0, 0, 120, 7);
    road(0, 0, 7, 120);
    road(0, 19, 120, 5);
    road(19, 0, 5, 120);

    const palette = [0x29445a, 0x354b5e, 0x263a50, 0x405465, 0x1e3548];
    function makeBuilding(x, z, w, h, d, color, isOwned = false) {
      const group = new THREE.Group();
      group.position.set(x, 0, z);
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color, metalness: 0.22, roughness: 0.55 })
      );
      body.position.y = h / 2;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      const windowMat = new THREE.MeshStandardMaterial({
        color: isOwned ? 0xe0bd73 : 0x91b4c9,
        emissive: isOwned ? 0x6b4815 : 0x1b3347,
        emissiveIntensity: 0.5,
        metalness: 0.35
      });
      for (let y = 2; y < h - 1; y += 2.5) {
        for (let xx = -w / 2 + 0.8; xx < w / 2 - 0.4; xx += 1.35) {
          const win = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.8, 0.035), windowMat);
          win.position.set(xx, y, d / 2 + 0.025);
          group.add(win);
        }
      }
      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.45, 0.35, d * 0.45),
        new THREE.MeshStandardMaterial({ color: 0x172432 })
      );
      roof.position.y = h + 0.17;
      group.add(roof);
      scene.add(group);
    }

    const preset = [
      [-13,-13,5,15,5],[-5,-14,4,10,5],[13,-13,6,19,6],[14,12,5,13,5],
      [-14,13,6,11,5],[-5,14,4,8,4],[25,-7,5,17,5],[-25,7,5,14,5],
      [26,15,6,10,6],[-25,-17,5,18,5]
    ];
    preset.forEach((b, i) => makeBuilding(b[0], b[1], b[2], b[3], b[4], palette[i % palette.length]));
    makeBuilding(5, 5, 5, 24, 5, 0x526477);
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xd8b56a })
    );
    beacon.position.set(5, 24.7, 5);
    scene.add(beacon);

    const positions = [[-7,-5],[8,-7],[-8,8],[8,10],[0,-10],[12,3]];
    addOwnedBuilding = (number) => {
      const p = positions[(number - 1) % positions.length];
      makeBuilding(p[0], p[1], 4, 7 + (number % 5), 4, 0x9b8050, true);
    };
    for (let i = 1; i <= owned; i++) addOwnedBuilding(i);

    function resize() {
      const w = Math.max(host.clientWidth, 1);
      const h = Math.max(host.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    }
    window.addEventListener('resize', resize);
    function animate() {
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    }
    animate();
  } catch (error) {
    console.error('CAPITALIS 3D city could not load:', error);
    if (notice) notice.textContent = 'Город загружается в упрощённом режиме. Покупки доступны.';
  } finally {
    markSplashReady('city');
  }
}

startCity();
