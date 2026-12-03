import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const API_BASE = 'https://api.polyhaven.com';

const TEXTURE_SIZE = '1k';
const TEXTURE_FORMAT = 'jpg';

const ASSETS = {
  parquet: {
    id: 'wood_floor_worn',
    directory: 'parquet'
  },

  wood: {
    id: 'dark_wood',
    directory: 'wood'
  }
};

const OUTPUT_MATERIALS = path.join(
  PROJECT_ROOT,
  'src',
  'graphics',
  'hall-materials.js'
);

const OUTPUT_TEXTURES = path.join(
  PROJECT_ROOT,
  'assets',
  'textures'
);

function log(message) {
  console.log(`[textures] ${message}`);
}

function warn(message) {
  console.warn(`[textures] WARNING: ${message}`);
}

function fail(message) {
  console.error(`[textures] ERROR: ${message}`);
  process.exitCode = 1;
}

async function fetchJson(url) {
  log(`Получение данных: ${url}`);

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'University-ThreeJS-Texture-Installer/1.0'
    }
  });

  if (!response.ok) {
    throw new Error(
      `${response.status} ${response.statusText}: ${url}`
    );
  }

  return response.json();
}

async function downloadFile(url, destination) {
  await fs.mkdir(path.dirname(destination), {
    recursive: true
  });

  const response = await fetch(url, {
    headers: {
      'User-Agent': 'University-ThreeJS-Texture-Installer/1.0'
    }
  });

  if (!response.ok) {
    throw new Error(
      `${response.status} ${response.statusText}: ${url}`
    );
  }

  const buffer = Buffer.from(
    await response.arrayBuffer()
  );

  await fs.writeFile(destination, buffer);

  const sizeMb = (
    buffer.byteLength / 1024 / 1024
  ).toFixed(2);

  log(
    `Сохранено: ${path.relative(PROJECT_ROOT, destination)} ` +
    `(${sizeMb} MB)`
  );
}

/**
 * Превращает вложенный ответ Poly Haven API
 * в список найденных URL.
 */
function collectUrls(value, currentPath = []) {
  const result = [];

  if (typeof value === 'string') {
    if (
      value.startsWith('http://') ||
      value.startsWith('https://')
    ) {
      result.push({
        url: value,
        path: currentPath
      });
    }

    return result;
  }

  if (!value || typeof value !== 'object') {
    return result;
  }

  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index++) {
      result.push(
        ...collectUrls(
          value[index],
          [...currentPath, String(index)]
        )
      );
    }

    return result;
  }

  for (const [key, child] of Object.entries(value)) {
    result.push(
      ...collectUrls(
        child,
        [...currentPath, key]
      )
    );
  }

  return result;
}

function normalize(value) {
  return String(value)
    .toLowerCase()
    .replaceAll('\\', '/');
}

function scoreTexture(candidate, type) {
  const url = normalize(candidate.url);
  const keyPath = normalize(candidate.path.join('/'));
  const full = `${keyPath}/${url}`;

  let score = 0;

  // Обязательно нужное разрешение.
  if (full.includes(`/${TEXTURE_SIZE}/`)) score += 100;
  if (full.includes(`_${TEXTURE_SIZE}.`)) score += 100;
  if (full.includes(`${TEXTURE_SIZE}.`)) score += 100;

  // Предпочитаем JPG.
  if (full.includes(`.${TEXTURE_FORMAT}`)) score += 20;

  const aliases = {
    color: [
      'diff',
      'diffuse',
      'albedo',
      'basecolor',
      'base_color',
      'color'
    ],

    roughness: [
      'rough',
      'roughness'
    ],

    normal: [
      'nor_gl',
      'normal_gl',
      'normal',
      'nor'
    ]
  };

  const matched = aliases[type].some(alias => {
    return (
      keyPath.includes(alias) ||
      url.includes(alias)
    );
  });

  if (matched) score += 200;

  // Не используем normal DX — для Three.js нужен normal GL.
  if (
    type === 'normal' &&
    (
      full.includes('nor_dx') ||
      full.includes('normal_dx')
    )
  ) {
    score -= 100;
  }

  // Не берём 2K/4K/8K, если случайно попали в список.
  for (const size of ['2k', '4k', '8k', '16k']) {
    if (
      full.includes(`/${size}/`) ||
      full.includes(`_${size}.`) ||
      full.includes(`${size}.`)
    ) {
      score -= 50;
    }
  }

  return score;
}

function selectTexture(files, type) {
  const candidates = files
    .map(item => ({
      item,
      score: scoreTexture(item, type)
    }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score);

  if (candidates.length === 0) {
    return null;
  }

  return candidates[0].item;
}

function extensionFromUrl(url) {
  const clean = url.split('?')[0];
  const extension = path.extname(clean).toLowerCase();

  if (extension === '.png') return '.png';
  if (extension === '.webp') return '.webp';

  return '.jpg';
}

async function installAsset(assetName, asset) {
  const filesUrl = `${API_BASE}/files/${asset.id}`;
  const files = await fetchJson(filesUrl);

  const allFiles = collectUrls(files);

  if (allFiles.length === 0) {
    throw new Error(
      `Poly Haven API не вернуло файлов для ${asset.id}`
    );
  }

  const selected = {
    color: selectTexture(allFiles, 'color'),
    roughness: selectTexture(allFiles, 'roughness'),
    normal: selectTexture(allFiles, 'normal')
  };

  for (const [type, item] of Object.entries(selected)) {
    if (!item) {
      warn(
        `Не найдена карта ${type} для ${asset.id}`
      );
    } else {
      log(
        `${asset.id}: ${type} -> ${item.url}`
      );
    }
  }

  const outputDirectory = path.join(
    OUTPUT_TEXTURES,
    asset.directory
  );

  await fs.mkdir(outputDirectory, {
    recursive: true
  });

  const downloaded = {};

  for (const [type, item] of Object.entries(selected)) {
    if (!item) continue;

    const extension = extensionFromUrl(item.url);

    const filename = `${assetName}_${type}_1k${extension}`;

    const destination = path.join(
      outputDirectory,
      filename
    );

    await downloadFile(item.url, destination);

    downloaded[type] = path
      .relative(PROJECT_ROOT, destination)
      .replaceAll('\\', '/');
  }

  return downloaded;
}

function textureImportPath(relativePath) {
  return `../../${relativePath}`;
}

function makeTextureBlock({
  variable,
  relativePath,
  color = false,
  repeatX = 4,
  repeatY = 4
}) {
  if (!relativePath) {
    return `const ${variable} = null;`;
  }

  const importPath = textureImportPath(relativePath);

  return `const ${variable} = loadTexture(
  '${importPath}',
  {
    color: ${color},
    repeatX: ${repeatX},
    repeatY: ${repeatY}
  }
);`;
}

function generateMaterialsFile({
  parquet,
  wood
}) {
  const parquetColor = parquet.color;
  const parquetNormal = parquet.normal;
  const parquetRoughness = parquet.roughness;

  const woodColor = wood.color;
  const woodNormal = wood.normal;
  const woodRoughness = wood.roughness;

  return `import * as THREE from 'three';

function loadTexture(
  url,
  {
    color = false,
    repeatX = 1,
    repeatY = 1
  } = {}
) {
  const loader = new THREE.TextureLoader();

  const texture = loader.load(url);

  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;

  texture.repeat.set(
    repeatX,
    repeatY
  );

  texture.anisotropy = 4;

  texture.colorSpace = color
    ? THREE.SRGBColorSpace
    : THREE.NoColorSpace;

  return texture;
}

${makeTextureBlock({
  variable: 'parquetColor',
  relativePath: parquetColor,
  color: true,
  repeatX: 7,
  repeatY: 7
})}

${makeTextureBlock({
  variable: 'parquetNormal',
  relativePath: parquetNormal,
  color: false,
  repeatX: 7,
  repeatY: 7
})}

${makeTextureBlock({
  variable: 'parquetRoughness',
  relativePath: parquetRoughness,
  color: false,
  repeatX: 7,
  repeatY: 7
})}

${makeTextureBlock({
  variable: 'woodColor',
  relativePath: woodColor,
  color: true,
  repeatX: 3,
  repeatY: 3
})}

${makeTextureBlock({
  variable: 'woodNormal',
  relativePath: woodNormal,
  color: false,
  repeatX: 3,
  repeatY: 3
})}

${makeTextureBlock({
  variable: 'woodRoughness',
  relativePath: woodRoughness,
  color: false,
  repeatX: 3,
  repeatY: 3
})}

export function createHallMaterials() {
  const floor = new THREE.MeshPhysicalMaterial({
    map: parquetColor,
    normalMap: parquetNormal,
    roughnessMap: parquetRoughness,

    color: '#ffffff',

    roughness: 1,
    metalness: 0,

    normalScale: new THREE.Vector2(
      0.28,
      0.28
    ),

    clearcoat: 0.1,
    clearcoatRoughness: 0.48
  });

  const wood = new THREE.MeshStandardMaterial({
    map: woodColor,
    normalMap: woodNormal,
    roughnessMap: woodRoughness,

    color: '#ffffff',

    roughness: 1,
    metalness: 0,

    normalScale: new THREE.Vector2(
      0.22,
      0.22
    )
  });

  const white = new THREE.MeshStandardMaterial({
    color: '#e7e3d8',

    roughness: 0.88,
    metalness: 0
  });

  const steel = new THREE.MeshStandardMaterial({
    color: '#939e9b',

    roughness: 0.36,
    metalness: 0.85
  });

  const curtain = new THREE.MeshStandardMaterial({
    color: '#a39781',

    roughness: 0.95,
    metalness: 0
  });

  const dark = new THREE.MeshStandardMaterial({
    color: '#252a2d',

    roughness: 0.78,
    metalness: 0.05
  });

  const glass = new THREE.MeshStandardMaterial({
    color: '#c3d8d2',

    transparent: true,
    opacity: 0.22,

    roughness: 0.16,
    metalness: 0,

    depthWrite: false,
    side: THREE.DoubleSide
  });

  const luminous = new THREE.MeshStandardMaterial({
    color: '#fff0d1',

    emissive: '#ffe5b4',
    emissiveIntensity: 2,

    roughness: 0.65,
    metalness: 0
  });

  return {
    floor,
    wood,
    white,
    steel,
    curtain,
    dark,
    glass,
    luminous
  };
}

export function applyHallSurfaceUVs(root) {
  root.updateWorldMatrix(true, true);

  const worldPosition = new THREE.Vector3();
  const worldNormal = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();

  root.traverse(object => {
    if (!object.isMesh || !object.geometry) {
      return;
    }

    if (Array.isArray(object.material)) {
      return;
    }

    const material = object.material;

    const usesTexture =
      material.map ||
      material.normalMap ||
      material.roughnessMap;

    if (!usesTexture) {
      return;
    }

    const tileMeters =
      material === floor ? 3.2 : 1.6;

    const geometry = object.geometry.clone();

    const positions =
      geometry.getAttribute('position');

    if (!geometry.getAttribute('normal')) {
      geometry.computeVertexNormals();
    }

    const normals =
      geometry.getAttribute('normal');

    const uv = new Float32Array(
      positions.count * 2
    );

    normalMatrix.getNormalMatrix(
      object.matrixWorld
    );

    for (let i = 0; i < positions.count; i++) {
      worldPosition
        .fromBufferAttribute(positions, i)
        .applyMatrix4(object.matrixWorld);

      worldNormal
        .fromBufferAttribute(normals, i)
        .applyMatrix3(normalMatrix)
        .normalize();

      const nx = Math.abs(worldNormal.x);
      const ny = Math.abs(worldNormal.y);
      const nz = Math.abs(worldNormal.z);

      let u;
      let v;

      if (ny >= nx && ny >= nz) {
        u = worldPosition.x;
        v = worldPosition.z;
      } else if (nx >= nz) {
        u = worldPosition.z;
        v = worldPosition.y;
      } else {
        u = worldPosition.x;
        v = worldPosition.y;
      }

      uv[i * 2] = u / tileMeters;
      uv[i * 2 + 1] = v / tileMeters;
    }

    geometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(uv, 2)
    );

    object.geometry = geometry;
  });
}
`;
}

async function main() {
  log('Начинаю установку PBR-текстур.');
  log(`Разрешение: ${TEXTURE_SIZE}`);
  log(`Формат: ${TEXTURE_FORMAT}`);

  await fs.mkdir(OUTPUT_TEXTURES, {
    recursive: true
  });

  const parquet = await installAsset(
    'parquet',
    ASSETS.parquet
  );

  const wood = await installAsset(
    'wood',
    ASSETS.wood
  );

  const materialsFile = generateMaterialsFile({
    parquet,
    wood
  });

  await fs.mkdir(
    path.dirname(OUTPUT_MATERIALS),
    {
      recursive: true
    }
  );

  await fs.writeFile(
    OUTPUT_MATERIALS,
    materialsFile,
    'utf8'
  );

  log(
    `Перезаписан файл: ` +
    `${path.relative(PROJECT_ROOT, OUTPUT_MATERIALS)}`
  );

  log('');
  log('Готово.');
  log('Теперь запусти проект обычным способом.');
  log('Используется локальная загрузка текстур из assets/.');
}

main().catch(error => {
  fail(error.stack || error.message || String(error));
});