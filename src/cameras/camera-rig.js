import * as THREE from 'three';

export function createCameraRig() {
  const rig = new THREE.Group();
  rig.name = 'CameraRig';

  const black = new THREE.MeshStandardMaterial({
    color: '#202831',
    roughness: 0.45,
    metalness: 0.4
  });

  const steel = new THREE.MeshStandardMaterial({
    color: '#8c9aa3',
    roughness: 0.3,
    metalness: 0.8
  });

  const glass = new THREE.MeshStandardMaterial({
    color: '#276a79',
    roughness: 0.12,
    metalness: 0.6
  });

  const red = new THREE.MeshStandardMaterial({
    color: '#ff5149',
    emissive: '#ff3020',
    emissiveIntensity: 2
  });

  function mesh(geometry, material, parent, position) {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(...position);
    object.castShadow = false;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }

  function rod(a, b, radius) {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const direction = end.clone().sub(start);

    const object = mesh(
      new THREE.CylinderGeometry(
        radius, radius, direction.length(), 10
      ),
      steel,
      rig,
      [0, 0, 0]
    );

    object.position.copy(start).add(end).multiplyScalar(0.5);
    object.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction.normalize()
    );
  }

  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3;

    rod(
      [0, 1.13, 0],
      [
        Math.cos(angle) * 0.45,
        0.035,
        Math.sin(angle) * 0.45
      ],
      0.025
    );
  }

  const column = mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.8, 10),
    black,
    rig,
    [0, 1.15, 0]
  );

  column.name = 'TripodColumn';

  const head = new THREE.Group();
  head.position.y = 1.55;
  head.rotation.order = 'YXZ';
  rig.add(head);

  mesh(
    new THREE.BoxGeometry(0.32, 0.22, 0.28),
    black, head, [0, 0, 0.05]
  );

  const lens = mesh(
    new THREE.CylinderGeometry(0.095, 0.1, 0.19, 24),
    black, head, [0, 0, -0.16]
  );

  lens.rotation.x = Math.PI / 2;

  const front = mesh(
    new THREE.CylinderGeometry(0.078, 0.078, 0.008, 24),
    glass, head, [0, 0, -0.26]
  );

  front.rotation.x = Math.PI / 2;

  mesh(
    new THREE.SphereGeometry(0.018, 10, 8),
    red, head, [0.13, 0.08, -0.095]
  );

  return { rig, head };
}

export function disposeCameraRig(rig) {
  const geometries = new Set();
  const materials = new Set();

  rig.traverse(object => {
    if (!object.isMesh) return;

    geometries.add(object.geometry);

    for (const material of [].concat(object.material)) {
      materials.add(material);
    }
  });

  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
}