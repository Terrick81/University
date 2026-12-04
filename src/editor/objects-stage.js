import './editor-interaction.js';
import * as THREE from 'three';
import { Seating, OBJECT_TYPES, MAX_CHAIRS } from './seating.js';
import { LayoutEditor } from './layout-editor.js';

const P = LayoutEditor.prototype;
const isChair = d => d.type === 'chair' || d.type === 'namedChair';
const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
const templates = new Map();

const neutral = new THREE.MeshStandardMaterial({
  color: '#777b7e',
  metalness: 0.65,
  roughness: 0.35
});
const fabric = new THREE.MeshStandardMaterial({
  color: '#d8d0bc',
  roughness: 0.95
});
const white = new THREE.MeshStandardMaterial({
  color: '#f5f5ef',
  roughness: 0.95
});
const black = new THREE.MeshStandardMaterial({
  color: '#252b32',
  roughness: 0.8
});
const skin = new THREE.MeshStandardMaterial({
  color: '#d8ab87',
  roughness: 0.9
});
const previewMaterial = new THREE.MeshBasicMaterial({
  color: '#65e6bc',
  transparent: true,
  opacity: 0.5,
  depthWrite: false
});

function box(group, size, position, material, tint = false) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(...size),
    material
  );
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.tint = tint;
  group.add(mesh);
  return mesh;
}

function capsule(group, radius, length, position, material, tint) {
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(radius, length, 4, 8),
    material
  );
  mesh.position.set(...position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.tint = !!tint;
  group.add(mesh);
  return mesh;
}

function template(type) {
  if (templates.has(type)) return templates.get(type);

  const group = new THREE.Group();

  if (type === 'divider') {
    // Полный внешний габарит: 1.46 × 1.90 м.
    box(group, [1.40, 1.78, 0.045], [0, 0.97, 0], fabric, true);
    for (const side of [-1, 1]) {
      box(group, [0.03, 1.90, 0.035],
        [side * 0.715, 0.95, 0], neutral);
      box(group, [0.075, 0.04, 0.60],
        [side * 0.59, 0.02, 0], neutral);
    }
    box(group, [1.40, 0.03, 0.035], [0, 1.885, 0], neutral);
    box(group, [1.40, 0.03, 0.035], [0, 0.065, 0], neutral);
  }

  if (type === 'screen') {
    // Полотно 2.42 × 1.38 м; нижняя кромка на 0.70 м.
    box(group, [2.42, 1.38, 0.025], [0, 1.39, 0], white);
    for (const side of [-1, 1]) {
      box(group, [0.04, 1.46, 0.04],
        [side * 1.23, 1.39, 0], black);
      box(group, [2.42, 0.04, 0.04],
        [0, 1.39 + side * 0.71, 0], black);
    }
    box(group, [0.045, 2.08, 0.045],
      [0, 1.04, 0.065], neutral);
    box(group, [0.85, 0.045, 0.07],
      [0, 0.025, 0.065], neutral);
    box(group, [0.07, 0.045, 0.80],
      [0, 0.025, 0], neutral);
  }

  if (type === 'person') {
    // Условная фигура ростом 1.80 м, лицом в -Z.
    capsule(group, 0.19, 0.35, [0, 1.14, 0], fabric, true);
    for (const side of [-1, 1]) {
      capsule(group, 0.075, 0.61,
        [side * 0.105, 0.43, 0], black);
      capsule(group, 0.065, 0.43,
        [side * 0.245, 1.12, 0], fabric, true);
      box(group, [0.15, 0.09, 0.27],
        [side * 0.105, 0.045, -0.055], black);
    }
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 10), skin
    );
    head.position.set(0, 1.65, -0.01);
    head.scale.set(0.11, 0.15, 0.12);
    head.castShadow = true;
    group.add(head);
  }

  templates.set(type, group);
  return group;
}

function objectModel(type, ghost = false) {
  const group = template(type).clone(true);
  group.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (ghost) {
      mesh.material = previewMaterial;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
    } else if (mesh.userData.tint) {
      mesh.material = mesh.material.clone();
      mesh.userData.ownedMaterial = true;
    }
  });
  return group;
}

function disposeModel(group) {
  group.traverse(mesh => {
    if (mesh.userData.ownedMaterial) mesh.material.dispose();
  });
  group.removeFromParent();
}

function positionModel(group, record) {
  group.position.set(record.x, record.y, record.z);
  group.rotation.set(0, record.yaw, 0);
  group.traverse(mesh => {
    if (mesh.isMesh && mesh.userData.ownedMaterial) {
      mesh.material.color.set(record.color);
    }
  });
}

// Разрешённые поверхности: партер и сцена.
// Верхние этажи и ступени не становятся местами установки.
function surfaceY(navigation, x, z) {
  const heights = navigation.floorsAt(x, z);
  const stage = heights.find(y => Math.abs(y - 0.4) < 0.015);
  if (stage !== undefined) return stage;
  return heights.some(y => Math.abs(y) < 0.015) ? 0 : null;
}

function settle(navigation, records) {
  return records.map(record => {
    const y = surfaceY(navigation, record.x, record.z);
    return { ...record, y: y ?? record.y };
  });
}

// Сохраняем индексы исходного InstancedMesh:
// скрываем стулья и зрителей в ячейках новых типов объектов.
const originalRebuild = Seating.prototype.rebuild;
Seating.prototype.rebuild = function () {
  const savedLevel = this.level;
  this.level = null;
  try {
    originalRebuild.call(this);
  } finally {
    this.level = savedLevel;
  }

  this.extraModels ??= new Map();
  const alive = new Set(this.records.filter(d => !isChair(d)).map(d => d.id));

  for (const [id, entry] of this.extraModels) {
    if (!alive.has(id)) {
      disposeModel(entry.group);
      this.extraModels.delete(id);
    }
  }

  const dummy = new THREE.Object3D();
  this.marks.count = 0;

  this.visibleRecords.forEach((record, index) => {
    if (!isChair(record)) {
      for (const mesh of [
        this.seats, this.frames,
        this.crowdBodies, this.crowdHeads, this.crowdLegs
      ]) {
        if (mesh && index < mesh.count) {
          mesh.setMatrixAt(index, hiddenMatrix);
        }
      }

      let entry = this.extraModels.get(record.id);
      if (entry && entry.type !== record.type) {
        disposeModel(entry.group);
        this.extraModels.delete(record.id);
        entry = null;
      }
      if (!entry) {
        entry = {
          type: record.type,
          group: objectModel(record.type)
        };
        entry.group.userData.recordId = record.id;
        this.root.add(entry.group);
        this.extraModels.set(record.id, entry);
      }
      positionModel(entry.group, record);
    }

    if (savedLevel !== null && this.selected.has(record.id)) {
      const radius = OBJECT_TYPES[record.type].radius;
      dummy.position.set(record.x, record.y + 0.015, record.z);
      dummy.rotation.set(0, record.yaw, 0);
      dummy.scale.set(radius * 2 / 0.58, 1, radius * 2 / 0.58);
      dummy.updateMatrix();
      this.marks.setMatrixAt(this.marks.count++, dummy.matrix);
    }
  });

  for (const mesh of [
    this.seats, this.frames, this.marks,
    this.crowdBodies, this.crowdHeads, this.crowdLegs
  ]) {
    if (!mesh) continue;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
  this.graphics.invalidateShadows();
};

// Консервативная проверка по окружности внешнего габарита.
// Для широких объектов оставляет запас по краям.
Seating.prototype.canPlace = function (records, excluded = new Set()) {
  const previousIgnore = this.ignore;
  this.ignore = true;
  try {
    const others = this.records.filter(d => !excluded.has(d.id));
    for (let i = 0; i < records.length; i++) {
      const d = records[i];
      const spec = OBJECT_TYPES[d.type];
      if (!spec) return false;

      const y = surfaceY(this.navigation, d.x, d.z);
      if (y === null || Math.abs(d.y - y) > 0.015) return false;

      for (let n = 0; n < 16; n++) {
        const angle = n * Math.PI / 8;
        const x = d.x + Math.cos(angle) * spec.radius;
        const z = d.z + Math.sin(angle) * spec.radius;
        if (surfaceY(this.navigation, x, z) !== y) return false;
      }

      if (!this.navigation.bodyIsFree({
        x: d.x, z: d.z,
        radius: spec.radius,
        floorY: d.y,
        height: spec.height
      })) return false;

      for (const other of [...others, ...records.slice(0, i)]) {
        const otherSpec = OBJECT_TYPES[other.type];
        const verticalOverlap =
          d.y < other.y + otherSpec.height &&
          other.y < d.y + spec.height;
        if (verticalOverlap &&
            Math.hypot(d.x - other.x, d.z - other.z) <
            spec.radius + otherSpec.radius - 1e-6) {
          return false;
        }
      }
    }
    return true;
  } finally {
    this.ignore = previousIgnore;
  }
};

P.makePlacementCheck = function (excluded = new Set()) {
  return records => {
    const positioned = settle(this.seating.navigation, records);
    const valid = this.seating.canPlace(positioned, excluded);
    if (valid) {
      records.forEach((record, index) => {
        record.y = positioned[index].y;
      });
    }
    return valid;
  };
};

const originalBuildUI = P.buildUI;
P.buildUI = function () {
  originalBuildUI.call(this);
  const catalog = this.panel.querySelector('.ge-catalog');

  for (const type of ['divider', 'screen', 'person']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ge-object';
    button.textContent = OBJECT_TYPES[type].title;
    button.onclick = () => {
      if (this.flying) return;
      this.typeSelect.value = type;
      this.seating.selected.clear();
      this.setMode('add');
    };
    catalog.insertBefore(button, this.eraseButton);
    this.objectButtons.set(type, button);
  }

  const colorLabel = this.color.closest('label');
  if (colorLabel?.firstChild?.nodeType === Node.TEXT_NODE) {
    colorLabel.firstChild.textContent = 'Цвет выделенных объектов';
  }
};

// Луч сначала проверяет сцену, затем основной пол.
P.point = function (event) {
  const rect = this.canvas.getBoundingClientRect();
  this.ray.setFromCamera(new THREE.Vector2(
    (event.clientX - rect.left) / rect.width * 2 - 1,
    1 - (event.clientY - rect.top) / rect.height * 2
  ), this.camera);

  for (const y of [0.4, 0]) {
    const point = this.ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -y),
      new THREE.Vector3()
    );
    if (point && surfaceY(
      this.seating.navigation, point.x, point.z
    ) === y) return point;
  }
  return null;
};

const originalPlacementAt = P.placementAt;
P.placementAt = function (point) {
  return settle(
    this.seating.navigation,
    originalPlacementAt.call(this, point)
  );
};

// Выбор как инстансных стульев, так и отдельных моделей.
P.hit = function (event) {
  this.point(event);
  this.seating.root.updateWorldMatrix(true, true);
  const targets = [this.seating.seats, this.seating.frames];
  for (const entry of this.seating.extraModels?.values() ?? []) {
    targets.push(entry.group);
  }

  for (const hit of this.ray.intersectObjects(targets, true)) {
    if (hit.object === this.seating.seats ||
        hit.object === this.seating.frames) {
      const record = this.seating.visibleRecords[hit.instanceId];
      if (record && isChair(record)) return record.id;
    } else {
      let node = hit.object;
      while (node && node !== this.seating.root) {
        if (node.userData.recordId) return node.userData.recordId;
        node = node.parent;
      }
    }
  }
  return null;
};

// Предпросмотр сохраняет форму выбранного объекта.
const originalShowProposal = P.showProposal;
P.showProposal = function (records, valid) {
  originalShowProposal.call(this, records, valid);

  this.extraGhosts ??= [];
  records.forEach((record, index) => {
    if (!isChair(record)) {
      for (const mesh of this.ghostMeshes) {
        if (index < mesh.count) mesh.setMatrixAt(index, hiddenMatrix);
      }
    }
  });
  for (const mesh of this.ghostMeshes) {
    mesh.instanceMatrix.needsUpdate = true;
  }

  const extras = records.filter(d => !isChair(d));
  while (this.extraGhosts.length > extras.length) {
    this.extraGhosts.pop().group.removeFromParent();
  }

  extras.forEach((record, index) => {
    let entry = this.extraGhosts[index];
    if (!entry || entry.type !== record.type) {
      entry?.group.removeFromParent();
      entry = {
        type: record.type,
        group: objectModel(record.type, true)
      };
      this.extraGhosts[index] = entry;
      this.ghost.add(entry.group);
    }
    positionModel(entry.group, record);
  });

  previewMaterial.color.set(valid ? '#65e6bc' : '#ff665f');
};

// Финальная проверка защищает от устаревшего предпросмотра.
const originalPlace = P.place;
P.place = function (...args) {
  if (this.previewValid && this.proposal) {
    const positioned = settle(this.seating.navigation, this.proposal);
    if (this.seating.records.length + positioned.length > MAX_CHAIRS ||
        !this.seating.canPlace(positioned)) {
      this.previewValid = false;
    } else {
      this.proposal = positioned;
    }
  }
  return originalPlace.apply(this, args);
};