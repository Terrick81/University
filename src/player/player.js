import * as THREE from 'three';

export class PlayerController {
  constructor(navigation, settings, spawn) {
    this.navigation = navigation;
    this.settings = settings;

    this.camera = new THREE.PerspectiveCamera(
      settings.fov,
      1,
      settings.near,
      settings.far
    );

    this.camera.rotation.order = 'YXZ';

    this.state = {
      x: 0,
      z: 0,
      feetY: 0,
      yaw: 0,
      pitch: 0
    };

    this.visualEyeY = settings.eyeHeight;
    this.reset(spawn);
  }

  reset(spawn) {
    Object.assign(this.state, {
      x: spawn.x,
      z: spawn.z,
      feetY: spawn.feetY,
      yaw: spawn.yaw ?? 0,
      pitch: spawn.pitch ?? 0
    });

    this.visualEyeY = this.state.feetY + this.settings.eyeHeight;
    this.syncCamera();
  }

  getPose() {
    // Копия, чтобы другие системы не меняли игрока напрямую.
    return { ...this.state };
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  update(dt, frame, active) {
    const s = this.settings;

    if (active) {
      this.state.yaw -= frame.mouseX * s.mouseSensitivity;

      this.state.pitch = THREE.MathUtils.clamp(
        this.state.pitch - frame.mouseY * s.mouseSensitivity,
        -s.maxPitch,
        s.maxPitch
      );

      this.move(dt, frame);
    }

    const targetEyeY = this.state.feetY + s.eyeHeight;
    const alpha = 1 - Math.exp(-s.eyeSmoothing * dt);

    this.visualEyeY += (targetEyeY - this.visualEyeY) * alpha;

    if (Math.abs(targetEyeY - this.visualEyeY) < 0.0001) {
      this.visualEyeY = targetEyeY;
    }

    this.syncCamera();
  }

  move(dt, frame) {
    const s = this.settings;
    const length = Math.hypot(frame.forward, frame.side);

    if (!length) return;

    const forward = frame.forward / length;
    const side = frame.side / length;

    const distance =
      (frame.running ? s.runSpeed : s.walkSpeed) * dt;

    const dx = (
      side * Math.cos(this.state.yaw) -
      forward * Math.sin(this.state.yaw)
    ) * distance;

    const dz = (
      -side * Math.sin(this.state.yaw) -
      forward * Math.cos(this.state.yaw)
    ) * distance;

    const count = Math.max(
      1,
      Math.ceil(distance / s.movementSubstep)
    );

    const attempt = (x, z) => {
      const height = this.navigation.walkableFloor({
        x,
        z,
        currentHeight: this.state.feetY,
        radius: s.radius,
        bodyHeight: s.bodyHeight,
        maxStepUp: s.maxStepUp,
        maxStepDown: s.maxStepDown
      });

      if (height === null) return;

      this.state.x = x;
      this.state.z = z;
      this.state.feetY = height;
    };

    for (let i = 0; i < count; i++) {
      attempt(this.state.x + dx / count, this.state.z);
      attempt(this.state.x, this.state.z + dz / count);
    }
  }

  syncCamera() {
    this.camera.position.set(
      this.state.x,
      this.visualEyeY,
      this.state.z
    );

    this.camera.rotation.set(
      this.state.pitch,
      this.state.yaw,
      0
    );
  }
}