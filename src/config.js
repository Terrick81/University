export const PLAYER = Object.freeze({
  eyeHeight: 1.68,
  bodyHeight: 1.68,
  radius: 0.22,

  walkSpeed: 2.5,
  runSpeed: 4.4,

  maxStepUp: 0.205,
  maxStepDown: 0.205,

  movementSubstep: 0.025,
  eyeSmoothing: 12,

  mouseSensitivity: 0.002,
  maxPitch: 1.48,

  fov: 55,
  near: 0.05,
  far: 150
});

export const CAMERAS = Object.freeze({
  maxCount: 6,

  tripodRadius: 0.48,
  tripodHeight: 1.8,
  lensHeight: 1.55,

  placementDistance: 1.25,

  baseFov: 60,
  minZoom: 1,
  maxZoom: 8,

  near: 0.05,
  far: 150
});

export const GRAPHICS = Object.freeze({
  maxPixelRatio: 1.5,
  exposure: 1.0,

  environmentIntensity: 0.35,

  textureAnisotropy: 1,

  postprocessing: true,
  smaa: true,

  gtao: Object.freeze({
    enabled: true,

    // Радиус в единицах сцены: в нашем проекте — метрах.
    radius: 1,

    // Не даём AO превращать весь интерьер в тёмную пещеру.
    blendIntensity: 0.85,

    samples: 4,

    // Параметр screen-space алгоритма, не толщина стен.
    thickness: 1,

    distanceExponent: 2,
    distanceFallOff: 1
  })
});