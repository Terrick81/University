import * as THREE from 'three';
import { GraphicsRenderer } from './renderer.js';

// Keeps the existing walking renderer and its graphics settings.
export class StudioRenderer extends GraphicsRenderer {
  clearStudio(scene) {
    this.prepareScene(scene);
    const r = this.renderer;
    r.setRenderTarget(null);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
    const color = r.getClearColor(new THREE.Color());
    const alpha = r.getClearAlpha();
    r.setClearColor('#0d1720', 1);
    r.clear();
    r.setClearColor(color, alpha);
  }
  drawCamera(scene, item, system, rect, clip) {
    const r = this.renderer;
    // Contain 16:9 inside any rectangle without stretching or changing FOV.
    const w = Math.min(rect.width, rect.height * 16 / 9);
    const h = w * 9 / 16;
    const x = rect.left + (rect.width - w) / 2;
    const top = rect.top + (rect.height - h) / 2;
    const left = Math.max(0, x, clip.left);
    const right = Math.min(this.width, x + w, clip.right);
    const upper = Math.max(0, top, clip.top);
    const lower = Math.min(this.height, top + h, clip.bottom);
    if (w < 2 || h < 2 || right <= left || lower <= upper) return;
    const visible = item.rig.visible;
    const exposure = r.toneMappingExposure;
    try {
      r.setViewport(x, this.height - top - h, w, h);
      r.setScissor(left, this.height - lower, right - left, lower - upper);
      r.setScissorTest(true);
      item.rig.visible = false;
      r.toneMappingExposure = (this.settings.exposure ?? 1) * system.exposure(item);
      r.render(scene, item.camera);
    } finally {
      item.rig.visible = visible;
      r.toneMappingExposure = exposure;
      r.setScissorTest(false);
      r.setViewport(0, 0, this.width, this.height);
    }
  }
  renderTablet(scene, views, system) {
    this.clearStudio(scene);
    const grid = document.querySelector('#grid').getBoundingClientRect();
    for (const view of views) {
      const item = system.get(view.cameraId);
      if (item) this.drawCamera(scene, item, system, view.element.getBoundingClientRect(), grid);
    }
  }
  renderControlled(scene, item, system) {
    this.clearStudio(scene);
    this.drawCamera(scene, item, system,
      { left: 0, top: 0, width: this.width, height: this.height },
      { left: 0, top: 0, right: this.width, bottom: this.height });
  }
}
