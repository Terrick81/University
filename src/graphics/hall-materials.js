import * as THREE from 'three';

import {
  createWoodMaps,
  createPlasterMaps,
  createFabricMaps,
  createMetalMaps
} from './procedural-textures.js';

function setTileSize(material, meters) {
  material.userData.tileMeters = meters;
  return material;
}

export function createHallMaterials() {
  const parquetMaps = createWoodMaps({
    parquet: true,
    seed: 37
  });

  const woodMaps = createWoodMaps({
    parquet: false,
    seed: 53
  });

  const plasterMaps = createPlasterMaps();
  const fabricMaps = createFabricMaps();
  const metalMaps = createMetalMaps();

  const floor = setTileSize(
    new THREE.MeshPhysicalMaterial({
      ...parquetMaps,

      color: '#ffffff',

      roughness: 1,
      metalness: 0,

      bumpScale: 0.009,

      clearcoat: 0.12,
      clearcoatRoughness: 0.45
    }),
    3.2
  );

  const wood = setTileSize(
    new THREE.MeshPhysicalMaterial({
      ...woodMaps,

      color: '#ffffff',

      roughness: 1,
      metalness: 0,

      bumpScale: 0.004,

      clearcoat: 0.08,
      clearcoatRoughness: 0.5
    }),
    1.6
  );

  const white = setTileSize(
    new THREE.MeshStandardMaterial({
      ...plasterMaps,

      color: '#ffffff',

      roughness: 1,
      metalness: 0,

      bumpScale: 0.002
    }),
    2
  );

  const steel = setTileSize(
    new THREE.MeshStandardMaterial({
      ...metalMaps,

      color: '#ffffff',

      roughness: 1,
      metalness: 0.88,

      bumpScale: 0.0008
    }),
    1
  );

  const curtain = setTileSize(
    new THREE.MeshPhysicalMaterial({
      ...fabricMaps,

      color: '#ffffff',

      roughness: 1,
      metalness: 0,

      bumpScale: 0.002,

      sheen: 0.35,
      sheenColor: '#b7aa93',
      sheenRoughness: 0.9
    }),
    0.65
  );

  const dark = new THREE.MeshStandardMaterial({
    color: '#252a2d',
    roughness: 0.78,
    metalness: 0.05
  });

  // Пока оставляем лёгкое прозрачное стекло.
  // Transmission для многокамерного режима добавим отдельно.
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#c3d8d2',

    transparent: true,
    opacity: 0.22,

    roughness: 0.12,
    metalness: 0,

    clearcoat: 0.65,
    clearcoatRoughness: 0.12,

    depthWrite: false,
    side: THREE.DoubleSide
  });

  const luminous = new THREE.MeshStandardMaterial({
    color: '#fff0d1',
    emissive: '#ffe5b4',
    emissiveIntensity: 2,
    roughness: 0.65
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

/**
 * Планарная UV-развёртка по доминирующей мировой нормали.
 * Подходит для архитектурных поверхностей этого этапа.
 *
 * Не предназначена для будущих персонажей и сложной мебели.
 */
export function applyHallSurfaceUVs(root) {
  root.updateWorldMatrix(true, true);

  const worldPosition = new THREE.Vector3();
  const worldNormal = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();

  root.traverse(object => {
    if (!object.isMesh || !object.geometry) return;

    // У текущей архитектуры один материал на mesh.
    // Мультиматериальные модели здесь намеренно пропускаем.
    if (Array.isArray(object.material)) return;

    const meters = object.material?.userData?.tileMeters;
    if (!meters) return;

    // Геометрия может использоваться несколькими объектами.
    // Не меняем общий ресурс.
    const geometry = object.geometry.clone();

    const positions = geometry.getAttribute('position');

    if (!geometry.getAttribute('normal')) {
      geometry.computeVertexNormals();
    }

    const normals = geometry.getAttribute('normal');
    const uv = new Float32Array(positions.count * 2);

    normalMatrix.getNormalMatrix(object.matrixWorld);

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
        // Пол, сцена, горизонтальные поверхности.
        u = worldPosition.x;
        v = worldPosition.z;
      } else if (nx >= nz) {
        // Боковые стены.
        u = worldPosition.z;
        v = worldPosition.y;
      } else {
        // Передняя и задняя стены.
        u = worldPosition.x;
        v = worldPosition.y;
      }

      uv[i * 2] = u / meters;
      uv[i * 2 + 1] = v / meters;
    }

    geometry.setAttribute(
      'uv',
      new THREE.BufferAttribute(uv, 2)
    );

    object.geometry = geometry;
  });
}