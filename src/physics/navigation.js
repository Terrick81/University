import * as THREE from 'three';

export class Navigation {
  constructor(environment) {
    this.environment = environment;
    this.obstacleProviders = new Set();
  }

  addObstacleProvider(provider) {
    this.obstacleProviders.add(provider);

    return () => {
      this.obstacleProviders.delete(provider);
    };
  }

  floorsAt(x, z) {
    return this.environment.floorsAt(x, z);
  }

  sameFloorAt(x, z, height, tolerance = 0.015) {
    return this.floorsAt(x, z).some(
      value => Math.abs(value - height) < tolerance
    );
  }

  insideBounds(x, z, radius) {
    const b = this.environment.bounds;

    return (
      x - radius >= b.minX &&
      x + radius <= b.maxX &&
      z - radius >= b.minZ &&
      z + radius <= b.maxZ
    );
  }

  intersects(x, z, radius, obstacle) {
    if (obstacle.shape === 'circle') {
      return Math.hypot(
        x - obstacle.x,
        z - obstacle.z
      ) < radius + obstacle.radius;
    }

    const nearX = THREE.MathUtils.clamp(
      x, obstacle.minX, obstacle.maxX
    );

    const nearZ = THREE.MathUtils.clamp(
      z, obstacle.minZ, obstacle.maxZ
    );

    return (
      (x - nearX) ** 2 +
      (z - nearZ) ** 2 <
      radius ** 2
    );
  }

  bodyIsFree({
    x,
    z,
    radius,
    floorY,
    height,
    stepAllowance = 0
  }) {
    if (!this.insideBounds(x, z, radius)) return false;

    const blocks = obstacle => {
      const bottom = obstacle.minY ?? -Infinity;
      const top = obstacle.maxY ?? Infinity;

      if (top <= floorY + 0.012) return false;

      if (
        stepAllowance > 0 &&
        bottom <= floorY + stepAllowance &&
        top <= floorY + stepAllowance + 0.001
      ) {
        return false;
      }

      if (bottom >= floorY + height + 0.025) return false;

      return this.intersects(x, z, radius, obstacle);
    };

    for (const obstacle of this.environment.colliders) {
      if (blocks(obstacle)) return false;
    }

    for (const provider of this.obstacleProviders) {
      for (const obstacle of provider()) {
        if (blocks(obstacle)) return false;
      }
    }

    return true;
  }

  walkableFloor({
    x,
    z,
    currentHeight,
    radius,
    bodyHeight,
    maxStepUp,
    maxStepDown
  }) {
    for (const height of this.floorsAt(x, z)) {
      if (height > currentHeight + maxStepUp + 0.001) continue;
      if (height < currentHeight - maxStepDown - 0.001) continue;

      if (this.bodyIsFree({
        x,
        z,
        radius,
        floorY: height,
        height: bodyHeight,
        stepAllowance: maxStepUp
      })) {
        return height;
      }
    }

    return null;
  }
}