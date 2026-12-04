import * as THREE from 'three';

export function installChairInteraction({
  player, seating, input, state, notify
}) {
  const isChair = item =>
    item.type === 'chair' || item.type === 'namedChair';

  let occupiedId = null;
  let previousPose = null;

  const originalUpdate = player.update;
  const originalReset = player.reset;
  const originalRebuild = seating.rebuild;
  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  const hint = document.createElement('div');
  hint.style.cssText = `
    position:fixed;left:50%;bottom:88px;
    transform:translateX(-50%);z-index:30;
    padding:9px 14px;border-radius:10px;
    color:#fff;background:rgba(15,23,32,.85);
    font:14px system-ui;pointer-events:none;
  `;
  hint.hidden = true;
  document.body.append(hint);

  function hideOccupiedViewer() {
    if (!occupiedId) return;
    const index = seating.visibleRecords?.findIndex(
      item => item.id === occupiedId
    ) ?? -1;
    if (index < 0) return;

    for (const mesh of [
      seating.crowdBodies,
      seating.crowdHeads,
      seating.crowdLegs
    ]) {
      if (!mesh || index >= mesh.count) continue;
      mesh.setMatrixAt(index, hiddenMatrix);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  seating.rebuild = function (...args) {
    const result = originalRebuild.apply(this, args);
    hideOccupiedViewer();
    return result;
  };

   function targetChair() {
    const pose = player.getPose();
    let target = null;
    let bestScore = Infinity;

    for (const item of seating.records) {
      if (!isChair(item)) continue;
      if (Math.abs(item.y - pose.feetY) > 0.12) continue;

      const dx = item.x - pose.x;
      const dz = item.z - pose.z;
      const distance = Math.hypot(dx, dz);

      if (distance < 0.05 || distance > 1.8) continue;

      const facing = (
        -Math.sin(pose.yaw) * dx -
        Math.cos(pose.yaw) * dz
      ) / distance;

      // Рядом со стулом не требуется точно целиться в его центр.
      if (facing < 0.15) continue;

      // Узкий луч доступности до края стула.
      // Не требуем свободного прохода полным телом игрока.
      const reach = Math.max(0, distance - 0.42);
      const steps = Math.max(1, Math.ceil(reach / 0.04));
      let accessible = true;

      for (let i = 0; i <= steps; i++) {
        const t = reach * i / steps / distance;
        if (!player.navigation.bodyIsFree({
          x: pose.x + dx * t,
          z: pose.z + dz * t,
          radius: 0.025,
          floorY: item.y + 0.50,
          height: 0.25
        })) {
          accessible = false;
          break;
        }
      }
      if (!accessible) continue;

      const score = distance + (1 - facing) * 0.7;
      if (score < bestScore) {
        target = item;
        bestScore = score;
      }
    }
    return target;
  }

  function clearOccupation() {
    occupiedId = null;
    previousPose = null;
    hint.hidden = true;
    seating.rebuild();
  }

  function sit(item) {
    previousPose = player.getPose();
    occupiedId = item.id;
    input.clear();
    Object.assign(player.state, {
      x: item.x,
      z: item.z,
      feetY: item.y,
      yaw: item.yaw,
      pitch: 0
    });
    player.visualEyeY = item.y + 1.18;
    player.syncCamera();
    seating.rebuild();
  }

  function stand() {
    if (!occupiedId) return true;

    const item = seating.records.find(d => d.id === occupiedId);
    const origin = item ?? {
      x: player.state.x,
      z: player.state.z,
      y: player.state.feetY,
      yaw: player.state.yaw
    };
    const candidates = [];

    // Сначала пробуем вернуться туда, откуда сели.
    if (previousPose && Math.hypot(
      previousPose.x - origin.x,
      previousPose.z - origin.z
    ) < 2) candidates.push(previousPose);

    for (const radius of [0.8, 1.05, 1.35]) {
      for (let i = 0; i < 16; i++) {
        const angle = origin.yaw + i * Math.PI / 8;
        candidates.push({
          x: origin.x - Math.sin(angle) * radius,
          z: origin.z - Math.cos(angle) * radius
        });
      }
    }

    for (const candidate of candidates) {
      // Не переносим игрока через край сцены на другой уровень.
      if (!player.navigation.sameFloorAt(
        candidate.x, candidate.z, origin.y
      )) continue;

      if (!player.navigation.bodyIsFree({
        x: candidate.x,
        z: candidate.z,
        radius: player.settings.radius,
        floorY: origin.y,
        height: player.settings.bodyHeight
      })) continue;

      Object.assign(player.state, {
        x: candidate.x,
        z: candidate.z,
        feetY: origin.y
      });
      clearOccupation();
      input.clear();
      player.visualEyeY = origin.y + player.settings.eyeHeight;
      player.syncCamera();
      return true;
    }

    notify('Рядом со стулом нет свободного места для выхода.');
    return false;
  }

  player.reset = function (...args) {
    if (occupiedId) clearOccupation();
    return originalReset.apply(this, args);
  };

  player.update = function (dt, controls, active) {
    const chair = occupiedId && seating.records.find(
      item => item.id === occupiedId && isChair(item)
    );

    if (occupiedId && !chair) {
      // Защита при замене схемы или удалении занятого стула.
      const fallback = previousPose;
      clearOccupation();
      if (fallback) originalReset.call(this, fallback);
    }

    if (occupiedId && chair) {
      const s = this.settings;
      this.state.x = chair.x;
      this.state.z = chair.z;
      this.state.feetY = chair.y;
      if (active) {
        this.state.yaw -= controls.mouseX * s.mouseSensitivity;
        this.state.pitch = THREE.MathUtils.clamp(
          this.state.pitch - controls.mouseY * s.mouseSensitivity,
          -s.maxPitch,
          s.maxPitch
        );
      }
      this.visualEyeY = chair.y + 1.18;
      this.syncCamera();
    } else {
      originalUpdate.call(this, dt, controls, active);
    }

    hint.hidden = state.mode !== 'walk';
    if (!hint.hidden) {
      if (occupiedId) hint.textContent = 'E — встать';
      else {
        const target = targetChair();
        hint.hidden = !target;
        hint.textContent = 'E — сесть';
      }
    }
  };

    document.addEventListener('keydown', event => {
    if (event.code !== 'KeyE' || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (state.mode !== 'walk') return;
    if (event.target instanceof Element && event.target.closest(
      'input, textarea, select, [contenteditable="true"]'
    )) return;

    event.preventDefault();

    if (occupiedId) {
      stand();
      return;
    }

    const target = targetChair();
    if (target) {
      sit(target);
    } else {
      notify('Подойди ближе к стулу и повернись в его сторону.');
    }
  });

  return { stand, get occupiedId() { return occupiedId; } };
}