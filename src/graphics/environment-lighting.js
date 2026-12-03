import * as THREE from 'three';

import {
  RoomEnvironment
} from 'three/addons/environments/RoomEnvironment.js';

export class EnvironmentLighting {
  constructor(renderer, settings) {
    this.settings = settings;
    this.scenes = new Set();

    const pmrem = new THREE.PMREMGenerator(renderer);

    const room = new RoomEnvironment();

    this.target = pmrem.fromScene(room, 0.04);

    room.dispose();
    pmrem.dispose();
  }

  attach(scene) {
    if (this.scenes.has(scene)) return;

    scene.environment = this.target.texture;

    scene.environmentIntensity =
      this.settings.environmentIntensity ?? 0.35;

    this.scenes.add(scene);
  }

  dispose() {
    for (const scene of this.scenes) {
      if (scene.environment === this.target.texture) {
        scene.environment = null;
      }
    }

    this.scenes.clear();
    this.target.dispose();
  }
}