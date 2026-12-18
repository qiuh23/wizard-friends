import { TABLE_DEPTH_SCALE } from './table-framing.mjs';
import { createSoftDiscTexture } from './wizard-effects.mjs';
import { setMaterialEnvironment } from './wizard-environment.mjs';

function carpetMap(THREE) {
  if (!globalThis.document?.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0a1719';
  ctx.fillRect(0, 0, 128, 128);
  ctx.lineWidth = 1.2;
  ctx.strokeStyle = '#102426';
  ctx.beginPath();
  for (const radius of [64, 56, 5]) {
    ctx.moveTo(64, 64 - radius);
    ctx.lineTo(64 + radius, 64);
    ctx.lineTo(64, 64 + radius);
    ctx.lineTo(64 - radius, 64);
    ctx.lineTo(64, 64 - radius);
  }
  ctx.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(32, 20);
  return map;
}

export function createStudyBackdrop({ THREE, scene }) {
  const group = new THREE.Group();
  group.name = 'WizardStudyBackdrop';
  group.visible = false;
  scene.add(group);

  const geometries = new Set(), materials = new Set(), batches = [];
  let triangleCount = 0;
  const standard = (color, roughness, options = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...options });
  const add = (object, name, position, count = 1) => {
    object.name = name;
    object.position.set(...position);
    group.add(object);
    if (!object.isSprite) geometries.add(object.geometry);
    materials.add(object.material);
    triangleCount += (object.geometry.index?.count ?? object.geometry.attributes.position.count) / 3 * count;
    return object;
  };
  const mesh = (name, geometry, material, position) => add(new THREE.Mesh(geometry, material), name, position);
  const box = (name, material, size, position) => mesh(name, new THREE.BoxGeometry(...size), material, position);
  const panel = (name, material, size, position) => mesh(name, new THREE.PlaneGeometry(...size), material, position);
  const transform = new THREE.Object3D();
  function instances(name, geometry, material, parts) {
    const batch = new THREE.InstancedMesh(geometry, material, parts.length);
    parts.forEach(({ position, size = [1, 1, 1], yaw = 0, lean = 0, color }, i) => {
      transform.position.set(...position);
      transform.scale.set(...size);
      transform.rotation.set(0, yaw, lean);
      transform.updateMatrix();
      batch.setMatrixAt(i, transform.matrix);
      if (color) batch.setColorAt(i, color);
    });
    batch.instanceMatrix.needsUpdate = true;
    if (batch.instanceColor) batch.instanceColor.needsUpdate = true;
    batch.computeBoundingSphere();
    batches.push(batch);
    return add(batch, name, [0, 0, 0], parts.length);
  }

  const walnut = standard('#231710', .74, { envMapIntensity: .45 });
  const brass = standard('#7a6234', .42, { metalness: .70, envMapIntensity: .45 });
  const floor = standard('#0d1314', .92, { envMapIntensity: .25 });
  box('StudyTableApron', walnut, [12.64, .72, 8.42 * TABLE_DEPTH_SCALE], [0, -.76, 0]);
  box('StudyApronBrassTrim', brass, [12.67, .044, 8.45 * TABLE_DEPTH_SCALE], [0, -.60, 0]);
  const legs = [-5.65, 5.65].flatMap(x => [-3.52, 3.52].map(z => ({
    position: [x, -2.435, z * TABLE_DEPTH_SCALE], yaw: Math.PI / 4,
  })));
  instances('StudyTaperedLegs', new THREE.CylinderGeometry(.54, .30, 2.73, 4), walnut, legs);
  panel('StudyFloor', floor, [88, 76], [0, -3.8, 4]).rotation.x = -Math.PI / 2;

  const carpet = carpetMap(THREE);
  const rug = standard(carpet ? '#ffffff' : '#0a1719', .95, { map: carpet, envMapIntensity: .22 });
  panel('environment-ground', rug, [32, 20], [0, -3.78, .2]).rotation.x = -Math.PI / 2;

  const wall = standard('#10181b', .9, { envMapIntensity: .3 });
  const oak = standard('#14191b', .86, { envMapIntensity: .35 });
  const recess = standard('#0e1518', .92, { envMapIntensity: .27 });
  panel('StudyRearWall', wall, [54, 12], [0, 2.2, -10]);
  panel('StudyOakWainscot', oak, [54, 2.46], [0, -2.57, -9.9]);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  instances('StudyPilasters', unitBox, oak, [-12.80, -3.05, 3.05, 12.80].map(x => ({
    position: [x, .7, -9.13], size: [.47, 9, .79],
  })));
  const shelfLevels = [-3.15, -1.53, .09, 1.71], shelfCenters = [-7.92, 7.92];
  const spines = ['#2b161a', '#132329', '#3b3326', '#1a2820'].map(color => new THREE.Color(color));
  const shelfBoards = [], books = [];
  for (const x of shelfCenters) {
    panel('StudyShelfRecess', recess, [7.32, 5.38], [x, -.70, -9.74]);
    shelfLevels.forEach((y, row) => {
      shelfBoards.push({ position: [x, y, -9.18], size: [7.46, .12, 1.02] });
      if (row === shelfLevels.length - 1) return;
      for (let i = 0; i < 8; i++) {
        const height = [.86, 1.23, 1.08, 1.34, .94][(i + row * 2) % 5];
        const width = [.47, .65, .60, .72][(i + row) % 4];
        books.push({ position: [x + (i - 3.5) * .87, y + .06 + height / 2, -8.96 - (i % 3) * .025],
          size: [width, height, 1], lean: i % 5 === 2 ? .08 : 0, color: spines[(i + row * 3) % 4] });
      }
    });
  }
  instances('StudyShelfBoards', unitBox, oak, shelfBoards);
  instances('StudyBookSpines', new THREE.PlaneGeometry(1, 1),
    standard('#ffffff', .92, { envMapIntensity: .22 }), books);

  function arch(path, radius, bottom) {
    path.moveTo(-radius, bottom);
    path.lineTo(radius, bottom);
    path.lineTo(radius, 0);
    path.absarc(0, 0, radius, 0, Math.PI, false);
    path.closePath();
    return path;
  }
  const frameShape = arch(new THREE.Shape(), 2.02, -3.26);
  frameShape.holes.push(arch(new THREE.Path(), 1.79, -3.02));
  mesh('StudyMoonWindowFrame', new THREE.ShapeGeometry(frameShape, 7), oak, [0, 0, -9.08]);
  mesh('StudyMoonWindowGlass', new THREE.ShapeGeometry(arch(new THREE.Shape(), 1.80, -3.03), 7),
    standard('#142634', .89, { emissive: '#102230', emissiveIntensity: .45, envMapIntensity: .24 }), [0, 0, -9.12]);
  panel('StudyWindowMullion', oak, [.064, 4.79], [0, -.625, -9.06]);
  panel('StudyWindowCrossbar', oak, [3.58, .072], [0, -1.16, -9.06]);

  const texture = createSoftDiscTexture(THREE, 64);
  const wallGlow = new THREE.SpriteMaterial({ map: texture, color: '#d88c3a', opacity: .14,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  for (const x of [-6.2, 6.2]) {
    const sprite = add(new THREE.Sprite(wallGlow), 'StudyDistantWallGlow', [x, 3.6, -8.3]);
    sprite.scale.setScalar(3.2);
  }

  let appliedEnvironment = null, disposed = false;
  function update({ lowPower } = {}) {
    if (disposed) return;
    group.visible = !lowPower;
    const environment = group.visible ? scene.environment : null;
    if (appliedEnvironment === environment) return;
    appliedEnvironment = environment;
    for (const material of materials) {
      if (material.isMeshStandardMaterial) setMaterialEnvironment(material, environment);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    group.removeFromParent();
    for (const batch of batches) batch.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    carpet?.dispose();
    texture.dispose();
    group.clear();
  }

  return { group, triangleCount, update, dispose };
}
