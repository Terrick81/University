import * as THREE from 'three';

// Base renderer used by StudioRenderer and the seating editor.
export class GraphicsRenderer {
  constructor(canvas, settings = {}) {
    this.settings = settings;
    this.width = 1;
    this.height = 1;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = settings.exposure ?? 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.shadowMap.autoUpdate = false;
  }
  resize(width, height) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.settings.maxPixelRatio ?? 1.5));
    this.renderer.setSize(this.width, this.height);
    this.invalidateShadows();
  }
  invalidateShadows() { this.renderer.shadowMap.needsUpdate = true; }
  prepareScene(scene) {
    // Keep matrix updates consistent for walking, tablet and editor views.
    scene.updateMatrixWorld();
  }
  renderMain(scene, camera) {
    this.prepareScene(scene);
    const r = this.renderer;
    r.setRenderTarget(null);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
    r.render(scene, camera);
  }
}
