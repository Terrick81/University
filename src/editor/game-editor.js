import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Seating, MAX_CHAIRS } from './seating.js';
import { LayoutEditor } from './layout-editor.js';

// Расширение загружается ДО main.js и настраивает существующие классы.
const CROWD_KEY = 'university.crowd.enabled.v1';

function box(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

function merge(parts) {
  const geometry = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  if (!geometry) throw new Error('Не удалось собрать геометрию стула.');
  return geometry;
}

function rod(a, b, radius = 0.012) {
  const start = new THREE.Vector3(...a);
  const end = new THREE.Vector3(...b);
  const direction = end.clone().sub(start);
  const geometry = new THREE.CylinderGeometry(
    radius, radius, direction.length(), 8
  );
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0), direction.normalize()
  ));
  return geometry.translate(...start.add(end).multiplyScalar(0.5).toArray());
}

function stableRandom(id) {
  let value = 2166136261;
  for (const char of String(id)) {
    value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  }
  return (value >>> 0) / 4294967295;
}

function createInstances(geometry, material) {
  const mesh = new THREE.InstancedMesh(geometry, material, MAX_CHAIRS);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}

function installChair(seating) {
  if (seating.gameModelReady) return;
  seating.gameModelReady = true;

  // X — ширина, Y — высота, Z — глубина.
  // Перед стула направлен в -Z. Верх сиденья строго на 0.46 м.
  const upholstery = [
    box(0.44, 0.055, 0.44, 0, 0.4325, 0),
    box(0.44, 0.44, 0.045, 0, 0.67, 0.2475)
  ];
  const frame = [];

  for (const side of [-1, 1]) {
    const x = side * 0.20;
    frame.push(rod([x, 0.012, -0.245], [x, 0.425, -0.19]));
    frame.push(rod([x, 0.012, 0.25], [x, 0.66, 0.235]));

    // Внешний габарит подлокотников: 0.58 м.
    upholstery.push(box(0.035, 0.026, 0.36,
      side * 0.2725, 0.667, 0.015));
    frame.push(rod(
      [side * 0.215, 0.425, -0.17],
      [side * 0.2725, 0.654, -0.15], 0.009
    ));
    frame.push(rod(
      [side * 0.2725, 0.654, 0.18],
      [side * 0.215, 0.64, 0.235], 0.009
    ));
  }

  const oldSeatGeometry = seating.seats.geometry;
  const oldFrameGeometry = seating.frames.geometry;
  seating.seats.geometry = merge(upholstery);
  seating.frames.geometry = merge(frame);
  oldSeatGeometry.dispose();
  oldFrameGeometry.dispose();

  seating.frames.material.color.set('#9b9b93');
  seating.frames.material.metalness = 0.72;
  seating.frames.material.roughness = 0.32;

  seating.crowd = new THREE.Group();
  seating.crowd.name = 'SeatedCrowd';
  seating.root.add(seating.crowd);

  seating.crowdBodies = createInstances(
    new THREE.CapsuleGeometry(0.12, 0.25, 4, 8),
    new THREE.MeshStandardMaterial({ roughness: 0.95 })
  );
  seating.crowdHeads = createInstances(
    new THREE.SphereGeometry(0.10, 10, 8),
    new THREE.MeshStandardMaterial({ roughness: 0.9 })
  );
  seating.crowd.add(seating.crowdBodies, seating.crowdHeads);

  try {
    seating.crowdEnabled = localStorage.getItem(CROWD_KEY) === '1';
  } catch {
    seating.crowdEnabled = false;
  }
}

function updateCrowd(seating) {
  const records = seating.visibleRecords;
  const enabled = seating.crowdEnabled;
  seating.crowd.visible = enabled;
  seating.crowdBodies.count = enabled ? records.length : 0;
  seating.crowdHeads.count = enabled ? records.length : 0;
  if (!enabled) return;

  const object = new THREE.Object3D();
  const color = new THREE.Color();
  const clothes = ['#546779', '#8b655b', '#586e59', '#716381', '#46505c'];
  const skin = ['#e7bd9c', '#c18e68', '#986849', '#704a36'];

  records.forEach((record, index) => {
    const random = stableRandom(record.id);
    // Условный рост стоя 1.55–1.95 м. В сцене человек сидит.
    const stature = 1.55 + random * 0.40;
    const scale = stature / 1.75;
    const bodyHeight = 0.49 * scale;
    const headRadius = 0.10 * scale;
    const localZ = -0.035;
    const x = record.x + Math.sin(record.yaw) * localZ;
    const z = record.z + Math.cos(record.yaw) * localZ;

    object.position.set(x, record.y + 0.46 + bodyHeight / 2, z);
    object.rotation.set(0, record.yaw, 0);
    object.scale.set(scale, scale, scale);
    object.updateMatrix();
    seating.crowdBodies.setMatrixAt(index, object.matrix);
    seating.crowdBodies.setColorAt(index,
      color.set(clothes[Math.floor(random * clothes.length) % clothes.length]));

    object.position.y = record.y + 0.46 + bodyHeight + headRadius + 0.015;
    object.updateMatrix();
    seating.crowdHeads.setMatrixAt(index, object.matrix);
    seating.crowdHeads.setColorAt(index,
      color.set(skin[Math.floor(random * 31) % skin.length]));
  });

  for (const mesh of [seating.crowdBodies, seating.crowdHeads]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }
}

const originalRebuild = Seating.prototype.rebuild;
Seating.prototype.rebuild = function () {
  installChair(this);
  originalRebuild.call(this);

  // Обычный стул — светлая обивка, подписной сохраняет свой цвет.
  const color = new THREE.Color();
  this.visibleRecords.forEach((record, index) => {
    this.seats.setColorAt(index, color.set(
      record.type === 'namedChair' ? record.color : '#d8d0bc'
    ));
  });
  if (this.seats.instanceColor) this.seats.instanceColor.needsUpdate = true;
  updateCrowd(this);
};

// Подпись переносится на новую спинку, а не остаётся внутри неё.
const originalMakeLabel = Seating.prototype.makeLabel;
Seating.prototype.makeLabel = function (record) {
  const label = originalMakeLabel.call(this, record);
  label.group.children.forEach((mesh, index) => {
    mesh.position.y = 0.78;
    mesh.position.z = index === 0 ? 0.224 : 0.271;
  });
  return label;
};

// Новая установка разрешена только на основной пол.
const originalCanPlace = Seating.prototype.canPlace;
Seating.prototype.canPlace = function (records, excluded) {
  if (records.some(record => Math.abs(record.y) > 0.015)) return false;
  return originalCanPlace.call(this, records, excluded);
};

function button(parent, text, action, className = '') {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.className = className;
  element.onclick = action;
  parent.append(element);
  return element;
}

function section(parent, className, title) {
  const element = document.createElement('section');
  element.className = className;
  if (title) {
    const heading = document.createElement('strong');
    heading.textContent = title;
    element.append(heading);
  }
  parent.append(element);
  return element;
}

const originalBuildUI = LayoutEditor.prototype.buildUI;
LayoutEditor.prototype.buildUI = function () {
  originalBuildUI.call(this);

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./game-editor.css', import.meta.url).href;
  document.head.append(css);

  // Сохраняем обработчики исходного редактора, переставляем их элементы.
  const buttons = [...this.panel.querySelectorAll('button')];
  const help = this.panel.querySelector('small');
  const propertyLabels = [this.angle, this.color, this.text]
    .map(field => field.closest('label'));

  this.floorSelect.closest('label').remove();
  this.floorSelect.value = '0';
  this.level = 0;
  this.typeSelect.closest('label').remove();

  this.panel.replaceChildren();
  this.panel.classList.add('game-editor');
  const top = section(this.panel, 'ge-top');
  const title = document.createElement('strong');
  title.textContent = 'РЕЖИМ РАССАДКИ';
  top.append(title);
  const tools = section(this.panel, 'ge-tools');
  const inspector = section(this.panel, 'ge-inspector', 'СВОЙСТВА');
  const catalog = section(this.panel, 'ge-catalog', 'ПОСТАВИТЬ ПРЕДМЕТ');
  const footer = section(this.panel, 'ge-footer');

  const names = [
    ['Вернуться', '← В зал', top],
    ['Выделение /', '↖ Выбрать / двигать', tools],
    ['Выделить весь', 'Выбрать всё', tools],
    ['Копировать', 'Копировать', tools],
    ['Вставить', 'Вставить', tools],
    ['↶', '↶ 15°', tools],
    ['↷', '↷ 15°', tools],
    ['Удалить', 'Удалить', tools],
    ['Отменить', '↶ Отмена', tools],
    ['Повторить', '↷ Повтор', tools],
    ['Экспорт', 'Экспорт JSON', top],
    ['Сохранить', 'Сохранить', top],
    ['Задать направление', 'Применить угол', inspector],
    ['Применить цвет', 'Применить цвет и подпись', inspector]
  ];

  propertyLabels.forEach(label => inspector.append(label));
  buttons.forEach(element => {
    const match = names.find(([prefix]) => element.textContent.startsWith(prefix));
    if (!match) return;
    element.textContent = match[1];
    match[2].append(element);
  });

  if (!buttons.some(element => element.textContent === 'Сохранить')) {
    button(top, 'Сохранить', () => {
      this.storage.schedule();
      this.storage.flush();
      this.notify(this.storage.dirty
        ? 'Сохранение недоступно. Используй экспорт JSON.'
        : 'Рассадка сохранена.');
    });
  }

  this.objectButtons = new Map();
  for (const [type, text] of [
    ['chair', 'СТУЛ\n58 × 54 см'],
    ['namedChair', 'СТУЛ С ПОДПИСЬЮ\nЦвет + название']
  ]) {
    const item = button(catalog, text, () => {
      if (this.flying) return;
      this.cancelDrag();
      this.seating.selected.clear();
      this.typeSelect.value = type;
      this.mode = 'add';
      this.refresh();
    }, 'ge-object');
    this.objectButtons.set(type, item);
  }

  footer.append(this.status);
  if (help) {
    help.textContent = 'ЛКМ — выбор/установка · Shift+клик — группа · ' +
      'Пустое место + протяжка — рамка · Перетаскивание — перенос · ' +
      'ПКМ — сдвиг плана · Колесо — масштаб · R — поворот';
    footer.append(help);
  }

  // Переключатель остаётся доступен и в прогулке, и в режиме схемы.
  this.crowdButton = button(document.body, 'Толпа: выкл.', () => {
    if (!this.seating.gameModelReady) this.seating.rebuild();
    this.seating.crowdEnabled = !this.seating.crowdEnabled;
    try {
      localStorage.setItem(CROWD_KEY, this.seating.crowdEnabled ? '1' : '0');
    } catch { /* Сама визуализация работает и без localStorage. */ }
    this.seating.rebuild();
    this.updateCrowdButton();
  }, 'ge-crowd');
}

LayoutEditor.prototype.updateCrowdButton = function () {
  this.crowdButton.textContent = this.seating.crowdEnabled
    ? '● Толпа: вкл.' : '○ Толпа: выкл.';
  this.crowdButton.setAttribute('aria-pressed', String(!!this.seating.crowdEnabled));
};

const originalRefresh = LayoutEditor.prototype.refresh;
LayoutEditor.prototype.refresh = function () {
  originalRefresh.call(this);
  if (!this.objectButtons) return;
  for (const [type, element] of this.objectButtons) {
    const active = this.mode === 'add' && this.typeSelect.value === type;
    element.classList.toggle('active', active);
    element.setAttribute('aria-pressed', String(active));
  }
  this.updateCrowdButton();
};

// Плоские проекции архитектуры на плане.
function rectangle(group, bounds, fill, opacity, height, outline) {
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  if (width <= 0.01 || depth <= 0.01) return;
  const x = (bounds.minX + bounds.maxX) / 2;
  const z = (bounds.minZ + bounds.maxZ) / 2;

  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({
      color: fill, transparent: opacity < 1, opacity,
      depthWrite: false, side: THREE.DoubleSide
    })
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.set(x, height, z);
  group.add(plane);

  const points = [
    [bounds.minX, height + 0.002, bounds.minZ],
    [bounds.maxX, height + 0.002, bounds.minZ],
    [bounds.maxX, height + 0.002, bounds.maxZ],
    [bounds.minX, height + 0.002, bounds.maxZ]
  ].map(point => new THREE.Vector3(...point));
  const line = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: outline })
  );
  group.add(line);
}

function makeArchitecture(editor) {
  const group = new THREE.Group();
  group.name = 'SchematicArchitecture';
  const environment = editor.environment;
  const balconyFloor = environment.measurements.balconyFloor;
  const underside = environment.measurements.balconyUnderside;

  // Плиты балкона: проекция их реального мирового габарита.
  environment.staticRoot.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3();
  environment.staticRoot.traverse(mesh => {
    if (!mesh.isMesh) return;
    bounds.setFromObject(mesh);
    const height = bounds.max.y - bounds.min.y;
    const width = bounds.max.x - bounds.min.x;
    const depth = bounds.max.z - bounds.min.z;
    if (
      Math.abs(bounds.max.y - balconyFloor) < 0.12 &&
      Math.abs(bounds.min.y - underside) < 0.12 &&
      height > 0.1 && width > 0.5 && depth > 0.5
    ) {
      rectangle(group, {
        minX: bounds.min.x, maxX: bounds.max.x,
        minZ: bounds.min.z, maxZ: bounds.max.z
      }, '#7bbad8', 0.12, 0.025, '#73b5d5');
    }
  });

  // Колонны/стены и ступени берутся из физической геометрии.
  for (const obstacle of environment.colliders) {
    if (!['minX', 'maxX', 'minZ', 'maxZ', 'minY', 'maxY']
      .every(key => Number.isFinite(obstacle[key]))) continue;
    if (obstacle.maxY <= 0.02) continue;
    if (obstacle.minY >= balconyFloor - 0.1) continue;

    const reachesFloor = obstacle.minY <= 0.1;
    const tall = obstacle.maxY > 1.5;
    const isSlab = Math.abs(obstacle.minY - underside) < 0.12;
    if (isSlab) continue;

    if (tall && reachesFloor) {
      rectangle(group, obstacle, '#34495c', 1, 0.06, '#a3c6d9');
    } else if (obstacle.maxY <= balconyFloor + 0.05) {
      // Отдельные прямоугольники ступеней образуют схематичную лестницу.
      rectangle(group, obstacle, '#6d7f89', 0.28, 0.045, '#a8b8c2');
    }
  }

  rectangle(group, environment.bounds, '#24343f', 0.03, 0.012, '#b8cbd5');
  environment.scene.add(group);
  return group;
}

const originalCutaway = LayoutEditor.prototype.cutaway;
LayoutEditor.prototype.cutaway = function () {
  this.level = 0;
  this.center.y = 0;
  originalCutaway.call(this);
  if (!this.architecturePlan) this.architecturePlan = makeArchitecture(this);
  this.architecturePlan.visible = true;
};

const originalOpen = LayoutEditor.prototype.open;
LayoutEditor.prototype.open = function (source) {
  this.level = 0;
  this.floorSelect.value = '0';
  originalOpen.call(this, source);
};

const originalClose = LayoutEditor.prototype.close;
LayoutEditor.prototype.close = function () {
  originalClose.call(this);
  if (this.architecturePlan) this.architecturePlan.visible = false;
  this.graphics.invalidateShadows();
};