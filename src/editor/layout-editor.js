import * as THREE from 'three';
import { OBJECT_TYPES, MAX_CHAIRS } from './seating.js';

export class LayoutEditor {
  constructor({ environment, graphics, seating, notify, exit, storage }) {
    Object.assign(this, { environment, graphics, seating, notify, exit, storage });
    this.active = false; this.level = 0; this.mode = 'select'; this.clipboard = [];
    this.undoStack = []; this.redoStack = []; this.distance = 36;
    this.center = new THREE.Vector3();
    this.camera = new THREE.PerspectiveCamera(55, 1, 0.1, 200);
    this.camera.up.set(0, 0, -1);
    this.ray = new THREE.Raycaster();
    this.canvas = graphics.renderer.domElement;
    this.grid = new THREE.GridHelper(40, 80, '#608796', '#354854');
    this.grid.visible = false; environment.scene.add(this.grid);
    this.visibility = new Map();
    const css = document.createElement('link'); css.rel = 'stylesheet';
    css.href = new URL('./editor.css', import.meta.url).href; document.head.append(css);
    this.buildUI(); this.bind();
    seating.listeners.add(() => { this.undoStack = []; this.redoStack = []; this.cancelDrag(); this.refresh(); });
  }
  button(text, fn) {
    const b = document.createElement('button'); b.textContent = text;
    b.onclick = () => { if (!this.flying) fn(); }; this.panel.append(b); return b;
  }
  field(title, tag = 'input') {
    const label = document.createElement('label'); label.textContent = title;
    const field = document.createElement(tag); label.append(field); this.panel.append(label); return field;
  }
  buildUI() {
    this.panel = document.createElement('aside'); this.panel.id = 'layoutEditor'; this.panel.hidden = true;
    this.panel.innerHTML = '<strong>СХЕМА ЗАЛА</strong>';
    this.button('Вернуться в зал', () => this.exit());
    this.floorSelect = this.field('Уровень', 'select');
    for (const [title, y] of [['Партер', 0], ['Сцена', 0.4], ['Балкон', this.environment.measurements.balconyFloor]]) {
      const o = document.createElement('option'); o.textContent = title; o.value = y; this.floorSelect.append(o);
    }
    this.floorSelect.onchange = () => {
      this.cancelDrag(); this.level = Number(this.floorSelect.value); this.center.y = this.level;
      this.seating.selected.clear(); this.cutaway(); this.refresh();
    };
    this.typeSelect = this.field('Предмет', 'select');
    for (const [id, spec] of Object.entries(OBJECT_TYPES)) {
      const o = document.createElement('option'); o.value = id; o.textContent = spec.title; this.typeSelect.append(o);
    }
    this.button('Поставить предмет: клик на плане', () => { this.mode = 'add'; this.refresh(); });
    this.button('Выделение / перемещение', () => { this.mode = 'select'; this.refresh(); });
    this.button('Выделить весь уровень', () => {
      this.seating.selected = new Set(this.seating.visibleRecords.map(d => d.id)); this.refresh();
    });
    this.button('Копировать', () => this.copy());
    this.button('Вставить: клик на плане', () => this.pasteMode());
    this.button('↶ −15° вокруг своей оси', () => this.rotate(-15));
    this.button('↷ +15° вокруг своей оси', () => this.rotate(15));
    this.angle = this.field('Направление, градусы'); this.angle.type = 'number'; this.angle.value = 0; this.angle.step = 1;
    this.button('Задать направление выбранным', () => {
      if (this.angle.value !== '' && Number.isFinite(this.angle.valueAsNumber)) this.modify(d => ({ ...d, yaw: this.angle.valueAsNumber * Math.PI / 180 }));
    });
    this.color = this.field('Цвет подписного стула'); this.color.type = 'color'; this.color.value = '#b26b40';
    this.text = this.field('Надпись на спинке'); this.text.maxLength = 40; this.text.value = 'Место';
    this.button('Применить цвет и подпись', () => this.modify(d => d.type === 'namedChair' ? { ...d, color: this.color.value, label: this.text.value.trim() } : d));
    this.button('Удалить выбранное', () => {
      if (!this.seating.selected.size) return;
      this.commit(this.seating.records.filter(d => !this.seating.selected.has(d.id)));
      this.seating.selected.clear(); this.refresh();
    });
    this.button('Отменить · Ctrl+Z', () => this.undo());
    this.button('Повторить · Ctrl+Y', () => this.undo(true));
    this.button('Экспорт JSON', () => storage.exportFile());
    const storage = this.storage;
    this.status = document.createElement('p'); this.panel.append(this.status);
    const help = document.createElement('small');
    help.textContent = 'Клик — выбор; Shift — добавить/убрать. Пустое место + протяжка — рамка. Тащи выбранный стул для переноса всей группы. ПКМ/средняя кнопка — сдвиг плана; колесо — масштаб. Привязка 10 см. R / Shift+R — поворот. Esc — выход. Для импорта открой планшет.';
    this.panel.append(help); document.body.append(this.panel);
    this.marquee = document.createElement('div'); this.marquee.id = 'layoutMarquee'; this.marquee.hidden = true; document.body.append(this.marquee);
  }
  open(source) {
    this.active = true; this.panel.hidden = false; this.mode = 'select';
    this.center.set(0, this.level, 0); this.distance = 36;
    this.startPosition = source.position.clone(); this.startRotation = source.quaternion.clone();
    this.camera.position.copy(source.position); this.camera.quaternion.copy(source.quaternion);
    this.flight = 0; this.flying = true;
    this.cutaway(); this.grid.visible = true; this.refresh();
  }
  close() {
    this.cancelDrag(); this.active = false; this.panel.hidden = true; this.grid.visible = false;
    for (const [mesh, visible] of this.visibility) mesh.visible = visible;
    this.visibility.clear(); this.seating.level = null; this.seating.rebuild();
    this.storage.flush();
  }
  cutaway() {
    for (const [mesh, visible] of this.visibility) mesh.visible = visible;
    this.visibility.clear();
    this.environment.staticRoot.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3();
    this.environment.staticRoot.traverse(mesh => {
      if (!mesh.isMesh) return;
      this.visibility.set(mesh, mesh.visible);
      bounds.setFromObject(mesh);
      if (bounds.max.y > this.level + 1.15 || bounds.max.y < this.level - 0.8) mesh.visible = false;
    });
    this.grid.position.y = this.level + 0.008;
    this.seating.level = this.level; this.seating.rebuild();
    this.graphics.invalidateShadows();
  }
  refresh() {
    if (!this.status) return;
    this.seating.rebuild();
    const selected = this.seating.records.filter(d => this.seating.selected.has(d.id));
    this.status.textContent = `Режим: ${this.mode === 'add' ? 'установка' : this.mode === 'paste' ? 'вставка копии' : 'выделение'}. Выбрано: ${selected.length}. Стульев: ${this.seating.records.length}/${MAX_CHAIRS}.`;
    if (selected.length === 1) {
      this.angle.value = Math.round(selected[0].yaw * 180 / Math.PI);
      if (selected[0].type === 'namedChair') { this.color.value = selected[0].color; this.text.value = selected[0].label; }
    }
  }
  commit(data) {
    try {
      const checked = this.seating.validate(data);
      this.undoStack.push(this.seating.serialize()); if (this.undoStack.length > 30) this.undoStack.shift();
      this.redoStack = []; this.seating.commit(checked); this.refresh();
    } catch (e) { this.notify(e.message); }
  }
  undo(redo = false) {
    this.cancelDrag();
    const from = redo ? this.redoStack : this.undoStack, to = redo ? this.undoStack : this.redoStack;
    if (!from.length) return;
    to.push(this.seating.serialize()); this.seating.commit(from.pop()); this.seating.selected.clear(); this.refresh();
  }
  modify(fn) {
    if (!this.seating.selected.size) return;
    this.commit(this.seating.records.map(d => this.seating.selected.has(d.id) ? fn(d) : d));
  }
  rotate(degrees) { this.modify(d => ({ ...d, yaw: (d.yaw + degrees * Math.PI / 180) % (Math.PI * 2) })); }
  copy() { this.clipboard = this.seating.serialize().filter(d => this.seating.selected.has(d.id)); this.notify(`Скопировано: ${this.clipboard.length}`); }
  pasteMode() { if (this.clipboard.length) { this.mode = 'paste'; this.refresh(); } else this.notify('Сначала выдели и скопируй стулья.'); }
  point(event) {
    const rect = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), this.camera);
    return this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.level), new THREE.Vector3());
  }
  hit(event) {
    this.point(event); this.seating.root.updateWorldMatrix(true, true);
    const hit = this.ray.intersectObject(this.seating.seats, false)[0];
    return hit ? this.seating.visibleRecords[hit.instanceId]?.id : null;
  }
  place(point) {
    const snap = n => Math.round(n * 10) / 10;
    let candidates;
    if (this.mode === 'paste') {
      const cx = this.clipboard.reduce((s, d) => s + d.x, 0) / this.clipboard.length;
      const cz = this.clipboard.reduce((s, d) => s + d.z, 0) / this.clipboard.length;
      candidates = this.clipboard.map(d => ({ ...d, id: crypto.randomUUID(), x: d.x + snap(point.x - cx), z: d.z + snap(point.z - cz), y: this.level }));
    } else candidates = [{ id: crypto.randomUUID(), type: this.typeSelect.value, x: snap(point.x), z: snap(point.z), y: this.level,
      yaw: (Number(this.angle.value) || 0) * Math.PI / 180, color: this.color.value, label: this.typeSelect.value === 'namedChair' ? this.text.value.trim() : '' }];
    if (!this.seating.canPlace(candidates)) { this.notify('Недостаточно места: край пола, препятствие или другой предмет.'); return; }
    this.commit([...this.seating.records, ...candidates]);
    this.seating.selected = new Set(candidates.map(d => d.id)); this.refresh();
  }
  cancelDrag() {
    if (this.drag?.kind === 'move') { this.seating.records = this.drag.before; this.seating.rebuild(); }
    this.drag = null; if (this.marquee) this.marquee.hidden = true;
  }
  bind() {
    this.canvas.addEventListener('contextmenu', e => { if (this.active) e.preventDefault(); });
    this.canvas.addEventListener('wheel', e => {
      if (!this.active) return; e.preventDefault(); if (this.flying) return;
      this.distance = THREE.MathUtils.clamp(this.distance * Math.exp(e.deltaY * 0.001), 4, 65);
    }, { passive: false });
    this.canvas.addEventListener('pointerdown', e => {
      if (!this.active || this.flying) return;
      const p = this.point(e); if (!p) return;
      e.preventDefault(); this.canvas.setPointerCapture(e.pointerId);
      if (e.button === 1 || e.button === 2) { this.drag = { kind: 'pan', x: e.clientX, y: e.clientY, center: this.center.clone() }; return; }
      if (e.button !== 0) return;
      if (this.mode !== 'select') { this.place(p); return; }
      const id = this.hit(e);
      if (id) {
        if (e.shiftKey) { this.seating.selected.has(id) ? this.seating.selected.delete(id) : this.seating.selected.add(id); this.refresh(); return; }
        if (!this.seating.selected.has(id)) this.seating.selected = new Set([id]);
        this.drag = { kind: 'move', point: p.clone(), before: this.seating.serialize(), moved: false };
      } else {
        if (!e.shiftKey) this.seating.selected.clear();
        this.drag = { kind: 'box', x: e.clientX, y: e.clientY, selection: new Set(this.seating.selected) };
      }
      this.refresh();
    });
    this.canvas.addEventListener('pointermove', e => {
      if (!this.active || !this.drag) return;
      const d = this.drag;
      if (d.kind === 'pan') {
        const scale = 2 * this.distance * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) / this.canvas.clientHeight;
        this.center.x = d.center.x - (e.clientX - d.x) * scale;
        this.center.z = d.center.z - (e.clientY - d.y) * scale;
      } else if (d.kind === 'move') {
        const p = this.point(e); if (!p) return;
        const dx = Math.round((p.x - d.point.x) * 10) / 10, dz = Math.round((p.z - d.point.z) * 10) / 10;
        const selected = d.before.filter(o => this.seating.selected.has(o.id)).map(o => ({ ...o, x: o.x + dx, z: o.z + dz }));
        if (!this.seating.canPlace(selected, this.seating.selected)) return;
        const map = new Map(selected.map(o => [o.id, o]));
        this.seating.records = d.before.map(o => map.get(o.id) ?? o); d.moved = dx !== 0 || dz !== 0; this.seating.rebuild();
      } else {
        const left = Math.min(d.x, e.clientX), top = Math.min(d.y, e.clientY), right = Math.max(d.x, e.clientX), bottom = Math.max(d.y, e.clientY);
        Object.assign(this.marquee.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` }); this.marquee.hidden = false;
        const rect = this.canvas.getBoundingClientRect(); const selection = new Set(d.selection);
        for (const o of this.seating.visibleRecords) {
          const p = new THREE.Vector3(o.x, o.y + 0.46, o.z).project(this.camera);
          const x = rect.left + (p.x + 1) * rect.width / 2, y = rect.top + (1 - p.y) * rect.height / 2;
          if (x >= left && x <= right && y >= top && y <= bottom) selection.add(o.id);
        }
        this.seating.selected = selection; this.refresh();
      }
    });
    this.canvas.addEventListener('pointerup', e => {
      if (!this.drag) return;
      const d = this.drag; this.drag = null; this.marquee.hidden = true;
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
      if (d.kind === 'move' && d.moved) {
        const after = this.seating.serialize(); this.seating.records = d.before; this.commit(after);
      }
    });
    this.canvas.addEventListener('pointercancel', () => this.cancelDrag());
    window.addEventListener('blur', () => this.cancelDrag());
    document.addEventListener('keydown', e => {
      if (!this.active) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (this.flying) return;
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyC') { e.preventDefault(); this.copy(); }
      else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyV') { e.preventDefault(); this.pasteMode(); }
      else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); this.undo(e.shiftKey); }
      else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') { e.preventDefault(); this.undo(true); }
      else if (e.code === 'KeyR') { e.preventDefault(); this.rotate(e.shiftKey ? -15 : 15); }
      else if (e.code === 'Delete') { e.preventDefault(); this.commit(this.seating.records.filter(d => !this.seating.selected.has(d.id))); this.seating.selected.clear(); this.refresh(); }
    });
  }
  render(dt) {
    const r = this.graphics.renderer;
    this.camera.aspect = this.canvas.clientWidth / this.canvas.clientHeight; this.camera.updateProjectionMatrix();
    const end = this.center.clone().add(new THREE.Vector3(0, this.distance, 0));
    this.camera.position.copy(end); this.camera.lookAt(this.center);
    if (this.flying) {
      this.flight = Math.min(1, this.flight + dt / 0.9);
      const t = this.flight * this.flight * (3 - 2 * this.flight);
      const rotation = this.camera.quaternion.clone();
      this.camera.position.lerpVectors(this.startPosition, end, t);
      this.camera.quaternion.slerpQuaternions(this.startRotation, rotation, t);
      if (this.flight >= 1) this.flying = false;
    }
    this.camera.updateMatrixWorld();
    this.graphics.prepareScene(this.environment.scene);
    r.setRenderTarget(null); r.setScissorTest(false); r.setViewport(0, 0, this.graphics.width, this.graphics.height);
    r.render(this.environment.scene, this.camera);
  }
}
