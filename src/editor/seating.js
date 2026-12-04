import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Registry: later types can supply their own geometry, height and footprint.
export const OBJECT_TYPES = Object.freeze({
  chair: {
    title: 'Стул',
    radius: 0.34,
    height: 0.89,
    customizable: false
  },
  namedChair: {
    title: 'Стул с подписью',
    radius: 0.34,
    height: 0.89,
    customizable: true
  },
  divider: {
    title: 'Ширма · 146 × 190 см',
    radius: Math.hypot(0.73, 0.30),
    height: 1.90,
    customizable: false
  },
  screen: {
    title: 'Экран · 242 × 138 см',
    radius: Math.hypot(1.25, 0.40),
    height: 2.12,
    customizable: false
  },
  person: {
    title: 'Стоящий человек',
    radius: 0.32,
    height: 1.80,
    customizable: false
  }
});
export const MAX_CHAIRS = 1500;
function part(w, h, d, x, y, z) {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}
function merged(parts) {
  const result = mergeGeometries(parts);
  parts.forEach(g => g.dispose());
  return result;
}

export class Seating {
  constructor(scene, navigation, graphics) {
    this.navigation = navigation;
    this.graphics = graphics;
    this.records = [];
    this.listeners = new Set();
    this.changed = () => {};
    this.root = new THREE.Group();
    this.root.name = 'Seating';
    scene.add(this.root);
    const upholstery = merged([
      part(0.46, 0.075, 0.46, 0, 0.46, 0),
      part(0.46, 0.38, 0.065, 0, 0.75, 0.20)
    ]);
    const frame = merged([
      ...[-0.19, 0.19].flatMap(x => [-0.18, 0.18].map(z => part(0.028, 0.45, 0.028, x, 0.225, z))),
      ...[-0.19, 0.19].map(x => part(0.025, 0.46, 0.025, x, 0.68, 0.235))
    ]);
    this.seats = new THREE.InstancedMesh(upholstery, new THREE.MeshStandardMaterial({ roughness: 0.85 }), MAX_CHAIRS);
    this.frames = new THREE.InstancedMesh(frame, new THREE.MeshStandardMaterial({ color: '#4d5359', roughness: 0.4, metalness: 0.6 }), MAX_CHAIRS);
    this.marks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.58, 0.015, 0.58), new THREE.MeshBasicMaterial({ color: '#61e6d1' }), MAX_CHAIRS);
    for (const mesh of [this.seats, this.frames, this.marks]) {
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.root.add(mesh);
    }
    this.seats.receiveShadow = this.frames.receiveShadow = true;
    this.seats.castShadow = this.frames.castShadow = true;
    this.labels = new Map();
    this.selected = new Set();
    this.level = null;
    this.ignore = false;
    navigation.addObstacleProvider(() => this.ignore ? [] : this.records.map(d => ({
      shape: 'circle', x: d.x, z: d.z, radius: OBJECT_TYPES[d.type].radius,
      minY: d.y, maxY: d.y + OBJECT_TYPES[d.type].height
    })));
  }
  validate(data) {
    if (!Array.isArray(data) || data.length > MAX_CHAIRS) throw new Error(`Допустимо до ${MAX_CHAIRS} стульев.`);
    const ids = new Set();
    return data.map(d => {
      if (!d || !Object.hasOwn(OBJECT_TYPES, d.type) || typeof d.id !== 'string' || d.id.length > 80 || ids.has(d.id)) throw new Error('Неверный тип или ID стула.');
      ids.add(d.id);
      if (!['x', 'y', 'z', 'yaw'].every(k => Number.isFinite(d[k]))) throw new Error('Неверные координаты стула.');
      if (!this.navigation.insideBounds(d.x, d.z, 0.34) || !this.navigation.sameFloorAt(d.x, d.z, d.y)) throw new Error('Стул вне пола зала.');
      if (typeof d.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(d.color) || typeof d.label !== 'string' || d.label.length > 40) throw new Error('Неверный цвет или подпись стула.');
      return { id: d.id, type: d.type, x: d.x, y: d.y, z: d.z, yaw: d.yaw, color: d.color, label: d.label };
    });
  }
  serialize() { return this.records.map(d => ({ ...d })); }
  restore(data) {
    this.records = this.validate(data);
    this.selected.clear();
    this.rebuild();
    this.listeners.forEach(fn => fn());
  }
  commit(data) {
    this.records = this.validate(data);
    this.rebuild();
    this.changed();
  }
  canPlace(candidates, excluded = new Set()) {
    this.ignore = true;
    try {
      const others = this.records.filter(d => !excluded.has(d.id));
      for (let i = 0; i < candidates.length; i++) {
        const d = candidates[i], spec = OBJECT_TYPES[d.type];
        for (let n = 0; n < 8; n++) {
          const a = n * Math.PI / 4;
          if (!this.navigation.sameFloorAt(d.x + Math.cos(a) * spec.radius, d.z + Math.sin(a) * spec.radius, d.y)) return false;
        }
        if (!this.navigation.bodyIsFree({ x: d.x, z: d.z, radius: spec.radius, floorY: d.y, height: spec.height })) return false;
        for (const o of [...others, ...candidates.slice(0, i)]) {
          if (Math.abs(o.y - d.y) < 0.8 && Math.hypot(o.x - d.x, o.z - d.z) < spec.radius + OBJECT_TYPES[o.type].radius) return false;
        }
      }
      return true;
    } finally { this.ignore = false; }
  }
  makeLabel(d) {
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f5f0df'; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#152535'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let size = 64;
    do { ctx.font = `600 ${size--}px sans-serif`; } while (ctx.measureText(d.label).width > 480 && size > 12);
    ctx.fillText(d.label, 256, 64, 480);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: texture });
    const group = new THREE.Group();
    // Two actual plates on the front and back of the backrest; no floating label.
    const geometry = new THREE.PlaneGeometry(0.42, 0.105);
    for (const side of [-1, 1]) {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.position.set(0, 0.79, 0.20 + side * 0.034);
      if (side < 0) mesh.rotation.y = Math.PI;
      group.add(mesh);
    }
    this.root.add(group);
    return { group, geometry, mat, texture, text: d.label };
  }
  rebuild() {
    const alive = new Set(this.records.filter(d => d.type === 'namedChair' && d.label).map(d => d.id));
    for (const [id, label] of this.labels) {
      const d = this.records.find(d => d.id === id);
      if (!alive.has(id) || label.text !== d.label) {
        this.root.remove(label.group); label.geometry.dispose(); label.mat.dispose(); label.texture.dispose(); this.labels.delete(id);
      }
    }
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    this.visibleRecords = this.records.filter(d => this.level === null || Math.abs(d.y - this.level) < 0.02);
    this.seats.count = this.frames.count = this.visibleRecords.length;
    this.marks.count = 0;
    this.visibleRecords.forEach((d, i) => {
      dummy.position.set(d.x, d.y, d.z); dummy.rotation.set(0, d.yaw, 0); dummy.updateMatrix();
      this.seats.setMatrixAt(i, dummy.matrix); this.frames.setMatrixAt(i, dummy.matrix);
      this.seats.setColorAt(i, color.set(d.type === 'namedChair' ? d.color : '#496b84'));
      if (this.selected.has(d.id) && this.level !== null) {
        dummy.position.y += 0.015; dummy.updateMatrix(); this.marks.setMatrixAt(this.marks.count++, dummy.matrix);
      }
    });
    for (const d of this.records) {
      if (d.type !== 'namedChair' || !d.label) continue;
      const label = this.labels.get(d.id) ?? this.makeLabel(d);
      this.labels.set(d.id, label);
      label.group.position.set(d.x, d.y, d.z); label.group.rotation.y = d.yaw;
      label.group.visible = this.level === null || Math.abs(d.y - this.level) < 0.02;
    }
    for (const mesh of [this.seats, this.frames, this.marks]) {
      mesh.instanceMatrix.needsUpdate = true;
      // Raycasting uses this bound even when frustum culling is disabled.
      mesh.computeBoundingSphere();
    }
    if (this.seats.instanceColor) this.seats.instanceColor.needsUpdate = true;
    this.graphics.invalidateShadows();
  }
}
