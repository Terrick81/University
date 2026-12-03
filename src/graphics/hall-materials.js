import * as THREE from 'three';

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

  texture.repeat.set(1, 1);

  texture.anisotropy = 4;

  texture.colorSpace = color
    ? THREE.SRGBColorSpace
    : THREE.NoColorSpace;

  return texture;
}

const parquetColor = loadTexture(
  '../../assets/textures/parquet/parquet_color_1k.jpg',
  {
    color: true,
    repeatX: 7,
    repeatY: 7
  }
);

const parquetNormal = loadTexture(
  '../../assets/textures/parquet/parquet_normal_1k.jpg',
  {
    color: false,
    repeatX: 7,
    repeatY: 7
  }
);

const parquetRoughness = loadTexture(
  '../../assets/textures/parquet/parquet_roughness_1k.jpg',
  {
    color: false,
    repeatX: 7,
    repeatY: 7
  }
);

const woodColor = loadTexture(
  '../../assets/textures/wood/wood_color_1k.jpg',
  {
    color: true,
    repeatX: 3,
    repeatY: 3
  }
);

const woodNormal = loadTexture(
  '../../assets/textures/wood/wood_normal_1k.jpg',
  {
    color: false,
    repeatX: 3,
    repeatY: 3
  }
);

const woodRoughness = loadTexture(
  '../../assets/textures/wood/wood_roughness_1k.jpg',
  {
    color: false,
    repeatX: 3,
    repeatY: 3
  }
);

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

  floor.userData.tileMeters = 3.2;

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

  wood.userData.tileMeters = 1.6;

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
  material.userData.tileMeters ?? 1.6;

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
