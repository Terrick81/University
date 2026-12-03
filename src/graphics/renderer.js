import * as THREE from 'three';

export class GraphicsRenderer {
  constructor(canvas, settings) {
    this.settings = settings;
    this.width = 1;
    this.height = 1;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true
    });

    const r = this.renderer;

    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = settings.exposure;

    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;

    this.renderer.setPixelRatio(
      Math.min(devicePixelRatio, this.settings.maxPixelRatio)
    );

    this.renderer.setSize(width, height);
  }

  invalidateShadows() {
    this.renderer.shadowMap.needsUpdate = true;
  }

  renderMain(scene, camera) {
    const r = this.renderer;

    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
    r.render(scene, camera);
  }

  renderTablet(scene, views, cameraSystem) {
    const r = this.renderer;

    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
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

        const x = Math.floor(rect.left);
        const y = Math.floor(this.height - rect.bottom);

        r.setViewport(x, y, width, height);
        r.setScissor(x, y, width, height);

        // Сохраняем прежнее поведение:
        // формат пока зависит от размеров карточки.
        const aspect = width / height;

        if (Math.abs(item.camera.aspect - aspect) > 0.0001) {
          item.camera.aspect = aspect;
          item.camera.updateProjectionMatrix();
        }

        const wasVisible = item.rig.visible;
        item.rig.visible = false;

        try {
          r.render(scene, item.camera);
        } finally {
          item.rig.visible = wasVisible;
        }
      }
    } finally {
      r.setScissorTest(false);
    }
  }
}