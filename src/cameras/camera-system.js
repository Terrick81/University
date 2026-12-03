import * as THREE from 'three';
import {
  createCameraRig,
  disposeCameraRig
} from './camera-rig.js';

export class CameraSystem {
  constructor(scene, navigation, settings) {
    this.navigation = navigation;
    this.settings = settings;

    this.root = new THREE.Group();
    this.root.name = 'PlacedCameras';
    scene.add(this.root);

    this.items = new Map();
    this.nextId = 1;
    this.listeners = new Set();
  }

  onStructureChange(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  emitStructureChange() {
    for (const callback of this.listeners) callback();
  }

  list() {
    return [...this.items.values()];
  }

  get(id) {
    return this.items.get(id);
  }

  // Для системы столкновений — без зависимости от Three.js-моделей.
  getObstacles() {
    const s = this.settings;

    return this.list().map(item => ({
      shape: 'circle',
      x: item.data.x,
      z: item.data.z,
      radius: s.tripodRadius,
      minY: item.data.floorY,
      maxY: item.data.floorY + s.tripodHeight
    }));
  }

  place(pose) {
    const s = this.settings;
    const nav = this.navigation;

    if (this.items.size >= s.maxCount) {
      return {
        ok: false,
        message: `Можно установить до ${s.maxCount} камер.`
      };
    }

    const x = pose.x - Math.sin(pose.yaw) * s.placementDistance;
    const z = pose.z - Math.cos(pose.yaw) * s.placementDistance;
    const floorY = pose.feetY;

    if (!nav.sameFloorAt(x, z, floorY)) {
      return {
        ok: false,
        message: 'Нужна ровная площадка на текущем уровне.'
      };
    }

    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI * 2 / 16;

      if (!nav.sameFloorAt(
        x + Math.cos(angle) * s.tripodRadius,
        z + Math.sin(angle) * s.tripodRadius,
        floorY
      )) {
        return {
          ok: false,
          message: 'Штатив слишком близко к ступеням или краю.'
        };
      }
    }

    if (!nav.bodyIsFree({
      x,
      z,
      radius: s.tripodRadius,
      floorY,
      height: s.tripodHeight
    })) {
      return {
        ok: false,
        message: 'Для штатива мало места.'
      };
    }

    for (let i = 1; i <= 18; i++) {
      const t = i / 18;
      const pathX = THREE.MathUtils.lerp(pose.x, x, t);
      const pathZ = THREE.MathUtils.lerp(pose.z, z, t);

      if (
        !nav.sameFloorAt(pathX, pathZ, floorY) ||
        !nav.bodyIsFree({
          x: pathX,
          z: pathZ,
          radius: 0.07,
          floorY,
          height: s.tripodHeight
        })
      ) {
        return {
          ok: false,
          message: 'Перед местом установки есть препятствие.'
        };
      }
    }

    const data = {
      id: this.nextId++,
      x,
      z,
      floorY,
      yaw: pose.yaw,
      baseYaw: pose.yaw,
      pitch: pose.pitch,
      zoom: 1
    };

    const { rig, head } = createCameraRig();
    rig.position.set(x, floorY, z);
    this.root.add(rig);

    const camera = new THREE.PerspectiveCamera(
      s.baseFov,
      16 / 9,
      s.near,
      s.far
    );

    camera.rotation.order = 'YXZ';
    camera.position.set(x, floorY + s.lensHeight, z);

    const item = { data, rig, head, camera };

    this.items.set(data.id, item);
    this.sync(item);
    this.emitStructureChange();

    return {
      ok: true,
      id: data.id,
      message:
        `Камера ${data.id}: уровень ${floorY.toFixed(2)} м. ` +
        'Нажми T для просмотра.'
    };
  }

  setParameters(id, patch) {
    const item = this.items.get(id);
    if (!item) return;

    // Явно разрешённые параметры.
    // Позже здесь появятся настройки оптики и экспозиции.
    for (const key of ['yaw', 'pitch', 'zoom']) {
      if (!Number.isFinite(patch[key])) continue;

      if (key === 'zoom') {
        item.data.zoom = THREE.MathUtils.clamp(
          patch.zoom,
          this.settings.minZoom,
          this.settings.maxZoom
        );
      } else if (key === 'pitch') {
        item.data.pitch = THREE.MathUtils.clamp(
          patch.pitch,
          -Math.PI / 2 + 0.01,
          Math.PI / 2 - 0.01
        );
      } else {
        item.data.yaw = patch.yaw;
      }
    }

    this.sync(item);
  }

  sync(item) {
    const d = item.data;

    item.head.rotation.set(d.pitch, d.yaw, 0);
    item.camera.rotation.set(d.pitch, d.yaw, 0);

    item.camera.fov = THREE.MathUtils.radToDeg(
      2 * Math.atan(
        Math.tan(
          THREE.MathUtils.degToRad(this.settings.baseFov / 2)
        ) / d.zoom
      )
    );

    item.camera.updateProjectionMatrix();
  }

  remove(id) {
    const item = this.items.get(id);
    if (!item) return;

    this.root.remove(item.rig);
    disposeCameraRig(item.rig);
    this.items.delete(id);

    this.emitStructureChange();
  }
}