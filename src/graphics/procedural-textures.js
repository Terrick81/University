import * as THREE from 'three';

const TAU = Math.PI * 2;

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function fract(value) {
  return value - Math.floor(value);
}

function hash(x, y, seed = 1) {
  return fract(
    Math.sin(
      x * 127.1 +
      y * 311.7 +
      seed * 74.7
    ) * 43758.5453123
  );
}

function smoothstep(a, b, value) {
  const t = clamp01((value - a) / (b - a));
  return t * t * (3 - 2 * t);
}

function makeTexture(data, size, color = false) {
  const texture = new THREE.DataTexture(
    data,
    size,
    size,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );

  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;

  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;

  texture.colorSpace = color
    ? THREE.SRGBColorSpace
    : THREE.NoColorSpace;

  texture.needsUpdate = true;

  return texture;
}

function createMaps(size, sampler) {
  const color = new Uint8Array(size * size * 4);
  const height = new Uint8Array(size * size * 4);
  const roughness = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;

      const sample = sampler(u, v, x, y);
      const i = (y * size + x) * 4;

      color[i] = Math.round(clamp01(sample.color[0]) * 255);
      color[i + 1] = Math.round(clamp01(sample.color[1]) * 255);
      color[i + 2] = Math.round(clamp01(sample.color[2]) * 255);
      color[i + 3] = 255;

      const h = Math.round(clamp01(sample.height) * 255);
      const r = Math.round(clamp01(sample.roughness) * 255);

      for (let channel = 0; channel < 3; channel++) {
        height[i + channel] = h;
        roughness[i + channel] = r;
      }

      height[i + 3] = 255;
      roughness[i + 3] = 255;
    }
  }

  return {
    map: makeTexture(color, size, true),
    bumpMap: makeTexture(height, size),
    roughnessMap: makeTexture(roughness, size)
  };
}

export function createWoodMaps({
  size = 512,
  parquet = false,
  seed = 37
} = {}) {
  return createMaps(size, (u, v, x, y) => {
    const rows = parquet ? 16 : 1;
    const columns = parquet ? 4 : 1;

    const row = Math.floor(v * rows);

    const shiftedU =
      u * columns +
      (parquet && row % 2 ? 0.5 : 0);

    const column = Math.floor(shiftedU);
    const localU = fract(shiftedU);
    const localV = fract(v * rows);

    // Зацикливаем идентификатор доски на границе текстуры.
    const wrappedColumn =
      ((column % columns) + columns) % columns;

    const boardRandom = hash(wrappedColumn, row, seed);
    const phase = boardRandom * TAU;

    const bend =
      Math.sin(u * TAU * 2 + phase) * 0.18 +
      Math.sin(u * TAU * 5 + phase) * 0.06;

    const grain =
      Math.sin(v * TAU * 210 + bend + phase) * 0.5 +
      Math.sin(v * TAU * 87 + bend * 2 + phase) * 0.25;

    const pores = hash(x, y, seed + 9) - 0.5;

    let inside = 1;

    if (parquet) {
      const edgeDistance = Math.min(
        localU,
        1 - localU,
        localV,
        1 - localV
      );

      inside = smoothstep(0.008, 0.035, edgeDistance);
    }

    const boardTone = (boardRandom - 0.5) * 0.14;
    const detail = grain * 0.025 + pores * 0.018;

    const seamShade = parquet
      ? 0.67 + inside * 0.33
      : 1;

    return {
      color: [
        (0.55 + boardTone + detail) * seamShade,
        (0.37 + boardTone * 0.75 + detail) * seamShade,
        (0.22 + boardTone * 0.5 + detail) * seamShade
      ],

      height:
        0.48 +
        grain * 0.045 +
        pores * 0.035 -
        (1 - inside) * 0.24,

      roughness:
        0.54 +
        boardRandom * 0.12 +
        grain * 0.035 +
        (1 - inside) * 0.14
    };
  });
}

export function createPlasterMaps({
  size = 256,
  seed = 71
} = {}) {
  return createMaps(size, (u, v, x, y) => {
    const fine = hash(x, y, seed) - 0.5;

    // Периодические функции: крупный рисунок замыкается.
    const broad =
      Math.sin(u * TAU * 3) *
      Math.sin(v * TAU * 4) * 0.5 +
      Math.cos(u * TAU * 7 + v * TAU * 5) * 0.25;

    const variation = broad * 0.009 + fine * 0.018;

    return {
      color: [
        0.88 + variation,
        0.86 + variation,
        0.81 + variation
      ],

      height: 0.5 + fine * 0.28 + broad * 0.08,
      roughness: 0.86 + fine * 0.12
    };
  });
}

export function createFabricMaps({
  size = 256,
  seed = 93
} = {}) {
  return createMaps(size, (u, v, x, y) => {
    const horizontal = Math.sin(u * TAU * 64);
    const vertical = Math.sin(v * TAU * 64);
    const weave = horizontal * vertical;

    const noise = hash(x, y, seed) - 0.5;
    const variation = weave * 0.018 + noise * 0.012;

    return {
      color: [
        0.57 + variation,
        0.52 + variation,
        0.43 + variation
      ],

      height: 0.5 + weave * 0.16 + noise * 0.08,
      roughness: 0.92 + noise * 0.08
    };
  });
}

export function createMetalMaps({
  size = 256,
  seed = 111
} = {}) {
  return createMaps(size, (u, v, x, y) => {
    const brushed =
      Math.sin(v * TAU * 103) * 0.5 +
      Math.sin(v * TAU * 61) * 0.25;

    const noise = hash(x, y, seed) - 0.5;
    const variation = brushed * 0.018 + noise * 0.012;

    return {
      color: [
        0.56 + variation,
        0.60 + variation,
        0.59 + variation
      ],

      height: 0.5 + brushed * 0.06 + noise * 0.03,
      roughness: 0.34 + brushed * 0.055 + noise * 0.04
    };
  });
}