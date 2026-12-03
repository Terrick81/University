import * as THREE from 'three';

import {
  createHallMaterials,
  applyHallSurfaceUVs
} from '../graphics/hall-materials.js';

const PLAN = {
  width: 29.770,
  depth: 28.085,
  innerWidth: 20.550,

  stageWidth: 12.680,
  stageDepth: 3.450,
  stageHeight: 0.400
};

const BUILDING = {
  firstFloorClearHeight: 2.74,
  balconyThickness: 0.73,
  secondFloorClearHeight: 3.86,
  roofThickness: 0.60,

  balconyOverhang: 1.60,
  railingHeight: 1.10,

  rearBalconyBaseDepth: 3.0,
  previousOverhang: 1.10,

  stageStepDepth: 0.35,
  frontStairWidth: 2.0
};

// Для отдельных поверхностей без процедурных карт.
function material(color, roughness = 0.8, metalness = 0) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness
  });
}

export function createConcertHall() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#bbc5ca');

  const staticRoot = new THREE.Group();
  staticRoot.name = 'ConcertHall';
  scene.add(staticRoot);

  const colliders = [];
  const surfaces = [];

  const W = PLAN.width;
  const D = PLAN.depth;
  const X = W / 2;
  const Z = D / 2;

  const BT = BUILDING.balconyThickness;
  const BH = BUILDING.firstFloorClearHeight + BT;
  const CH = BH + BUILDING.secondFloorClearHeight;

  const BEAM_X = PLAN.innerWidth / 2 + 0.32;
  const EDGE_X = BEAM_X - BUILDING.balconyOverhang;

  const REAR_SUPPORT =
    Z -
    BUILDING.rearBalconyBaseDepth +
    BUILDING.previousOverhang;

  const REAR = REAR_SUPPORT - BUILDING.balconyOverhang;
  const STAGE_FRONT = -Z + PLAN.stageDepth;

  // Новые процедурные PBR-материалы.
  const materials = createHallMaterials();

  const white = materials.white;
  const steel = materials.steel;
  const dark = materials.dark;
  const wood = materials.wood;
  const curtainMaterial = materials.curtain;
  const glass = materials.glass;
  const luminous = materials.luminous;
  const floorMaterial = materials.floor;

  function obstacle(x0, x1, z0, z1, y0, y1) {
    colliders.push({
      minX: Math.min(x0, x1),
      maxX: Math.max(x0, x1),

      minZ: Math.min(z0, z1),
      maxZ: Math.max(z0, z1),

      minY: Math.min(y0, y1),
      maxY: Math.max(y0, y1)
    });
  }

  function box(w, h, d, x, y, z, mat, solid = false) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      mat
    );

    mesh.position.set(x, y, z);

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    staticRoot.add(mesh);

    if (solid) {
      obstacle(
        x - w / 2,
        x + w / 2,

        z - d / 2,
        z + d / 2,

        y - h / 2,
        y + h / 2
      );
    }

    return mesh;
  }

  function surface(x0, x1, z0, z1, height) {
    surfaces.push({
      minX: Math.min(x0, x1),
      maxX: Math.max(x0, x1),

      minZ: Math.min(z0, z1),
      maxZ: Math.max(z0, z1),

      height
    });
  }

  function beam(a, b, width, depth, mat, solid = false) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const direction = end.clone().sub(start);

    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(
        width,
        direction.length(),
        depth
      ),
      mat
    );

    mesh.position
      .copy(start)
      .add(end)
      .multiplyScalar(0.5);

    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction.normalize()
    );

    mesh.castShadow = true;
    mesh.receiveShadow = true;

    staticRoot.add(mesh);

    if (solid) {
      const count = Math.max(
        12,
        Math.ceil(start.distanceTo(end) / 0.14)
      );

      for (let i = 0; i < count; i++) {
        const p = start.clone().lerp(end, i / count);
        const q = start.clone().lerp(end, (i + 1) / count);

        const pad = Math.max(width, depth) / 2;

        obstacle(
          Math.min(p.x, q.x) - width / 2,
          Math.max(p.x, q.x) + width / 2,

          Math.min(p.z, q.z) - depth / 2,
          Math.max(p.z, q.z) + depth / 2,

          Math.min(p.y, q.y) - pad,
          Math.max(p.y, q.y) + pad
        );
      }
    }

    return mesh;
  }

  function deck(x0, x1, z0, z1, height = BH) {
    if (x1 <= x0 || z1 <= z0) return;

    box(
      x1 - x0,
      BT,
      z1 - z0,

      (x0 + x1) / 2,
      height - BT / 2,
      (z0 + z1) / 2,

      white,
      true
    );

    surface(x0, x1, z0, z1, height);
  }

  function rail(x1, z1, x2, z2, y = BH) {
    const h = BUILDING.railingHeight;

    const alongX =
      Math.abs(x2 - x1) > Math.abs(z2 - z1);

    const length = Math.hypot(x2 - x1, z2 - z1);

    if (length < 0.01) return;

    box(
      alongX ? length : 0.025,
      h,
      alongX ? 0.025 : length,

      (x1 + x2) / 2,
      y + h / 2,
      (z1 + z2) / 2,

      glass,
      true
    );

    beam(
      [x1, y + h, z1],
      [x2, y + h, z2],

      0.04,
      0.04,

      steel
    );

    const count = Math.max(
      1,
      Math.ceil(length / 1.5)
    );

    for (let i = 0; i <= count; i++) {
      const t = i / count;

      const x = THREE.MathUtils.lerp(x1, x2, t);
      const z = THREE.MathUtils.lerp(z1, z2, t);

      beam(
        [x, y, z],
        [x, y + h, z],

        0.025,
        0.025,

        steel
      );
    }
  }

  // Пол.
  box(
    W, 0.16, D,
    0, -0.08, 0,
    floorMaterial
  );

  surface(-X, X, -Z, Z, 0);

  // Стены.
  box(
    0.2, CH, D,
    -X - 0.1, CH / 2, 0,
    white
  );

  box(
    0.2, CH, D,
    X + 0.1, CH / 2, 0,
    white
  );

  box(
    W, CH, 0.2,
    0, CH / 2, -Z - 0.1,
    white
  );

  box(
    W, CH, 0.2,
    0, CH / 2, Z + 0.1,
    wood
  );

  const ceiling = box(
    W,
    BUILDING.roofThickness,
    D,

    0,
    CH + BUILDING.roofThickness / 2,
    0,

    material('#dfdbd1')
  );

  ceiling.castShadow = false;

  for (let x = -X + 0.3; x < X; x += 0.6) {
    box(
      0.012, CH, 0.012,
      x, CH / 2, Z - 0.012,
      dark
    );
  }

  // Задние двери и окна.
  for (const y of [0, BH]) {
    box(
      1.9, 2.4, 0.07,
      0, y + 1.2, Z - 0.06,
      wood
    );

    box(
      0.015, 2.35, 0.02,
      0, y + 1.175, Z - 0.11,
      dark
    );

    for (const x of [-5, 5]) {
      box(
        1.8, 1.25, 0.08,
        x, y + 1.65, Z - 0.08,
        dark
      );

      box(
        1.65, 1.1, 0.025,
        x, y + 1.65, Z - 0.13,
        material('#657878', 0.3)
      );
    }
  }

  function curtain(
    width,
    height,
    x,
    y,
    z,
    rotation = 0
  ) {
    const geometry = new THREE.PlaneGeometry(
      width,
      height,
      Math.ceil(width * 22),
      1
    );

    const positions = geometry.attributes.position;

    for (let i = 0; i < positions.count; i++) {
      positions.setZ(
        i,
        Math.sin(positions.getX(i) * 24) * 0.085
      );
    }

    geometry.computeVertexNormals();

    const mat = curtainMaterial.clone();
    mat.side = THREE.DoubleSide;

    const mesh = new THREE.Mesh(geometry, mat);

    mesh.position.set(x, y, z);
    mesh.rotation.y = rotation;

    mesh.receiveShadow = true;

    staticRoot.add(mesh);
  }

  curtain(
    W - 0.3,
    CH - 0.2,
    0,
    CH / 2,
    -Z + 0.1
  );

  const windowMaterial = new THREE.MeshStandardMaterial({
    color: '#a8d2dc',

    emissive: '#77a6b7',
    emissiveIntensity: 0.3,

    roughness: 0.4
  });

  for (const side of [-1, 1]) {
    for (let z = -10.4; z < 12; z += 4.4) {
      box(
        0.025,
        CH - 0.4,
        2,

        side * (X - 0.025),
        CH / 2,
        z,

        windowMaterial
      );

      for (const offset of [-1.45, 1.45]) {
        curtain(
          1.15,
          CH - 0.15,

          side * (X - 0.13),
          CH / 2,
          z + offset,

          side > 0 ? -Math.PI / 2 : Math.PI / 2
        );
      }
    }
  }

  // Сцена.
  box(
    PLAN.stageWidth,
    PLAN.stageHeight,
    PLAN.stageDepth,

    0,
    PLAN.stageHeight / 2,
    -Z + PLAN.stageDepth / 2,

    floorMaterial,
    true
  );

  surface(
    -PLAN.stageWidth / 2,
    PLAN.stageWidth / 2,

    -Z,
    STAGE_FRONT,

    PLAN.stageHeight
  );

  const stepDepth = BUILDING.stageStepDepth;
  const stageRise = PLAN.stageHeight / 3;

  // Боковые ступени сцены.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const x = side * (
        PLAN.stageWidth / 2 +
        (1.5 - i) * stepDepth
      );

      const h = (i + 1) * stageRise;

      box(
        stepDepth,
        h,
        PLAN.stageDepth,

        x,
        h / 2,
        -Z + PLAN.stageDepth / 2,

        floorMaterial,
        true
      );

      surface(
        x - stepDepth / 2,
        x + stepDepth / 2,

        -Z,
        STAGE_FRONT,

        h
      );
    }
  }

  // Передние центральные ступени сцены.
  for (let i = 0; i < 2; i++) {
    const h = (i + 1) * stageRise;
    const z = STAGE_FRONT + (1.5 - i) * stepDepth;

    box(
      BUILDING.frontStairWidth,
      h,
      stepDepth,

      0,
      h / 2,
      z,

      floorMaterial,
      true
    );

    surface(
      -BUILDING.frontStairWidth / 2,
      BUILDING.frontStairWidth / 2,

      z - stepDepth / 2,
      z + stepDepth / 2,

      h
    );
  }

  // Экран.
  box(
    6.4, 3.6, 0.12,
    0, 2.85, -Z + 0.42,
    dark
  );

  box(
    6.1, 3.3, 0.025,
    0, 2.85, -Z + 0.5,
    material('#303638')
  );

  box(
    6.8, 0.16, 0.22,
    0, 4.77, -Z + 0.42,
    white
  );

  const HOLE_NEAR = 3.0;
  const LANDING_END = 4.4;
  const HOLE_FAR = 8.6;

  // П-образный балкон с проёмами под лестницы.
  for (const side of [-1, 1]) {
    const interval = (a, b) =>
      side > 0 ? [a, b] : [-b, -a];

    const [wingA, wingB] = interval(EDGE_X, X);
    const [innerA, innerB] = interval(EDGE_X, 11);
    const [outerA, outerB] = interval(14, X);

    deck(wingA, wingB, STAGE_FRONT, HOLE_NEAR);
    deck(wingA, wingB, HOLE_FAR, REAR);

    deck(innerA, innerB, HOLE_NEAR, HOLE_FAR);
    deck(outerA, outerB, HOLE_NEAR, HOLE_FAR);
  }

  deck(-X, X, REAR, Z);

  rail(-EDGE_X, STAGE_FRONT, -EDGE_X, REAR);
  rail(EDGE_X, STAGE_FRONT, EDGE_X, REAR);
  rail(-EDGE_X, REAR, EDGE_X, REAR);

  rail(-X, STAGE_FRONT, -EDGE_X, STAGE_FRONT);
  rail(EDGE_X, STAGE_FRONT, X, STAGE_FRONT);

  // Лестницы: отдельные проступи и открытые косоуры.
  const STEPS = 12;
  const RUN = (HOLE_FAR - LANDING_END) / STEPS;
  const RISE = BH / 2 / STEPS;
  const TREAD = 0.055;

  function stairGuard(x, z1, y1, z2, y2) {
    beam(
      [x, y1 + 1, z1],
      [x, y2 + 1, z2],

      0.035,
      0.035,

      steel
    );

    for (let i = 0; i < 28; i++) {
      const t0 = i / 28;
      const t1 = (i + 1) / 28;

      const za = THREE.MathUtils.lerp(z1, z2, t0);
      const zb = THREE.MathUtils.lerp(z1, z2, t1);

      const ya = THREE.MathUtils.lerp(y1, y2, t0);
      const yb = THREE.MathUtils.lerp(y1, y2, t1);

      obstacle(
        x - 0.018,
        x + 0.018,

        za,
        zb,

        Math.min(ya, yb),
        Math.max(ya, yb) + 1
      );
    }

    for (let i = 0; i <= 6; i++) {
      const t = i / 6;

      const z = THREE.MathUtils.lerp(z1, z2, t);
      const y = THREE.MathUtils.lerp(y1, y2, t);

      beam(
        [x, y, z],
        [x, y + 1, z],

        0.025,
        0.025,

        steel
      );
    }
  }

  for (const side of [-1, 1]) {
    const interval = (a, b) =>
      side > 0 ? [a, b] : [-b, -a];

    const [outerA, outerB] = interval(12.7, 14);
    const [innerA, innerB] = interval(11, 12.3);
    const [allA, allB] = interval(11, 14);

    for (let i = 0; i < STEPS; i++) {
      const z0 = LANDING_END + i * RUN;
      const z1 = z0 + RUN;

      const lowerHeight = (STEPS - i) * RISE;

      box(
        outerB - outerA,
        TREAD,
        RUN,

        (outerA + outerB) / 2,
        lowerHeight - TREAD / 2,
        (z0 + z1) / 2,

        white,
        true
      );

      surface(
        outerA,
        outerB,
        z0,
        z1,
        lowerHeight
      );

      const upperHeight = BH / 2 + (i + 1) * RISE;

      box(
        innerB - innerA,
        TREAD,
        RUN,

        (innerA + innerB) / 2,
        upperHeight - TREAD / 2,
        (z0 + z1) / 2,

        white,
        true
      );

      surface(
        innerA,
        innerB,
        z0,
        z1,
        upperHeight
      );
    }

    // Промежуточная площадка.
    box(
      allB - allA,
      0.12,
      LANDING_END - HOLE_NEAR,

      (allA + allB) / 2,
      BH / 2 - 0.06,
      (HOLE_NEAR + LANDING_END) / 2,

      white,
      true
    );

    surface(
      allA,
      allB,
      HOLE_NEAR,
      LANDING_END,
      BH / 2
    );

    // Косоуры нижнего марша.
    for (const x of [outerA + 0.1, outerB - 0.1]) {
      beam(
        [x, BH / 2 - 0.1, LANDING_END],
        [x, 0.025, HOLE_FAR],

        0.08,
        0.14,

        steel,
        true
      );
    }

    // Косоуры верхнего марша.
    for (const x of [innerA + 0.1, innerB - 0.1]) {
      beam(
        [x, BH / 2 + RISE - 0.1, LANDING_END],
        [x, BH - 0.1, HOLE_FAR],

        0.08,
        0.14,

        steel,
        true
      );
    }

    // Опоры промежуточной площадки.
    for (const x of [allA + 0.12, allB - 0.12]) {
      box(
        0.08,
        BH / 2 - 0.12,
        0.08,

        x,
        (BH / 2 - 0.12) / 2,
        HOLE_NEAR + 0.12,

        steel,
        true
      );
    }

    // Ограждения проёмов на балконе.
    rail(
      side * 11,
      HOLE_NEAR,
      side * 11,
      HOLE_FAR
    );

    rail(
      side * 14,
      HOLE_NEAR,
      side * 14,
      HOLE_FAR
    );

    rail(allA, HOLE_NEAR, allB, HOLE_NEAR);

    const [closedA, closedB] = interval(12.35, 14);

    rail(
      closedA,
      HOLE_FAR,
      closedB,
      HOLE_FAR
    );

    rail(
      allA,
      HOLE_NEAR,
      allB,
      HOLE_NEAR,
      BH / 2
    );

    // Ограждения лестничных маршей.
    for (const x of [outerA, outerB]) {
      stairGuard(
        x,
        LANDING_END,
        BH / 2,
        HOLE_FAR,
        RISE
      );
    }

    for (const x of [innerA, innerB]) {
      stairGuard(
        x,
        LANDING_END,
        BH / 2 + RISE,
        HOLE_FAR,
        BH
      );
    }
  }

  // Непрерывный зигзаг V-балок.
  const supportNodes = [
    { z: -12.2, y: CH },
    { z: -9.4, y: 0 },
    { z: -6.6, y: CH },
    { z: -3.8, y: 0 },
    { z: -1.0, y: CH },
    { z: 1.8, y: 0 },
    { z: 4.6, y: CH },
    { z: 7.4, y: 0 },
    { z: 10.2, y: CH },
    { z: 13.0, y: 0 }
  ];

  for (const side of [-1, 1]) {
    const x = side * BEAM_X;

    for (let i = 0; i < supportNodes.length - 1; i++) {
      const a = supportNodes[i];
      const b = supportNodes[i + 1];

      beam(
        [x, a.y, a.z],
        [x, b.y, b.z],

        0.46,
        0.68,

        white,
        true
      );
    }

    box(
      0.28,
      BH - BT,
      0.28,

      side * (PLAN.innerWidth / 2 + 0.18),
      (BH - BT) / 2,
      STAGE_FRONT + 0.18,

      white,
      true
    );
  }

  // Светящиеся элементы потолка.
  for (let z = -11; z < Z; z += 3.3) {
    box(
      W - 0.6,
      0.025,
      0.045,

      0,
      CH - 0.03,
      z,

      luminous
    );
  }

  // Светильники под боковыми балконами.
  for (const side of [-1, 1]) {
    for (
      let z = STAGE_FRONT + 0.8;
      z < REAR;
      z += 2.2
    ) {
      box(
        0.3,
        0.025,
        0.3,

        side * (EDGE_X + 0.8),
        BH - BT - 0.015,
        z,

        luminous
      );
    }
  }

  // Светильники под задним балконом.
  for (let x = -X + 1; x < X; x += 2.1) {
    box(
      0.3,
      0.025,
      0.3,

      x,
      BH - BT - 0.015,
      REAR + 0.8,

      luminous
    );
  }

  // Фермы и оборудование.
  for (const z of [-11.6, -8.5]) {
    beam(
      [-5.8, 6, z],
      [5.8, 6, z],
      0.05,
      0.05,
      dark
    );

    beam(
      [-5.8, 6.35, z],
      [5.8, 6.35, z],
      0.05,
      0.05,
      dark
    );

    for (let x = -5.8; x < 5.7; x += 0.58) {
      beam(
        [x, 6, z],
        [x + 0.58, 6.35, z],

        0.025,
        0.025,

        dark
      );

      beam(
        [x, 6.35, z],
        [x + 0.58, 6, z],

        0.025,
        0.025,

        dark
      );
    }

    for (let x = -5; x <= 5; x += 1.25) {
      const fixture = box(
        0.22,
        0.4,
        0.28,

        x,
        5.75,
        z,

        dark
      );

      fixture.rotation.x = 0.35;
    }
  }

  for (const x of [-5.2, 5.2]) {
    for (let i = 0; i < 4; i++) {
      box(
        0.65,
        0.36,
        0.45,

        x,
        5.35 - i * 0.37,
        -10,

        dark
      );
    }
  }

  // Существующее освещение.
  // Окружение для отражений подключается в GraphicsRenderer.
  scene.add(
    new THREE.HemisphereLight(
      '#eaf2ff',
      '#997553',
      1.8
    )
  );

  scene.add(
    new THREE.AmbientLight('#ffedd5', 0.55)
  );

  const mainLight = new THREE.DirectionalLight(
    '#fff1da',
    2.1
  );

  mainLight.position.set(-9, 16, 3);
  mainLight.target.position.set(0, 0, -2);

  mainLight.castShadow = true;
  mainLight.shadow.mapSize.set(2048, 2048);

  Object.assign(mainLight.shadow.camera, {
    left: -23,
    right: 23,
    top: 23,
    bottom: -23,
    near: 0.5,
    far: 55
  });

  mainLight.shadow.normalBias = 0.035;

  scene.add(mainLight, mainLight.target);

  for (const z of [-9, 1, 10]) {
    const light = new THREE.PointLight(
      '#fff0d5',
      110,
      23,
      2
    );

    light.position.set(0, CH - 0.6, z);
    scene.add(light);
  }

  function floorsAt(x, z) {
    const heights = [];

    for (const s of surfaces) {
      if (
        x >= s.minX - 0.00001 &&
        x <= s.maxX + 0.00001 &&
        z >= s.minZ - 0.00001 &&
        z <= s.maxZ + 0.00001
      ) {
        heights.push(s.height);
      }
    }

    return [...new Set(heights)].sort((a, b) => b - a);
  }

  // Вся архитектура уже создана.
  // Настраиваем масштаб процедурных текстур в метрах.
  applyHallSurfaceUVs(staticRoot);

  return {
    scene,
    staticRoot,
    colliders,
    floorsAt,

    bounds: {
      minX: -X,
      maxX: X,
      minZ: -Z,
      maxZ: Z
    },

    spawn: {
      x: 0,
      z: Z - 1.6,
      feetY: 0,
      yaw: 0,
      pitch: 0
    },

    measurements: {
      balconyFloor: BH,
      balconyUnderside: BH - BT,

      ceiling: CH,
      totalHeight: CH + BUILDING.roofThickness,

      balconyOverhang: BUILDING.balconyOverhang
    }
  };
}