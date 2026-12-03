import * as THREE from 'three';
import { CameraSystem } from './camera-system.js';
import { createCameraRig, disposeCameraRig } from './camera-rig.js';

export const OPTICS = Object.freeze({ focalLength: [12, 200], aperture: [1.4, 22], iso: [100, 12800] });
const clamp = THREE.MathUtils.clamp;

// Extends the existing placement checks and camera-rig model.
export class StudioCameras extends CameraSystem {
  constructor(scene, navigation, settings) {
    super(scene, navigation, settings);
    this.changed = () => {};
    this.ignoreObstacleId = null;
    this.onStructureChange(() => this.changed());
  }
  sync(item) {
    const d = item.data;
    d.focalLength ??= 35;
    d.aperture ??= 4;
    d.iso ??= 400;
    d.lensHeight ??= this.settings.lensHeight;
    item.rig.position.set(d.x, d.floorY, d.z);
    item.rig.scale.y = d.lensHeight / 1.55;
    item.head.rotation.set(d.pitch, d.yaw, 0, 'YXZ');
    // Counter-scale the camera body; only the stand changes height.
    item.head.scale.y = 1 / item.rig.scale.y;
    item.camera.position.set(d.x, d.floorY + d.lensHeight, d.z);
    item.camera.rotation.set(d.pitch, d.yaw, 0, 'YXZ');
    item.camera.aspect = 16 / 9;
    item.camera.filmGauge = 36;
    item.camera.setFocalLength(d.focalLength);
  }
  setParameters(id, patch) {
    const item = this.get(id);
    if (!item) return;
    for (const [key, range] of Object.entries(OPTICS)) {
      if (Number.isFinite(patch[key])) item.data[key] = clamp(patch[key], ...range);
    }
    this.sync(item);
    this.changed();
  }
  exposure(item) {
    // Relative exposure, calibrated to f/4, ISO 400, shutter 1/50 s.
    return (item.data.iso / 400) * (4 / item.data.aperture) ** 2;
  }
  getObstacles() {
    return this.list().filter(item => item.data.id !== this.ignoreObstacleId).map(({ data: d }) => ({
      shape: 'circle', x: d.x, z: d.z, radius: this.settings.tripodRadius,
      minY: d.floorY, maxY: d.floorY + d.lensHeight + 0.2
    }));
  }
  updateControlled(id, dt, controls, vertical) {
    const item = this.get(id);
    if (!item) return;
    const d = item.data;
    const previous = JSON.stringify(d);
    d.yaw -= controls.mouseX * 0.002;
    d.pitch = clamp(d.pitch - controls.mouseY * 0.002, -1.48, 1.48);
    const length = Math.hypot(controls.forward, controls.side);
    this.ignoreObstacleId = id;
    try {
      if (length) {
        const distance = (controls.running ? 3 : 1.5) * dt;
        const dx = (controls.side * Math.cos(d.yaw) - controls.forward * Math.sin(d.yaw)) / length * distance;
        const dz = (-controls.side * Math.sin(d.yaw) - controls.forward * Math.cos(d.yaw)) / length * distance;
        const count = Math.max(1, Math.ceil(distance / 0.025));
        const attempt = (x, z) => {
          const floor = this.navigation.walkableFloor({
            x, z, currentHeight: d.floorY, radius: this.settings.tripodRadius,
            bodyHeight: d.lensHeight + 0.2, maxStepUp: 0.205, maxStepDown: 0.205
          });
          if (floor !== null) Object.assign(d, { x, z, floorY: floor });
        };
        for (let i = 0; i < count; i++) {
          attempt(d.x + dx / count, d.z);
          attempt(d.x, d.z + dz / count);
        }
      }
      const height = clamp(d.lensHeight + vertical * dt * 0.7, 0.7, 2.5);
      if (this.navigation.bodyIsFree({ x: d.x, z: d.z, radius: this.settings.tripodRadius,
        floorY: d.floorY, height: height + 0.2 })) d.lensHeight = height;
    } finally { this.ignoreObstacleId = null; }
    this.sync(item);
    if (JSON.stringify(d) !== previous) this.changed();
  }
  serialize() {
    return this.list().map(({ data: d }) => ({
      id: d.id, x: d.x, z: d.z, floorY: d.floorY, yaw: d.yaw, pitch: d.pitch,
      lensHeight: d.lensHeight, focalLength: d.focalLength, aperture: d.aperture, iso: d.iso
    }));
  }
  validate(records) {
    if (!Array.isArray(records) || records.length > this.settings.maxCount) throw new Error('Неверное количество камер.');
    const ids = new Set();
    const b = this.navigation.environment.bounds;
    return records.map(source => {
      const d = {};
      for (const key of ['id', 'x', 'z', 'floorY', 'yaw', 'pitch', 'lensHeight', 'focalLength', 'aperture', 'iso']) {
        if (!Number.isFinite(source?.[key])) throw new Error(`Неверный параметр камеры: ${key}`);
        d[key] = source[key];
      }
      if (!Number.isSafeInteger(d.id) || d.id < 1 || d.id > 1000000 || ids.has(d.id)) throw new Error('Неверный ID камеры.');
      ids.add(d.id);
      if (d.x < b.minX || d.x > b.maxX || d.z < b.minZ || d.z > b.maxZ ||
          !this.navigation.sameFloorAt(d.x, d.z, d.floorY)) throw new Error('Камера вне доступного пола зала.');
      if (Math.abs(d.pitch) > 1.48 || d.lensHeight < 0.7 || d.lensHeight > 2.5) throw new Error('Неверная высота или наклон камеры.');
      for (const [key, [min, max]] of Object.entries(OPTICS)) {
        if (d[key] < min || d[key] > max) throw new Error(`Параметр ${key} вне диапазона.`);
      }
      return d;
    });
  }
  restore(records) {
    const data = this.validate(records);
    // Build everything before replacing the current arrangement.
    const pending = [];
    try {
      for (const d of data) {
        const { rig, head } = createCameraRig();
        const camera = new THREE.PerspectiveCamera(50, 16 / 9, this.settings.near, this.settings.far);
        const item = { data: { ...d }, rig, head, camera };
        pending.push(item);
        this.sync(item);
      }
    } catch (error) {
      for (const item of pending) disposeCameraRig(item.rig);
      throw error;
    }
    for (const item of this.list()) { this.root.remove(item.rig); disposeCameraRig(item.rig); }
    this.items.clear();
    for (const item of pending) { this.items.set(item.data.id, item); this.root.add(item.rig); }
    this.nextId = Math.max(0, ...data.map(d => d.id)) + 1;
    this.emitStructureChange();
  }
}
