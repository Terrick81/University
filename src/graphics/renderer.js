import * as THREE from 'three';

import {
  EffectComposer
} from 'three/addons/postprocessing/EffectComposer.js';

import {
  RenderPass
} from 'three/addons/postprocessing/RenderPass.js';

import {
  GTAOPass
} from 'three/addons/postprocessing/GTAOPass.js';

import {
  OutputPass
} from 'three/addons/postprocessing/OutputPass.js';

import {
  SMAAPass
} from 'three/addons/postprocessing/SMAAPass.js';

import {
  EnvironmentLighting
} from './environment-lighting.js';

export class GraphicsRenderer {
  constructor(canvas, settings) {
    this.settings = settings;

    this.width = 1;
    this.height = 1;
    this.pixelRatio = 1;

    this.composer = null;
    this.renderPass = null;
    this.gtaoPass = null;
    this.outputPass = null;
    this.smaaPass = null;

    this.preparedMaterials = new WeakSet();

    this.renderer = new THREE.WebGLRenderer({
      canvas,

      // Для прямого рендера планшета.
      // Render targets композитора сглаживаются через SMAA.
      antialias: true,

      powerPreference: 'high-performance'
    });

    const r = this.renderer;

    r.outputColorSpace = THREE.SRGBColorSpace;

    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = settings.exposure ?? 1;

    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;

    this.environment = new EnvironmentLighting(
      r,
      settings
    );
  }

  resize(width, height) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));

    this.pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      this.settings.maxPixelRatio ?? 1.5
    );

    this.renderer.setPixelRatio(this.pixelRatio);

    this.renderer.setSize(
      this.width,
      this.height
    );

    if (this.composer) {
      this.composer.setPixelRatio(this.pixelRatio);
      this.composer.setSize(this.width, this.height);
    }
  }

  invalidateShadows() {
    this.renderer.shadowMap.needsUpdate = true;
  }

  prepareScene(scene) {
    this.environment.attach(scene);

    const anisotropy = Math.min(
      this.settings.textureAnisotropy ?? 8,
      this.renderer.capabilities.getMaxAnisotropy()
    );

    scene.traverse(object => {
      if (!object.isMesh) return;

      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];

      for (const material of materials) {
        if (!material) continue;
        if (this.preparedMaterials.has(material)) continue;

        for (const key of [
          'map',
          'bumpMap',
          'normalMap',
          'roughnessMap',
          'metalnessMap'
        ]) {
          const texture = material[key];
          if (!texture?.isTexture) continue;

          texture.anisotropy = anisotropy;
          texture.needsUpdate = true;
        }

        this.preparedMaterials.add(material);
      }
    });
  }

  createComposer(scene, camera) {
    const r = this.renderer;

    // HDR-буфер: не обрезаем освещение до OutputPass.
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,

      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,

      depthBuffer: true,
      stencilBuffer: false
    });

    this.composer = new EffectComposer(r, target);

    this.composer.setPixelRatio(this.pixelRatio);

    this.renderPass = new RenderPass(scene, camera);
    this.composer.addPass(this.renderPass);

    const ao = this.settings.gtao ?? {};

    this.gtaoPass = new GTAOPass(
      scene,
      camera,
      1,
      1
    );

    this.gtaoPass.enabled = ao.enabled !== false;

    this.gtaoPass.blendIntensity =
      ao.blendIntensity ?? 0.65;

    this.gtaoPass.updateGtaoMaterial({
      radius: ao.radius ?? 0.45,
      samples: ao.samples ?? 16,

      thickness: ao.thickness ?? 1,

      distanceExponent: ao.distanceExponent ?? 2,
      distanceFallOff: ao.distanceFallOff ?? 1,

      screenSpaceRadius: false
    });

    this.gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 4
    });

    this.composer.addPass(this.gtaoPass);

    // Tone mapping и перевод в выходное цветовое пространство.
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    // SMAA после OutputPass: анализируем уже финальное изображение.
    this.smaaPass = new SMAAPass(
      this.width * this.pixelRatio,
      this.height * this.pixelRatio
    );

    this.smaaPass.enabled =
      this.settings.smaa !== false;

    this.composer.addPass(this.smaaPass);

    this.composer.setSize(
      this.width,
      this.height
    );
  }

  renderMain(scene, camera) {
    const r = this.renderer;

    this.prepareScene(scene);

    r.setRenderTarget(null);
    r.setScissorTest(false);

    r.setViewport(
      0,
      0,
      this.width,
      this.height
    );

    if (this.settings.postprocessing === false) {
      r.render(scene, camera);
      return;
    }

    if (!this.composer) {
      this.createComposer(scene, camera);
    }

    this.renderPass.scene = scene;
    this.renderPass.camera = camera;

    this.gtaoPass.scene = scene;
    this.gtaoPass.camera = camera;

    this.composer.render();
  }

  renderTablet(scene, views, cameraSystem) {
    const r = this.renderer;

    this.prepareScene(scene);

    r.setRenderTarget(null);
    r.setScissorTest(false);

    r.setViewport(
      0,
      0,
      this.width,
      this.height
    );

    const oldClearColor = r.getClearColor(
      new THREE.Color()
    );

    const oldClearAlpha = r.getClearAlpha();

    r.setClearColor('#0d1720', 1);
    r.clear();

    r.setScissorTest(true);

    try {
      for (const view of views) {
        const item = cameraSystem.get(view.cameraId);
        if (!item) continue;

        const rect = view.element.getBoundingClientRect();

        const width = Math.floor(rect.width);
        const height = Math.floor(rect.height);

        if (width < 2 || height < 2) continue;

        // Полностью невидимые карточки не рендерим.
        if (
          rect.right <= 0 ||
          rect.left >= this.width ||
          rect.bottom <= 0 ||
          rect.top >= this.height
        ) {
          continue;
        }

        const x = Math.floor(rect.left);
        const y = Math.floor(this.height - rect.bottom);

        r.setViewport(x, y, width, height);

        // Scissor ограничиваем экраном, viewport сохраняем:
        // частично скрытая карточка не меняет проекцию камеры.
        const sx = Math.max(0, x);
        const sy = Math.max(0, y);

        const right = Math.min(
          this.width,
          x + width
        );

        const top = Math.min(
          this.height,
          y + height
        );

        if (right <= sx || top <= sy) continue;

        r.setScissor(
          sx,
          sy,
          right - sx,
          top - sy
        );

        // Пока сохраняем текущую логику формата карточек.
        const aspect = width / height;

        if (
          Math.abs(item.camera.aspect - aspect) > 0.0001
        ) {
          item.camera.aspect = aspect;
          item.camera.updateProjectionMatrix();
        }

        const wasVisible = item.rig.visible;

        // Собственная камера не должна видеть свой корпус.
        item.rig.visible = false;

        try {
          r.render(scene, item.camera);
        } finally {
          item.rig.visible = wasVisible;
        }
      }
    } finally {
      r.setScissorTest(false);

      r.setViewport(
        0,
        0,
        this.width,
        this.height
      );

      r.setClearColor(
        oldClearColor,
        oldClearAlpha
      );
    }
  }

  dispose() {
    this.renderPass?.dispose();
    this.gtaoPass?.dispose();
    this.outputPass?.dispose();
    this.smaaPass?.dispose();

    this.composer?.dispose();

    this.environment.dispose();
    this.renderer.dispose();
  }
}