// game.js — MiniCraft: браузерный клон Minecraft для телефона
import * as THREE from 'three';

// ─── Состояние ───
const state = {
  blocks: new Map(),          // key "x,y,z" => block type id
  selectedBlock: 1,           // индекс в BLOCK_TYPES
  breakMode: false,
  cameraAngleX: 0.4,         // вертикаль
  cameraAngleY: 0,           // горизонталь
  cameraDist: 8,
  playerPos: new THREE.Vector3(0, 5, 0),
  velocity: new THREE.Vector3(0, 0, 0),
  isOnGround: false,
  joystick: { x: 0, y: 0 },
  jumping: false,
  worldNeedsUpdate: true,
};

const BLOCK_TYPES = [
  { id: 0, name: 'Воздух', color: 0x000000, transparent: true },
  { id: 1, name: 'Трава', color: 0x4CAF50, top: 0x7CB342, variation: 0x388E3C },
  { id: 2, name: 'Земля', color: 0x8B5E3C, variation: 0x6D4C2A },
  { id: 3, name: 'Камень', color: 0x888888, variation: 0x666666 },
  { id: 4, name: 'Древесина', color: 0x8B6914, variation: 0xA0762A },
  { id: 5, name: 'Листва', color: 0x2E7D32, variation: 0x1B5E20 },
  { id: 6, name: 'Песок', color: 0xE8D5A3, variation: 0xD4B77A },
  { id: 7, name: 'Вода', color: 0x2196F3, transparent: true, alpha: 0.5 },
  { id: 8, name: 'Снег', color: 0xF5F5F5, variation: 0xE0E0E0 },
  { id: 9, name: 'Золото', color: 0xFFD700, variation: 0xFFA000 },
];

// ─── Three.js ───
const canvas = document.getElementById('gameCanvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87CEEB);
scene.fog = new THREE.Fog(0x87CEEB, 40, 70);

const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 100);

// Свет
const ambient = new THREE.AmbientLight(0x888888, 0.6);
scene.add(ambient);
const sun = new THREE.DirectionalLight(0xFFEECC, 1.2);
sun.position.set(30, 40, 20);
scene.add(sun);
const hemi = new THREE.HemisphereLight(0x87CEEB, 0x3E2723, 0.5);
scene.add(hemi);

// ─── Система блоков (InstancedMesh) ───
let meshGroup = new THREE.Group();
scene.add(meshGroup);

const blockGeo = new THREE.BoxGeometry(1, 1, 1);

function blockColor(typeId, face) {
  const bt = BLOCK_TYPES[typeId];
  if (!bt) return 0x888888;
  if (typeId === 1 && face === 'top') return bt.top || bt.color;
  if (bt.variation && Math.random() > 0.5) return bt.variation;
  return bt.color;
}

function key(x, y, z) { return `${x},${y},${z}`; }

function rebuildWorld() {
  meshGroup.children.forEach(c => { c.geometry.dispose(); if (c.material) c.material.dispose(); });
  meshGroup.clear();

  // Для каждого блока проверяем — нужна ли отрисовка (есть ли сосед)
  for (const [k, typeId] of state.blocks) {
    if (typeId === 0) continue;
    const [x, y, z] = k.split(',').map(Number);
    const bt = BLOCK_TYPES[typeId];
    if (!bt) continue;

    // Соседи
    const neighbors = [
      [x-1,y,z], [x+1,y,z], [x,y-1,z], [x,y+1,z], [x,y,z-1], [x,y,z+1]
    ];
    let visible = false;
    for (const [nx,ny,nz] of neighbors) {
      const nk = key(nx,ny,nz);
      const nid = state.blocks.get(nk);
      if (nid === undefined || nid === 0 || BLOCK_TYPES[nid]?.transparent) {
        visible = true;
        break;
      }
    }
    if (!visible) continue;

    const mat = new THREE.MeshLambertMaterial({
      color: blockColor(typeId, y > 0 && state.blocks.get(key(x,y-1,z)) === 3 ? 'any' : 'any'),
      transparent: bt.transparent || false,
      opacity: bt.alpha || 1,
    });
    const mesh = new THREE.Mesh(blockGeo, mat);
    mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
    mesh.userData = { blockKey: k };
    meshGroup.add(mesh);
  }
}

// ─── Генерация мира ───
function generateWorld() {
  state.blocks.clear();

  const W = 20;
  const H = 8;

  for (let x = -W; x <= W; x++) {
    for (let z = -W; z <= W; z++) {
      // Высота
      const h = Math.floor(
        H / 2 +
        Math.sin(x * 0.15) * 1.5 +
        Math.cos(z * 0.18) * 1.5 +
        Math.sin(x * 0.3 + z * 0.25) * 0.8
      );
      const absH = Math.max(1, h);

      for (let y = 0; y <= absH; y++) {
        let type = 2; // земля
        if (y === absH) type = y > 4 ? 8 : 1; // снег на высоте, иначе трава
        if (y === 0) type = 3; // камень внизу
        if (y === absH && absH <= 2) type = 6; // песок у воды
        state.blocks.set(key(x, y, z), type);
      }
    }
  }

  // Несколько деревьев
  const treePositions = [];
  for (let i = 0; i < 12; i++) {
    const tx = Math.floor(Math.random() * 30 - 15);
    const tz = Math.floor(Math.random() * 30 - 15);
    const dist = Math.sqrt(tx*tx + tz*tz);
    if (dist < 4) continue;

    // Найти высоту поверхности
    for (let y = 15; y >= 0; y--) {
      if (state.blocks.has(key(tx, y, tz)) && BLOCK_TYPES[state.blocks.get(key(tx, y, tz))]?.name !== 'Листва') {
        // Ствол
        for (let ty = y + 1; ty <= y + 4; ty++) {
          state.blocks.set(key(tx, ty, tz), 4);
        }
        // Листва
        for (let lx = -2; lx <= 2; lx++) {
          for (let lz = -2; lz <= 2; lz++) {
            for (let ly = 3; ly <= 5; ly++) {
              const dist2 = Math.abs(lx) + Math.abs(lz) + Math.abs(ly - 4);
              if (dist2 > 3) continue;
              const bx = tx + lx, by = y + ly, bz = tz + lz;
              if (!state.blocks.has(key(bx, by, bz))) {
                state.blocks.set(key(bx, by, bz), 5);
              }
            }
          }
        }
        break;
      }
    }
  }

  state.playerPos.set(0, 8, 0);
}

// ─── Рейкаст (выбор блока) ───
const raycaster = new THREE.Raycaster();

function getLookTarget() {
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const meshes = meshGroup.children.filter(c => c.isMesh);
  const intersects = raycaster.intersectObjects(meshes);
  if (intersects.length === 0) return null;
  const hit = intersects[0];
  const key2 = hit.object.userData.blockKey;
  if (!key2) return null;
  return { key: key2, point: hit.point, normal: hit.face.normal, object: hit.object };
}

function breakBlock() {
  const target = getLookTarget();
  if (!target) return;
  const [x, y, z] = target.key.split(',').map(Number);
  state.blocks.set(target.key, 0);
  state.worldNeedsUpdate = true;
}

function placeBlock() {
  const target = getLookTarget();
  if (!target) return;
  const [x, y, z] = target.key.split(',').map(Number);
  const nx = x + Math.round(target.normal.x);
  const ny = y + Math.round(target.normal.y);
  const nz = z + Math.round(target.normal.z);
  const nk = key(nx, ny, nz);
  if (state.blocks.has(nk) && state.blocks.get(nk) !== 0) return;
  // Не ставить на себя
  const px = Math.floor(state.playerPos.x);
  const py = Math.floor(state.playerPos.y);
  const pz = Math.floor(state.playerPos.z);
  if (nx === px && ny === py && nz === pz) return;

  state.blocks.set(nk, state.selectedBlock);
  state.worldNeedsUpdate = true;
}

// ─── Управление ───
const joystickArea = document.getElementById('joystick-area');
const joystickKnob = document.getElementById('joystick-knob');
let joystickTouchId = null;

function handleJoystick(clientX, clientY) {
  const rect = joystickArea.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width / 2 - 25;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.sqrt(dx*dx + dy*dy);
  if (dist > maxR) { dx = dx/dist * maxR; dy = dy/dist * maxR; }
  joystickKnob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  state.joystick.x = dx / maxR;
  state.joystick.y = -dy / maxR;
}

joystickArea.addEventListener('touchstart', (e) => {
  if (joystickTouchId !== null) return;
  const t = e.changedTouches[0];
  joystickTouchId = t.identifier;
  handleJoystick(t.clientX, t.clientY);
  e.preventDefault();
});
joystickArea.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === joystickTouchId) {
      handleJoystick(t.clientX, t.clientY);
      break;
    }
  }
  e.preventDefault();
});
joystickArea.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === joystickTouchId) {
      joystickTouchId = null;
      state.joystick.x = 0;
      state.joystick.y = 0;
      joystickKnob.style.transform = 'translate(-50%,-50%)';
      break;
    }
  }
  e.preventDefault();
});
joystickArea.addEventListener('touchcancel', () => {
  joystickTouchId = null;
  state.joystick.x = 0;
  state.joystick.y = 0;
  joystickKnob.style.transform = 'translate(-50%,-50%)';
});

// Кнопки
document.getElementById('btnJump').addEventListener('touchstart', (e) => {
  state.jumping = true;
  e.preventDefault();
});
document.getElementById('btnJump').addEventListener('touchend', (e) => {
  state.jumping = false;
  e.preventDefault();
});

document.getElementById('btnBreak').addEventListener('touchstart', (e) => {
  state.breakMode = !state.breakMode;
  e.target.style.background = state.breakMode ? 'rgba(255,50,50,0.4)' : '';
  e.preventDefault();
});

// Тап по экрану
canvas.addEventListener('click', (e) => {
  if (state.breakMode) {
    breakBlock();
  } else {
    placeBlock();
  }
});

// Камера-вращение через тач
let rotateTouchId = null;
let lastRotateX = 0;

canvas.addEventListener('touchstart', (e) => {
  if (e.touches.length === 1) {
    // Если тач не на джойстике и не на кнопках
    const t = e.touches[0];
    if (t.clientX > 200) { // правая половина экрана — вращение
      rotateTouchId = t.identifier;
      lastRotateX = t.clientX;
      state.breakMode = false;
      document.getElementById('btnBreak').style.background = '';
    }
  }
});
canvas.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === rotateTouchId) {
      const dx = (t.clientX - lastRotateX) * 0.01;
      state.cameraAngleY -= dx;
      lastRotateX = t.clientX;
      break;
    }
  }
});
canvas.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === rotateTouchId) {
      rotateTouchId = null;
      // Если это было короткое касание без движения — клик
      break;
    }
  }
});

// Клавиатура (для ПК)
document.addEventListener('keydown', (e) => {
  if (e.key === ' ') state.jumping = true;
  if (e.key >= '1' && e.key <= '9') {
    const idx = parseInt(e.key) - 1;
    if (idx < BLOCK_TYPES.length - 1) state.selectedBlock = idx + 1;
    updateHotbar();
  }
});
document.addEventListener('keyup', (e) => {
  if (e.key === ' ') state.jumping = false;
});

// ─── Хотбар ───
const hotbarEl = document.getElementById('hotbar');

function buildHotbar() {
  hotbarEl.innerHTML = '';
  for (let i = 1; i < BLOCK_TYPES.length; i++) {
    const slot = document.createElement('div');
    slot.className = 'hotbar-slot';
    slot.dataset.index = i;
    slot.textContent = ['🌿','🟤','⬜','🪵','🌳','🏖️','💧','❄️','🪙'][i - 1] || '⬛';
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = i;
    slot.appendChild(label);
    slot.addEventListener('click', () => {
      state.selectedBlock = i;
      updateHotbar();
    });
    slot.addEventListener('touchstart', (e) => {
      state.selectedBlock = parseInt(e.currentTarget.dataset.index);
      updateHotbar();
      e.preventDefault();
    });
    hotbarEl.appendChild(slot);
  }
  updateHotbar();
}

function updateHotbar() {
  document.querySelectorAll('.hotbar-slot').forEach((el, i) => {
    el.classList.toggle('active', i + 1 === state.selectedBlock);
  });
}

buildHotbar();

// ─── Ресайз ───
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ─── Главный цикл ───
const clock = new THREE.Clock();
const MOVE_SPEED = 3.5;
const JUMP_FORCE = 6;
const GRAVITY = -12;

function updatePlayer(dt) {
  if (dt > 0.1) dt = 0.1;

  // Поворот камеры (вертикаль по свайпу)
  const forward = new THREE.Vector3(
    -Math.sin(state.cameraAngleY),
    0,
    -Math.cos(state.cameraAngleY)
  );
  const right = new THREE.Vector3(
    Math.cos(state.cameraAngleY),
    0,
    -Math.sin(state.cameraAngleY)
  );

  // Движение из джойстика
  const moveX = forward.x * state.joystick.y + right.x * state.joystick.x;
  const moveZ = forward.z * state.joystick.y + right.z * state.joystick.x;
  const len = Math.sqrt(moveX*moveX + moveZ*moveZ);
  const speed = MOVE_SPEED * (state.joystick.y !== 0 || state.joystick.x !== 0 ? 1 : 0);

  if (len > 0) {
    state.velocity.x = (moveX / len) * speed;
    state.velocity.z = (moveZ / len) * speed;
  } else {
    state.velocity.x *= 0.85;
    state.velocity.z *= 0.85;
  }

  // Гравитация
  state.velocity.y += GRAVITY * dt;

  // Прыжок
  if (state.jumping && state.isOnGround) {
    state.velocity.y = JUMP_FORCE;
    state.isOnGround = false;
  }

  // Коллизия с блоками
  const newPos = state.playerPos.clone();
  newPos.x += state.velocity.x * dt;
  newPos.y += state.velocity.y * dt;
  newPos.z += state.velocity.z * dt;

  // Проверка коллизий (упрощённая — только по полу)
  const bx = Math.floor(newPos.x);
  const by = Math.floor(newPos.y);
  const bz = Math.floor(newPos.z);

  const below = state.blocks.get(key(bx, Math.floor(state.playerPos.y - 0.1), bz));
  const atFeet = state.blocks.get(key(bx, Math.floor(state.playerPos.y - 0.5), bz));

  state.isOnGround = false;

  // Вертикальная коллизия
  if (state.velocity.y < 0) {
    const blockBelow = state.blocks.get(key(bx, Math.floor(newPos.y - 0.5), bz));
    if (blockBelow && blockBelow !== 0) {
      newPos.y = Math.floor(newPos.y - 0.5) + 1.5;
      state.velocity.y = 0;
      state.isOnGround = true;
    }
  }
  if (state.velocity.y > 0) {
    const blockAbove = state.blocks.get(key(bx, Math.floor(newPos.y + 0.5), bz));
    if (blockAbove && blockAbove !== 0) {
      newPos.y = Math.floor(newPos.y + 0.5) - 0.5;
      state.velocity.y = 0;
    }
  }

  // Горизонтальная коллизия
  const checkX = state.blocks.get(key(Math.floor(newPos.x + (state.velocity.x > 0 ? 0.4 : -0.4)), Math.floor(state.playerPos.y - 0.2), Math.floor(newPos.z)));
  if (checkX && checkX !== 0) {
    newPos.x = state.playerPos.x;
    state.velocity.x = 0;
  }
  const checkZ = state.blocks.get(key(Math.floor(newPos.x), Math.floor(state.playerPos.y - 0.2), Math.floor(newPos.z + (state.velocity.z > 0 ? 0.4 : -0.4))));
  if (checkZ && checkZ !== 0) {
    newPos.z = state.playerPos.z;
    state.velocity.z = 0;
  }

  state.playerPos.copy(newPos);

  // Не провалиться
  if (state.playerPos.y < -10) {
    state.playerPos.set(0, 8, 0);
    state.velocity.set(0, 0, 0);
  }
}

function updateCamera() {
  const eye = new THREE.Vector3(
    state.playerPos.x + Math.sin(state.cameraAngleY) * Math.cos(state.cameraAngleX) * state.cameraDist,
    state.playerPos.y + 1.4 + Math.sin(state.cameraAngleX) * state.cameraDist,
    state.playerPos.z + Math.cos(state.cameraAngleY) * Math.cos(state.cameraAngleX) * state.cameraDist,
  );
  camera.position.copy(eye);
  camera.lookAt(state.playerPos.x, state.playerPos.y + 1, state.playerPos.z);
}

// ─── Пуск ───
function init() {
  generateWorld();
  rebuildWorld();
  state.worldNeedsUpdate = false;
  document.getElementById('loading').classList.add('hidden');
}

function updateCoordDisplay() {
  const el = document.getElementById('coord-display');
  el.textContent = `X:${Math.floor(state.playerPos.x)} Y:${Math.floor(state.playerPos.y)} Z:${Math.floor(state.playerPos.z)}`;
}

function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();

  updatePlayer(dt);
  updateCamera();
  updateCoordDisplay();

  if (state.worldNeedsUpdate) {
    rebuildWorld();
    state.worldNeedsUpdate = false;
  }

  renderer.render(scene, camera);
}

init();
animate();
