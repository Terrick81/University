import './game-editor.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Seating, MAX_CHAIRS } from './seating.js';
import { LayoutEditor } from './layout-editor.js';

const P = LayoutEditor.prototype;
const snap = (value, step) => Math.round(value / step) * step;
const uid = () => globalThis.crypto?.randomUUID?.() ??
  `chair-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const selected = editor => editor.seating.records.filter(
  item => editor.seating.selected.has(item.id)
);
function center(records) {
  const result = { x: 0, z: 0 };
  if (!records.length) return result;
  records.forEach(item => { result.x += item.x; result.z += item.z; });
  result.x /= records.length; result.z /= records.length;
  return result;
}
function random(id) {
  let value = 2166136261;
  for (const char of String(id)) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return (value >>> 0) / 4294967296;
}
function makeButton(parent, text, action) {
  const element = document.createElement('button');
  element.type = 'button'; element.textContent = text;
  element.onclick = action; parent.append(element);
  return element;
}
function cursor(symbol, fallback) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><text x="3" y="25" font-size="25" fill="white" stroke="black" stroke-width="0.5">${symbol}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 16 16, ${fallback}`;
}
const ERASE_CURSOR = cursor('▤', 'crosshair');
const ROTATE_CURSOR = cursor('⟳', 'crosshair');

// ---------- Толпа и цвет всех стульев ----------
const baseRebuild = Seating.prototype.rebuild;
Seating.prototype.rebuild = function () {
  baseRebuild.call(this);

  const object = new THREE.Object3D();
  const color = new THREE.Color();
  this.visibleRecords.forEach((item, index) => {
    this.seats.setColorAt(index, color.set(item.color));
  });
  if (this.seats.instanceColor) this.seats.instanceColor.needsUpdate = true;

  if (!this.crowdBodies) return;
  if (!this.proportionalPeople) {
    this.proportionalPeople = true;
    this.crowdBodies.geometry.dispose();
    // Полная высота базовой капсулы — 1 м; масштаб задаёт габарит торса.
    this.crowdBodies.geometry = new THREE.CapsuleGeometry(0.25, 0.5, 3, 8);
    this.crowdHeads.geometry.dispose();
    this.crowdHeads.geometry = new THREE.SphereGeometry(1, 10, 8);

    const parts = [];
    for (const side of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(0.16, 0.15, 0.39)
        .translate(side * 0.105, 0.50, -0.15));
      parts.push(new THREE.BoxGeometry(0.13, 0.36, 0.14)
        .translate(side * 0.105, 0.22, -0.33));
      parts.push(new THREE.BoxGeometry(0.14, 0.07, 0.25)
        .translate(side * 0.105, 0.045, -0.39));
    }
    const geometry = mergeGeometries(parts);
    parts.forEach(part => part.dispose());
    this.crowdLegs = new THREE.InstancedMesh(geometry,
      new THREE.MeshStandardMaterial({ color: '#303a47', roughness: 0.95 }),
      MAX_CHAIRS);
    this.crowdLegs.frustumCulled = false;
    this.crowd.add(this.crowdLegs);
  }
  this.crowdLegs.count = this.crowdEnabled ? this.visibleRecords.length : 0;
  if (!this.crowdEnabled) return;

  this.visibleRecords.forEach((item, index) => {
    const r = random(item.id);
    const width = 0.42 + random(item.id + ':width') * 0.12;
    const torsoHeight = 0.57 + r * 0.15;
    const headHeight = 0.23 + r * 0.04;
    const localZ = -0.015;
    const x = item.x + Math.sin(item.yaw) * localZ;
    const z = item.z + Math.cos(item.yaw) * localZ;
    object.rotation.set(0, item.yaw, 0);
    object.position.set(x, item.y + 0.49 + torsoHeight / 2, z);
    object.scale.set(width / 0.5, torsoHeight, 0.29 / 0.5);
    object.updateMatrix();
    this.crowdBodies.setMatrixAt(index, object.matrix);

    object.position.y = item.y + 0.49 + torsoHeight + headHeight / 2;
    object.scale.set(0.092 + r * 0.012, headHeight / 2, 0.105 + r * 0.01);
    object.updateMatrix();
    this.crowdHeads.setMatrixAt(index, object.matrix);

    object.position.set(item.x, item.y, item.z);
    object.scale.set(0.94 + r * 0.12, 1, 1);
    object.updateMatrix();
    this.crowdLegs.setMatrixAt(index, object.matrix);
  });
  for (const mesh of [this.crowdBodies, this.crowdHeads, this.crowdLegs]) {
    mesh.instanceMatrix.needsUpdate = true;
  }
};

// ---------- Интерфейс ----------
const oldBuildUI = P.buildUI;
P.buildUI = function () {
  oldBuildUI.call(this);
  this.snapStep = 0.1;
  this.pendingPointer = null;
  this.lastPointer = null;
  this.proposal = null;
  this.previewValid = false;
  this.colorBefore = null;

  const catalog = this.panel.querySelector('.ge-catalog');
  const tools = this.panel.querySelector('.ge-tools');
  const inspector = this.panel.querySelector('.ge-inspector');
  catalog.querySelector('strong')?.remove();

  for (const [type, element] of this.objectButtons) {
    element.textContent = type === 'chair' ? 'Стул' : 'Стул с подписью';
    element.onclick = () => {
      this.setMode('add');
      this.typeSelect.value = type;
      this.seating.selected.clear();
      this.refresh();
    };
  }
  for (const element of [...tools.querySelectorAll('button')]) {
    if (element.textContent.includes('Удалить')) element.remove();
    else if (element.textContent.includes('Выбрать /')) {
      element.onclick = () => this.setMode('select');
    }
  }
  this.eraseButton = makeButton(catalog, '🗑', () => this.setMode('erase'));
  this.eraseButton.title = 'Удаление: клик или рамка. Отмена — Ctrl+Z';
  this.eraseButton.setAttribute('aria-label', 'Режим удаления');

  // Старый абсолютный угол для каждого стула не соответствует вращению группы.
  this.angle.closest('label')?.remove();
  for (const element of [...inspector.querySelectorAll('button')]) {
    if (/угол|цвет и подпись/i.test(element.textContent)) element.remove();
  }
  const colorLabel = this.color.closest('label');
  if (colorLabel?.firstChild?.nodeType === Node.TEXT_NODE) {
    colorLabel.firstChild.textContent = 'Цвет выделенных стульев';
  }
  this.color.value = '#d8d0bc';
  this.color.oninput = () => {
    if (!this.seating.selected.size) return;
    this.colorBefore ??= this.seating.serialize();
    const value = this.color.value;
    this.seating.commit(this.seating.records.map(item =>
      this.seating.selected.has(item.id) ? { ...item, color: value } : item));
  };
  this.finishColor = () => {
    if (!this.colorBefore) return;
    this.undoStack.push(this.colorBefore);
    if (this.undoStack.length > 30) this.undoStack.shift();
    this.redoStack = []; this.colorBefore = null;
    this.refresh();
  };
  this.color.onchange = this.finishColor;
  this.color.onblur = this.finishColor;
  makeButton(inspector, 'Применить подпись', () => {
    const value = this.text.value.trim();
    this.modify(item => item.type === 'namedChair' ? { ...item, label: value } : item);
  });

  const label = document.createElement('label');
  label.textContent = 'Привязка';
  const step = document.createElement('select');
  for (const value of [0.05, 0.1, 0.2, 0.5]) {
    const option = document.createElement('option');
    option.value = value; option.textContent = `${value * 100} см`;
    step.append(option);
  }
  step.value = '0.1';
  step.onchange = () => { this.snapStep = Number(step.value); this.recheckPointer(); };
  label.append(step); inspector.append(label);
  const help = this.panel.querySelector('.ge-footer small');
  if (help) help.textContent = '✥ — перенос · ⟳ — поворот\nShift+клик — группа · ПКМ — сдвиг\nКолесо — масштаб · Ctrl+Z — отмена';

  this.handles = document.createElement('div');
  this.handles.className = 'interaction-handles';
  this.handles.hidden = true;
  document.body.append(this.handles);
  this.moveHandle = makeButton(this.handles, '✥', () => {});
  this.moveHandle.title = 'Переместить выделение';
  this.moveHandle.className = 'move-handle';
  this.rotateHandle = makeButton(this.handles, '⟳', () => {});
  this.rotateHandle.title = 'Вращать вокруг центра выделения';
  this.rotateHandle.className = 'rotate-handle';
  this.rotateHandle.style.cursor = ROTATE_CURSOR;
  this.moveHandle.onpointerdown = event => this.beginTransform(event, 'move');
  this.rotateHandle.onpointerdown = event => this.beginTransform(event, 'rotate');

  installStyles();
};

P.setMode = function (mode) {
  this.finishColor?.(); this.cancelDrag();
  this.mode = mode;
  this.proposal = null;
  if (this.ghost) this.ghost.visible = false;
  this.refresh(); this.recheckPointer();
};
P.recheckPointer = function () {
  if (this.lastPointer) this.pendingPointer = { ...this.lastPointer };
};
const oldRefresh = P.refresh;
P.refresh = function () {
  oldRefresh.call(this);
  if (!this.eraseButton) return;
  this.eraseButton.classList.toggle('active', this.mode === 'erase');
  this.canvas.style.cursor = this.mode === 'erase' ? ERASE_CURSOR : 'default';
  this.status.textContent = `Выделено: ${this.seating.selected.size} · Всего: ${this.seating.records.length}`;
  const records = selected(this);
  if (records.length && document.activeElement !== this.color) this.color.value = records[0].color;
  this.updateHandles();
};
P.pasteMode = function () {
  if (!this.clipboard.length) return this.notify('Сначала скопируй выделение.');
  this.setMode('paste');
};

// ---------- Проверка места и поиск ближайшей позиции ----------
// Пространственный индекс вместо перебора всех пар стульев при каждом движении.
P.makePlacementCheck = function (excluded = new Set()) {
  const cells = new Map();
  const key = (x, z) => `${Math.floor(x)},${Math.floor(z)}`;
  const put = (map, item) => {
    const k = key(item.x, item.z);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(item);
  };
  for (const item of this.seating.records) if (!excluded.has(item.id)) put(cells, item);
  const overlaps = (map, item) => {
    const x = Math.floor(item.x), z = Math.floor(item.z);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const other of map.get(`${x + dx},${z + dz}`) ?? []) {
        if (Math.abs(other.y - item.y) < 0.8 &&
          Math.hypot(other.x - item.x, other.z - item.z) < 0.68 - 1e-6) return true;
      }
    }
    return false;
  };
  const navigation = this.seating.navigation;
  return records => {
    const local = new Map();
    const previousIgnore = this.seating.ignore;
    this.seating.ignore = true;
    try {
      for (const item of records) {
        if (Math.abs(item.y) > 0.015) return false;
        if (overlaps(cells, item) || overlaps(local, item)) return false;
        for (let i = 0; i < 8; i++) {
          const angle = i * Math.PI / 4;
          if (!navigation.sameFloorAt(item.x + Math.cos(angle) * 0.34,
            item.z + Math.sin(angle) * 0.34, 0)) return false;
        }
        if (!navigation.bodyIsFree({ x: item.x, z: item.z, radius: 0.34,
          floorY: 0, height: 0.96 })) return false;
        put(local, item);
      }
      return true;
    } finally { this.seating.ignore = previousIgnore; }
  };
};
P.findPlacement = function (records, excluded = new Set()) {
  const check = this.makePlacementCheck(excluded);
  if (check(records)) return records;
  const step = this.snapStep;
  const radius = Math.floor(1.5 / step);
  const offsets = [];
  for (let x = -radius; x <= radius; x++) for (let z = -radius; z <= radius; z++) {
    const distance = x * x + z * z;
    if (distance && distance <= radius * radius) offsets.push({ x, z, distance });
  }
  offsets.sort((a, b) => a.distance - b.distance);
  // Ограничиваем число проверок для больших выделений.
  const limit = Math.max(12, Math.floor(60000 / Math.max(1, records.length)));
  for (const offset of offsets.slice(0, limit)) {
    const shifted = records.map(item => ({ ...item,
      x: item.x + offset.x * step, z: item.z + offset.z * step }));
    if (check(shifted)) return shifted;
  }
  return null;
};

// ---------- Полупрозрачная модель предпросмотра ----------
P.ensureGhost = function () {
  if (this.ghost) return;
  this.seating.rebuild();
  this.ghost = new THREE.Group();
  this.ghost.name = 'PlacementPreview';
  this.ghostMeshes = [this.seating.seats, this.seating.frames].map(source => {
    const mesh = new THREE.InstancedMesh(source.geometry,
      new THREE.MeshBasicMaterial({ color: '#65e6bc', transparent: true,
        opacity: 0.55, depthWrite: false }), MAX_CHAIRS);
    mesh.count = 0; mesh.frustumCulled = false;
    this.ghost.add(mesh); return mesh;
  });
  this.environment.scene.add(this.ghost);
};
P.showProposal = function (records, valid) {
  this.ensureGhost(); this.proposal = records; this.previewValid = valid;
  const object = new THREE.Object3D();
  for (const mesh of this.ghostMeshes) {
    mesh.count = Math.min(records.length, MAX_CHAIRS);
    mesh.material.color.set(valid ? '#65e6bc' : '#ff665f');
    records.slice(0, MAX_CHAIRS).forEach((item, index) => {
      object.position.set(item.x, item.y + 0.012, item.z);
      object.rotation.set(0, item.yaw, 0); object.updateMatrix();
      mesh.setMatrixAt(index, object.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  this.ghost.visible = true;
};
P.placementAt = function (point) {
  if (this.mode === 'paste') {
    const c = center(this.clipboard);
    const dx = snap(point.x - c.x, this.snapStep);
    const dz = snap(point.z - c.z, this.snapStep);
    return this.clipboard.map(item => ({ ...item, x: item.x + dx, z: item.z + dz, y: 0 }));
  }
  return [{ id: 'preview', type: this.typeSelect.value,
    x: snap(point.x, this.snapStep), z: snap(point.z, this.snapStep), y: 0,
    yaw: (Number(this.angle.value) || 0) * Math.PI / 180,
    color: this.color.value,
    label: this.typeSelect.value === 'namedChair' ? this.text.value.trim() : '' }];
};
P.previewAt = function (event) {
  const point = this.point(event);
  if (!point) return;
  const raw = this.placementAt(point);
  const fitsCount = this.seating.records.length + raw.length <= MAX_CHAIRS;
  const result = fitsCount ? this.findPlacement(raw) : null;
  this.showProposal(result ?? raw, !!result);
};
P.place = function () {
  if (!this.previewValid || !this.proposal) {
    this.notify('Вблизи курсора нет свободного места.'); return;
  }
  const records = this.proposal.map(item => ({ ...item, id: uid() }));
  this.commit([...this.seating.records, ...records]);
  this.seating.selected.clear();
  this.refresh(); this.recheckPointer();
};

// ---------- Манипуляторы переноса и вращения ----------
P.updateHandles = function () {
  if (!this.handles) return;
  const records = this.drag?.items ?? selected(this);
  const visible = this.active && !this.flying && this.mode === 'select' && records.length;
  this.handles.hidden = !visible;
  if (!visible) return;
  const c = center(this.drag?.lastGood ?? records);
  const projected = new THREE.Vector3(c.x, 0.95, c.z).project(this.camera);
  const rect = this.canvas.getBoundingClientRect();
  if (projected.z < -1 || projected.z > 1) { this.handles.hidden = true; return; }
  this.handles.style.left = `${rect.left + (projected.x + 1) * rect.width / 2}px`;
  this.handles.style.top = `${rect.top + (1 - projected.y) * rect.height / 2}px`;
};
P.beginTransform = function (event, kind) {
  if (!this.active || this.flying || event.button !== 0) return;
  event.preventDefault(); event.stopPropagation();
  this.finishColor?.(); this.cancelDrag();
  const items = selected(this).map(item => ({ ...item }));
  const point = this.point(event);
  if (!items.length || !point) return;
  const pivot = center(items);
  this.drag = { kind, items, pivot, start: point.clone(), before: this.seating.serialize(),
    ids: new Set(items.map(item => item.id)), lastGood: items,
    angle: Math.atan2(point.x - pivot.x, point.z - pivot.z), moved: false };
  event.currentTarget.setPointerCapture(event.pointerId);
  this.canvas.style.cursor = kind === 'move' ? 'move' : ROTATE_CURSOR;
};
P.transformAt = function (event) {
  const drag = this.drag;
  const point = this.point(event);
  if (!point) return;
  let raw;
  if (drag.kind === 'move') {
    const dx = snap(point.x - drag.start.x, this.snapStep);
    const dz = snap(point.z - drag.start.z, this.snapStep);
    raw = drag.items.map(item => ({ ...item, x: item.x + dx, z: item.z + dz }));
  } else {
    let angle = Math.atan2(point.x - drag.pivot.x, point.z - drag.pivot.z) - drag.angle;
    angle = snap(angle, (event.shiftKey ? 1 : 5) * Math.PI / 180);
    raw = rotateRecords(drag.items, drag.pivot, angle);
  }
  const result = this.findPlacement(raw, drag.ids);
  drag.moved = true;
  if (result) drag.lastGood = result;
  this.showProposal(result ?? raw, !!result);
};
function rotateRecords(records, pivot, angle) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return records.map(item => {
    const x = item.x - pivot.x, z = item.z - pivot.z;
    return { ...item, x: pivot.x + x * cos + z * sin,
      z: pivot.z - x * sin + z * cos, yaw: item.yaw + angle };
  });
}
P.rotate = function (degrees) {
  const items = selected(this);
  if (!items.length) return;
  const ids = new Set(items.map(item => item.id));
  const raw = rotateRecords(items, center(items), degrees * Math.PI / 180);
  const result = this.findPlacement(raw, ids);
  if (!result) return this.notify('Недостаточно места для поворота группы.');
  const replacements = new Map(result.map(item => [item.id, item]));
  this.commit(this.seating.records.map(item => replacements.get(item.id) ?? item));
};
P.cancelDrag = function () {
  this.drag = null; this.pendingPointer = null;
  if (this.marquee) this.marquee.hidden = true;
  if (this.ghost) this.ghost.visible = false;
  this.proposal = null; this.previewValid = false;
};
P.removeIds = function (ids) {
  if (!ids.size) return;
  this.commit(this.seating.records.filter(item => !ids.has(item.id)));
  this.seating.selected.clear(); this.refresh();
};

// ---------- Новые обработчики. Старые bind() не вызываются ----------
P.bind = function () {
  const canvas = this.canvas;
  canvas.addEventListener('contextmenu', event => { if (this.active) event.preventDefault(); });
  canvas.addEventListener('wheel', event => {
    if (!this.active) return;
    event.preventDefault();
    if (this.flying || this.drag) return;
    this.distance = THREE.MathUtils.clamp(this.distance * Math.exp(event.deltaY * 0.001), 4, 65);
    this.recheckPointer();
  }, { passive: false });

  canvas.addEventListener('pointerdown', event => {
    if (!this.active || this.flying) return;
    this.finishColor?.();
    const point = this.point(event); if (!point) return;
    event.preventDefault();
    if (event.button === 1 || event.button === 2) {
      this.drag = { kind: 'pan', start: point.clone(), center: this.center.clone() };
      canvas.setPointerCapture(event.pointerId); return;
    }
    if (event.button !== 0) return;
    if (this.mode === 'add' || this.mode === 'paste') {
      this.previewAt(event); this.place(); return;
    }
    const hit = this.hit(event);
    if (this.mode === 'select' && hit) {
      if (event.shiftKey) {
        if (this.seating.selected.has(hit)) this.seating.selected.delete(hit);
        else this.seating.selected.add(hit);
      } else if (!this.seating.selected.has(hit)) this.seating.selected = new Set([hit]);
      this.refresh(); return;
    }
    this.drag = { kind: 'box', x: event.clientX, y: event.clientY,
      endX: event.clientX, endY: event.clientY, hit,
      erase: this.mode === 'erase', additive: event.shiftKey,
      original: new Set(this.seating.selected) };
    canvas.setPointerCapture(event.pointerId);
  });

  window.addEventListener('pointermove', event => {
    if (!this.active || this.flying) return;
    if (!this.drag && event.target !== canvas) {
      if (this.ghost) this.ghost.visible = false;
      this.pendingPointer = null; this.lastPointer = null; return;
    }
    const data = { clientX: event.clientX, clientY: event.clientY, shiftKey: event.shiftKey };
    this.lastPointer = data; this.pendingPointer = data;
  });
  window.addEventListener('pointerup', event => {
    if (!this.active || !this.drag) return;
    this.processPointer(event);
    const drag = this.drag;
    if (drag.kind === 'move' || drag.kind === 'rotate') {
      if (drag.moved && drag.lastGood) {
        const map = new Map(drag.lastGood.map(item => [item.id, item]));
        this.commit(drag.before.map(item => map.get(item.id) ?? item));
      }
    } else if (drag.kind === 'box') {
      const small = Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5;
      const ids = small ? new Set(drag.hit ? [drag.hit] : []) : this.idsInBox(drag);
      if (drag.erase) this.removeIds(ids);
      else {
        this.seating.selected = drag.additive ? new Set([...drag.original, ...ids]) : ids;
      }
    }
    this.cancelDrag(); this.refresh();
  });
  window.addEventListener('pointercancel', () => { this.cancelDrag(); this.refresh(); });
  window.addEventListener('blur', () => { this.cancelDrag(); this.finishColor?.(); });
  document.addEventListener('keydown', event => {
    if (!this.active || this.flying || event.repeat) return;
    if (event.target instanceof Element && event.target.closest(
      'input,select,textarea,[contenteditable="true"]')) return;
    const command = event.ctrlKey || event.metaKey;
    if (command && event.code === 'KeyC') { event.preventDefault(); this.copy(); }
    else if (command && event.code === 'KeyV') { event.preventDefault(); this.pasteMode(); }
    else if (command && event.code === 'KeyZ') {
      event.preventDefault(); this.finishColor?.(); this.undo(event.shiftKey);
    } else if (command && event.code === 'KeyY') { event.preventDefault(); this.undo(true); }
    else if (command && event.code === 'KeyA') {
      event.preventDefault(); this.seating.selected = new Set(this.seating.visibleRecords.map(item => item.id));
      this.setMode('select');
    } else if (event.code === 'Delete') {
      event.preventDefault(); this.removeIds(new Set(this.seating.selected));
    } else if (event.code === 'KeyR') {
      event.preventDefault(); this.rotate(event.shiftKey ? -15 : 15);
    } else if (event.code === 'KeyV' && !command) this.setMode('select');
  });
};
P.idsInBox = function (drag) {
  const rect = this.canvas.getBoundingClientRect();
  const left = Math.min(drag.x, drag.endX), right = Math.max(drag.x, drag.endX);
  const top = Math.min(drag.y, drag.endY), bottom = Math.max(drag.y, drag.endY);
  return new Set(this.seating.visibleRecords.filter(item => {
    const p = new THREE.Vector3(item.x, item.y + 0.46, item.z).project(this.camera);
    const x = rect.left + (p.x + 1) * rect.width / 2;
    const y = rect.top + (1 - p.y) * rect.height / 2;
    return p.z >= -1 && p.z <= 1 && x >= left && x <= right && y >= top && y <= bottom;
  }).map(item => item.id));
};
P.processPointer = function (event) {
  this.pendingPointer = null;
  const drag = this.drag;
  if (!drag) {
    if (this.mode === 'add' || this.mode === 'paste') this.previewAt(event);
    return;
  }
  if (drag.kind === 'move' || drag.kind === 'rotate') return this.transformAt(event);
  if (drag.kind === 'pan') {
    const point = this.point(event);
    if (point) this.center.add(drag.start.clone().sub(point));
    return;
  }
  drag.endX = event.clientX; drag.endY = event.clientY;
  this.marquee.hidden = false;
  Object.assign(this.marquee.style, {
    left: `${Math.min(drag.x, drag.endX)}px`, top: `${Math.min(drag.y, drag.endY)}px`,
    width: `${Math.abs(drag.endX - drag.x)}px`, height: `${Math.abs(drag.endY - drag.y)}px`,
    borderColor: drag.erase ? '#ff746c' : '#75d9bd',
    background: drag.erase ? '#ff746c22' : '#75d9bd22'
  });
};

// ---------- Адаптивная сетка ----------
P.updateGrid = function () {
  const step = this.distance > 28 ? 1 : this.distance > 13 ? 0.5 : this.distance > 7 ? 0.2 : 0.1;
  if (step === this.gridStep) return;
  this.gridStep = step;
  const parent = this.grid.parent;
  parent?.remove(this.grid);
  this.grid.geometry.dispose();
  const materials = Array.isArray(this.grid.material) ? this.grid.material : [this.grid.material];
  materials.forEach(material => material.dispose());
  this.grid = new THREE.GridHelper(40, Math.round(40 / step), '#7d949e', '#7d949e');
  this.grid.position.y = 0.009;
  const nextMaterials = Array.isArray(this.grid.material) ? this.grid.material : [this.grid.material];
  nextMaterials.forEach(material => {
    material.transparent = true; material.opacity = 0.16; material.depthWrite = false;
  });
  this.grid.visible = this.active;
  this.environment.scene.add(this.grid);
};
const oldRender = P.render;
P.render = function (dt) {
  this.updateGrid();
  this.pointerTime = (this.pointerTime ?? 0) + dt;
  if (this.pendingPointer && !this.flying && this.pointerTime >= 1 / 30) {
    this.processPointer(this.pendingPointer); this.pointerTime = 0;
  }
  oldRender.call(this, dt);
  this.updateHandles();
};
const oldClose = P.close;
P.close = function () {
  this.finishColor?.(); this.cancelDrag();
  this.lastPointer = null;
  oldClose.call(this);
  this.handles.hidden = true; this.canvas.style.cursor = '';
};

function installStyles() {
  if (document.getElementById('interaction-css')) return;
  const style = document.createElement('style'); style.id = 'interaction-css';
  style.textContent = `
#layoutEditor.game-editor{position:fixed;inset:0;width:auto;height:auto;padding:0;display:block;overflow:visible;background:none;border:0;pointer-events:none;z-index:25}
#layoutEditor.game-editor[hidden]{display:none}
#layoutEditor.game-editor>section{position:absolute;pointer-events:auto;background:#111c29f5;border:1px solid #405064;border-radius:10px;padding:10px;box-shadow:0 6px 24px #0004}
#layoutEditor.game-editor .ge-top{left:12px;right:12px;top:12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ge-top>strong{margin-right:auto}
#layoutEditor.game-editor .ge-tools{left:12px;right:280px;top:82px;display:flex;gap:6px;flex-wrap:wrap}
#layoutEditor.game-editor .ge-inspector{right:12px;top:82px;width:250px;max-height:calc(100vh - 230px);overflow:auto;display:flex;flex-direction:column;gap:9px}
#layoutEditor.game-editor .ge-catalog{left:50%;right:auto;bottom:18px;transform:translateX(-50%);display:flex;align-items:center;gap:8px}
#layoutEditor.game-editor .ge-object{width:auto;min-width:110px;min-height:44px;white-space:normal;text-align:center}
#layoutEditor.game-editor .ge-footer{left:12px;right:auto;bottom:12px;width:245px;max-width:28vw;pointer-events:none;padding:9px 12px}
#layoutEditor .ge-footer small{display:block;white-space:pre-line;font-size:11px;line-height:1.55}
#layoutEditor .ge-footer p{margin:0 0 5px}
#layoutEditor button{border:1px solid #46566b;background:#233144;border-radius:7px;min-height:34px;padding:7px 10px;color:#e6edf5;cursor:pointer}
#layoutEditor button:hover{background:#344b63}
#layoutEditor button.active{border-color:#69dbb8;background:#214e46}
#layoutEditor label{display:grid;gap:6px}
#layoutEditor input,#layoutEditor select{width:100%;padding:7px;background:#101923;color:#eef5ff;border:1px solid #46566b;border-radius:6px}
.interaction-handles{position:fixed;width:0;height:0;z-index:24;pointer-events:none}
.interaction-handles[hidden]{display:none}
.interaction-handles button{position:absolute;width:40px;height:40px;padding:0;border-radius:50%;pointer-events:auto;border:2px solid #a9eadb;background:#133e36ed;color:white;font-size:28px;display:grid;place-items:center;box-shadow:0 2px 8px #0008;touch-action:none}
.interaction-handles .move-handle{left:-20px;top:-20px;cursor:move}
.interaction-handles .rotate-handle{left:42px;top:-20px;border-color:#ffc66d;background:#5d421bed}
.interaction-handles:before{content:'';position:absolute;left:18px;top:-1px;width:26px;height:2px;background:#ffc66d}
.ge-crowd{position:fixed;right:16px;bottom:18px;z-index:28;background:#1c3041;border:1px solid #6b8a9d;border-radius:9px;padding:11px 16px;color:#eaf5ff;cursor:pointer}
.ge-crowd[aria-pressed=true]{background:#24574c}
body:has(#tablet:not([hidden])) .ge-crowd{display:none}
@media(max-width:850px){
 #layoutEditor.game-editor .ge-footer{bottom:82px;max-width:45vw;width:225px}
 #layoutEditor.game-editor .ge-catalog{left:12px;transform:none}
 #layoutEditor.game-editor .ge-inspector{width:200px;top:135px}
 #layoutEditor.game-editor .ge-tools{right:12px}
 .ge-top>strong{display:none}
}
`;
  document.head.append(style);
}