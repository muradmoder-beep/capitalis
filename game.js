// CAPITALIS — resilient game bootstrap
// The purchase UI is initialized before optional 3D imports so a CDN failure
// cannot disable the main game controls.

const $ = (selector) => document.querySelector(selector);
const host = $('#city');
const balanceEl = $('#balance');
const incomeEl = $('#income');
const countEl = $('#owned-count');
const buildingEl = $('#building-stat');
const buyButton = $('#buy-button');
const notice = $('#notice');

let balance = 10000;
let owned = 0;
let income = 0;
let addOwnedBuilding = null;

const format = (n) => Math.floor(n).toLocaleString('ru-RU');

function refresh() {
  if (balanceEl) balanceEl.textContent = format(balance);
  if (incomeEl) incomeEl.innerHTML = income + ' <small>₡/сек</small>';
  if (countEl) countEl.textContent = 'ЗДАНИЙ: ' + owned;
  if (buildingEl) buildingEl.textContent = owned;
  if (buyButton) {
    buyButton.disabled = balance < 2500;
    buyButton.textContent = balance < 2500 ? 'Недостаточно средств' : 'Купить здание ↗';
  }
}

if (buyButton) {
  buyButton.addEventListener('click', () => {
    if (balance < 2500) {
      if (notice) notice.textContent = 'Недостаточно средств для покупки.';
      return;
    }
    balance -= 2500;
    owned += 1;
    income += 5;
    if (addOwnedBuilding) addOwnedBuilding(owned);
    if (notice) notice.textContent = 'Отлично! Твой офис приносит 5 ₡ каждую секунду.';
    refresh();
  });
}

setInterval(() => {
  if (income > 0) {
    balance += income;
    refresh();
  }
}, 1000);

refresh();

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
  }
}

startCity();
