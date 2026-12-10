import * as THREE from 'https://unpkg.com/three@0.160.0/build/three.module.js';
import { OrbitControls } from 'https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js';

const host = document.querySelector('#city');
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0b1521, 35, 115);
const camera = new THREE.PerspectiveCamera(42, host.clientWidth / host.clientHeight, 0.1, 200);
camera.position.set(24, 22, 29);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(host.clientWidth, host.clientHeight);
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

const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({color:0x111c27, roughness:0.95}));
ground.rotation.x = -Math.PI/2; ground.position.y = -0.12; ground.receiveShadow = true; scene.add(ground);
const grid = new THREE.GridHelper(100, 50, 0x34485a, 0x253442);
grid.position.y = -0.08; scene.add(grid);

const roadMat = new THREE.MeshStandardMaterial({color:0x202a35, roughness:0.9});
function road(x,z,w,d){const m=new THREE.Mesh(new THREE.BoxGeometry(w,.08,d),roadMat);m.position.set(x,0,z);m.receiveShadow=true;scene.add(m)}
road(0,0,120,7); road(0,0,7,120); road(0,19,120,5); road(19,0,5,120);
const buildings = [];
const palette = [0x29445a,0x354b5e,0x263a50,0x405465,0x1e3548];
function makeBuilding(x,z,w,h,d,color,owned=false){
 const group=new THREE.Group(); group.position.set(x,0,z);
 const mat=new THREE.MeshStandardMaterial({color,metalness:.22,roughness:.55});
 const body=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);body.position.y=h/2;body.castShadow=true;body.receiveShadow=true;group.add(body);
 const windowMat=new THREE.MeshStandardMaterial({color:owned?0xe0bd73:0x91b4c9,emissive:owned?0x6b4815:0x1b3347,emissiveIntensity:.5,metalness:.35});
 for(let y=2;y<h-1;y+=2.5){for(let xx=-w/2+.8;xx<w/2-.4;xx+=1.35){const win=new THREE.Mesh(new THREE.BoxGeometry(.55,.8,.035),windowMat);win.position.set(xx,y,d/2+.025);group.add(win)}}
 const roof=new THREE.Mesh(new THREE.BoxGeometry(w*.45,.35,d*.45),new THREE.MeshStandardMaterial({color:0x172432}));roof.position.y=h+.17;group.add(roof);
 scene.add(group); buildings.push(group); return group;
}
const preset=[[-13,-13,5,15,5],[-5,-14,4,10,5],[13,-13,6,19,6],[14,12,5,13,5],[-14,13,6,11,5],[-5,14,4,8,4],[25,-7,5,17,5],[-25,7,5,14,5],[26,15,6,10,6],[-25,-17,5,18,5]];
preset.forEach((b,i)=>makeBuilding(b[0],b[1],b[2],b[3],b[4],palette[i%palette.length]));
// Warm landmark tower in the center
const landmark=makeBuilding(5,5,5,24,5,0x526477);
const beacon=new THREE.Mesh(new THREE.SphereGeometry(.35,12,12),new THREE.MeshBasicMaterial({color:0xd8b56a}));
beacon.position.set(5,24.7,5);scene.add(beacon);

let balance=10000, owned=0, income=0;
const balanceEl=document.querySelector('#balance'), incomeEl=document.querySelector('#income');
const countEl=document.querySelector('#owned-count'), buildingEl=document.querySelector('#building-stat');
const buyButton=document.querySelector('#buy-button'), notice=document.querySelector('#notice');
const format=n=>Math.floor(n).toLocaleString('ru-RU');
function refresh(){balanceEl.textContent=format(balance);incomeEl.innerHTML=income+' <small>₡/сек</small>';countEl.textContent='ЗДАНИЙ: '+owned;buildingEl.textContent=owned;buyButton.disabled=balance<2500;buyButton.textContent=balance<2500?'Недостаточно средств':'Купить здание ↗'}
buyButton.addEventListener('click',()=>{
 if(balance<2500)return;
 balance-=2500;owned++;income+=5;
 const positions=[[-7,-5],[8,-7],[-8,8],[8,10],[0,-10],[12,3]];
 const p=positions[(owned-1)%positions.length];
 makeBuilding(p[0],p[1],4,7+Math.random()*5,4,0x9b8050,true);
 notice.textContent='Отлично! Твой офис приносит 5 ₡ каждую секунду.';
 refresh();
});
setInterval(()=>{if(income){balance+=income;refresh()}},1000);
function resize(){const w=host.clientWidth,h=host.clientHeight;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);renderer.setPixelRatio(Math.min(devicePixelRatio,2))}
window.addEventListener('resize',resize);
function animate(){requestAnimationFrame(animate);controls.update();renderer.render(scene,camera)}
refresh();animate();
