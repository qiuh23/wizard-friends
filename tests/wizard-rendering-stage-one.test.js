import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createWizardEnvironment, enhanceTablePBRMaterials } from '../src/rendering/wizard-environment.mjs';
import { createPropContactShadows, createRuneInlay, createTableRipples } from '../src/rendering/wizard-effects.mjs';
import { createWizardFlames } from '../src/rendering/wizard-flame.mjs';
import { createCardGeometry, createCardEdgeMaterial } from '../src/rendering/card-geometry.mjs';
import { homePropBounds } from '../src/rendering/home-table-props.mjs';

function disposalCount(resource) {
  let count = 0;
  resource.addEventListener('dispose', () => count++);
  return () => count;
}

test('PMREM is lazy, bakes the exact studio once, releases intermediates and restores the scene', () => {
  const scene = new THREE.Scene(), original = new THREE.Texture();
  scene.environment = original;
  const renderer = {};
  const target = new THREE.WebGLRenderTarget(), targetDisposals = disposalCount(target);
  const temporary = [];
  let generated = 0, generatorsDisposed = 0;
  class PMREMGenerator {
    constructor(input) { assert.equal(input, renderer); }
    fromScene(studio) {
      generated++;
      assert.equal(studio.background.getHexString(), '0b1418');
      const panels = [
        [[3.5, 9.5, -6.5], [8, 6], '#5f8bb0', 1.4], [[-9, 2.8, -1.5], [7, 5], '#ffae52', 2.4],
        [[9, 2.4, -2], [6.5, 4.8], '#f29a42', 1.9], [[-2.8, 8.5, 2.2], [4.5, 4.5], '#ffdfa3', 1.35],
        [[0, -6, 0], [20, 20], '#18100b', 1],
      ];
      assert.equal(studio.children.length, panels.length);
      studio.children.forEach((mesh, i) => {
        const [position, size, color, energy] = panels[i];
        assert.deepEqual(mesh.position.toArray(), position);
        assert.deepEqual([mesh.geometry.parameters.width, mesh.geometry.parameters.height], size);
        assert.ok(mesh.material.color.equals(new THREE.Color(color).multiplyScalar(energy)));
        assert.equal(mesh.material.toneMapped, false);
        temporary.push(disposalCount(mesh.geometry), disposalCount(mesh.material));
      });
      return target;
    }
    dispose() { generatorsDisposed++; }
  }
  const environment = createWizardEnvironment({ THREE: { ...THREE, PMREMGenerator }, scene, renderer });
  assert.equal(generated, 0);
  environment.ensure({}); // Node stub with no renderer.getContext
  renderer.getContext = () => null;
  environment.ensure({});
  renderer.getContext = () => ({ isContextLost: () => true });
  environment.ensure({});
  renderer.getContext = () => ({});
  for (const flags of [{ lowPower: true }, { paused: true }, { lost: true }]) environment.ensure(flags);
  const withoutGenerator = createWizardEnvironment({ THREE: {}, scene, renderer });
  assert.doesNotThrow(() => withoutGenerator.ensure({}));
  withoutGenerator.dispose();
  assert.equal(generated, 0);
  environment.ensure({});
  assert.equal(scene.environment, target.texture);
  assert.equal(environment.texture, target.texture);
  assert.equal(generatorsDisposed, 1);
  assert.ok(temporary.every(count => count() === 1));
  environment.setLow(true);
  assert.equal(scene.environment, null);
  environment.ensure({ lowPower: true });
  environment.setLow(false);
  environment.ensure({});
  assert.equal(scene.environment, target.texture);
  assert.equal(generated, 1);
  environment.dispose(); environment.dispose(); environment.ensure({}); environment.setLow(true);
  assert.equal(scene.environment, original);
  assert.equal(targetDisposals(), 1);
});

test('PBR microtextures are lazy in low mode, reuse one bake and preserve resource ownership', () => {
  const geometry = new THREE.BoxGeometry(), baseMap = new THREE.Texture();
  const material = name => new THREE.MeshStandardMaterial({ name, map: baseMap, roughness: .82 });
  const originals = ['Antique_brass.010', 'Brass_highlight', 'Walnut', 'Dark_wood', 'Felt_emerald', 'Oxblood_leather']
    .map(material);
  const meshes = originals.map(original => new THREE.Mesh(geometry, original));
  const frame = new THREE.Group(), felt = new THREE.Group(), book = new THREE.Group();
  frame.add(...meshes.slice(0, 4)); felt.add(meshes[4]); book.add(meshes[5]);
  const enhanced = enhanceTablePBRMaterials({ THREE, frame, felt, props: [book], lowPower: true });
  assert.deepEqual(enhanced.textures, {});
  const materials = meshes.map(mesh => mesh.material);
  assert.deepEqual(materials.map(item => item.envMapIntensity), [1.35, 1.35, .65, .65, .30, .55]);
  assert.deepEqual(materials.slice(0, 2).map(item => item.roughness), [.38, .38]);
  const reflection = new THREE.Texture();
  enhanced.setEnvironment(reflection);
  assert.ok(materials.every(item => item.envMap === reflection));
  assert.ok(originals.every(item => item.envMap === null && item.normalMap === null));

  enhanced.setLow(false);
  const { feltNormal, feltRoughness, woodNormal } = enhanced.textures;
  for (const texture of [feltNormal, feltRoughness, woodNormal]) {
    assert.ok(texture.isDataTexture);
    assert.equal(texture.image.width, 256);
    assert.equal(texture.image.height, 256);
  }
  assert.deepEqual(feltNormal.repeat.toArray(), [16, 10]);
  assert.deepEqual(woodNormal.repeat.toArray(), [4, 4]);
  assert.deepEqual(materials[4].normalScale.toArray(), [.28, .28]);
  assert.deepEqual(materials[2].normalScale.toArray(), [.22, .22]);
  assert.equal(materials[4].roughness, 1);
  assert.equal(feltRoughness.image.data[1], Math.round(255 * .96));
  assert.equal(feltRoughness.image.data[(128 * 256 + 128) * 4 + 1], Math.round(255 * .86));
  assert.equal(geometry.attributes.uv1, undefined);
  const feltGeometry = meshes[4].geometry;
  assert.ok(feltGeometry.attributes.uv1);
  enhanced.setLow(true); enhanced.setEnvironment(null);
  assert.equal(meshes[4].geometry, geometry);
  assert.equal(materials[4].normalMap, null);
  assert.equal(materials[4].roughnessMap, null);
  assert.equal(materials[2].envMap, null);
  enhanced.setLow(false);
  assert.equal(meshes[4].geometry, feltGeometry);
  assert.equal(materials[4].normalMap, feltNormal);

  const owned = [...materials, feltGeometry, feltNormal, feltRoughness, woodNormal].map(disposalCount);
  const shared = [geometry, baseMap, reflection, ...originals].map(disposalCount);
  enhanced.dispose(); enhanced.dispose();
  assert.deepEqual(meshes.map(mesh => mesh.material), originals);
  assert.ok(owned.every(count => count() === 1));
  assert.ok(shared.every(count => count() === 0));
});

test('contact AO follows nested prop transforms at fixed Y and never contributes to layout bounds', () => {
  const scene = new THREE.Scene(), parent = new THREE.Group(), wrapper = new THREE.Group();
  parent.scale.setScalar(.5); parent.position.set(3, 2, -1);
  wrapper.position.set(2, .7, 4); wrapper.scale.set(.6, 1, .8);
  wrapper.add(new THREE.Mesh(new THREE.BoxGeometry(.4, .4, .4), new THREE.MeshBasicMaterial()));
  scene.add(parent); parent.add(wrapper);
  const contact = createPropContactShadows({ THREE, scene, entries: [{ wrapper, width: 2, depth: 3 }] });
  const [shadow] = contact.shadows;
  contact.update();
  assert.equal(shadow.parent, scene);
  assert.equal(shadow.userData.isContactShadow, true);
  assert.deepEqual(shadow.position.toArray(), [4, .3542, 1]);
  assert.equal(shadow.scale.x, .6);
  assert.ok(Math.abs(shadow.scale.z - 1.2) < 1e-10);
  assert.equal(shadow.castShadow, false);
  assert.equal(shadow.material.depthWrite, false);
  const { data, width, height } = contact.texture.image;
  assert.deepEqual([width, height], [64, 64]);
  assert.deepEqual([...data.slice((32 * 64 + 32) * 4, (32 * 64 + 32) * 4 + 4)], [4, 10, 8, 158]);
  assert.equal(data[3], 0);

  const camera = new THREE.PerspectiveCamera(42, 1, .1, 80);
  camera.position.set(6, 6, 8); camera.lookAt(4, 2, 1); camera.updateMatrixWorld();
  const physical = homePropBounds(wrapper, camera, 800, 800);
  wrapper.add(shadow); shadow.scale.setScalar(100);
  assert.deepEqual(homePropBounds(wrapper, camera, 800, 800), physical);
  scene.add(shadow);
  parent.visible = false; contact.update(); assert.equal(shadow.visible, false);
  parent.visible = true; wrapper.removeFromParent(); contact.update(); assert.equal(shadow.visible, false);
  const releases = [contact.texture, shadow.geometry, shadow.material].map(disposalCount);
  contact.dispose(); contact.dispose(); contact.update();
  assert.ok(releases.every(count => count() === 1));
  assert.equal(shadow.parent, null);
});

test('rune brass reads trump color and opacity, breathes, freezes and releases only its clone', () => {
  const original = new THREE.MeshStandardMaterial({ name: 'Antique_brass' });
  const inlay = new THREE.Mesh(new THREE.BoxGeometry(), original);
  const state = new THREE.MeshBasicMaterial({ color: '#60b8ff', opacity: .22 });
  const effect = createRuneInlay({ THREE, inlay, state });
  const material = inlay.material;
  assert.ok(material.emissive.equals(state.color));
  assert.equal(material.opacity, .22);
  const map = new THREE.Texture();
  effect.setEnvironment(map); assert.equal(material.envMap, map);
  effect.update({ time: Math.PI / .0032 });
  assert.equal(material.emissiveIntensity, .4);
  state.color.set('#ff6668'); state.opacity = .34;
  effect.update({ time: 3000, paused: true });
  assert.equal(material.emissiveIntensity, .4);
  assert.ok(material.emissive.equals(state.color));
  assert.equal(material.opacity, .34);
  for (const options of [{ lowPower: true }, { reducedMotion: true }]) {
    effect.update({ ...options, time: 5050 });
    assert.equal(material.emissiveIntensity, .28);
  }
  const cloneCount = disposalCount(material), originalCount = disposalCount(original), mapCount = disposalCount(map);
  effect.dispose(); effect.dispose(); effect.update();
  assert.equal(inlay.material, original);
  assert.deepEqual([cloneCount(), originalCount(), mapCount()], [1, 0, 0]);
});

test('flame shader and wax preserve the original transforms and share the static low material', () => {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body); root.position.set(2, 3, -4); root.scale.setScalar(.65);
  const flameSource = new THREE.MeshStandardMaterial({ name: 'Flame_emissive' });
  const waxSource = new THREE.MeshStandardMaterial({ name: 'Warm_wax.001' });
  const flame = new THREE.Mesh(new THREE.BoxGeometry(.08, .27, .08), flameSource);
  const companion = new THREE.Mesh(flame.geometry, flameSource);
  flame.position.set(0, 1.9, 0); flame.scale.y = 1.2;
  const wax = new THREE.Mesh(new THREE.BoxGeometry(), waxSource);
  body.add(flame, companion, wax);
  const worldPosition = flame.getWorldPosition(new THREE.Vector3()), scaleY = flame.scale.y;
  const effect = createWizardFlames({ THREE, candles: [{ visualRoot: root, flame, companions: [{ flame: companion }] }] });
  effect.update({ time: 1000 });
  const shader = flame.material, companionShader = companion.material, warmWax = wax.material;
  assert.equal(shader.isShaderMaterial, true);
  assert.equal(shader.uniforms.fade.value, 1);
  assert.match(shader.fragmentShader, /alpha \* fade/);
  assert.equal(shader.transparent, true);
  assert.equal(shader.depthWrite, false);
  assert.equal(shader.toneMapped, false);
  assert.equal(shader.uniforms.blue.value.getHexString(), '4c96ff');
  assert.equal(warmWax.emissive.getHexString(), '5a2c0c');
  const emissive = warmWax.emissiveIntensity;
  effect.update({ time: 5000, paused: true });
  assert.equal(shader.uniforms.flameTime.value, 1);
  assert.equal(warmWax.emissiveIntensity, emissive);
  effect.update({ reducedMotion: true, time: 5000 });
  assert.equal(shader.uniforms.motion.value, 0);
  assert.equal(shader.uniforms.flameTime.value, 0);
  assert.equal(warmWax.emissiveIntensity, .14);
  effect.update({ lowPower: true });
  const staticFlame = flame.material;
  assert.ok(staticFlame.isMeshBasicMaterial);
  assert.equal(companion.material, staticFlame);
  assert.equal(wax.material, waxSource);
  assert.deepEqual(flame.getWorldPosition(new THREE.Vector3()), worldPosition);
  assert.equal(flame.scale.y, scaleY);
  effect.update({});
  assert.equal(flame.material, shader);
  const owned = [shader, companionShader, warmWax, staticFlame].map(disposalCount);
  const shared = [flameSource, waxSource, flame.geometry].map(disposalCount);
  effect.dispose(); effect.dispose();
  assert.ok(owned.every(count => count() === 1));
  assert.ok(shared.every(count => count() === 0));
  assert.equal(flame.material, flameSource);
  assert.equal(wax.material, waxSource);
});

test('rounded card body preserves dimensions, face UVs and a hollow rounded rim', () => {
  const { body, face, rim, rimBack, resources } = createCardGeometry({ THREE });
  const flat = new THREE.Mesh(body);
  flat.rotation.x = -Math.PI / 2; flat.updateMatrixWorld();
  const size = new THREE.Box3().setFromObject(flat).getSize(new THREE.Vector3());
  [1.12, .032, 1.68].forEach((expected, i) => assert.ok(Math.abs(size.getComponent(i) - expected) < 1e-6));
  assert.equal(body.parameters.options.bevelSize, .006);
  assert.equal(body.type, 'ExtrudeGeometry');
  assert.equal(face.type, 'ShapeGeometry');
  const { uv, position } = face.attributes;
  const extent = new THREE.Box2().setFromPoints(Array.from({ length: uv.count }, (_, i) =>
    new THREE.Vector2(uv.getX(i), uv.getY(i))));
  assert.deepEqual(extent.min.toArray(), [0, 0]);
  assert.deepEqual(extent.max.toArray(), [1, 1]);
  assert.ok(Array.from({ length: position.count }, (_, i) => [Math.abs(position.getX(i)), Math.abs(position.getY(i))])
    .every(([x, y]) => x < .549 || y < .829), 'art follows the rounded corners');
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1));
  for (const border of [rim, rimBack]) assert.equal(ray.intersectObject(new THREE.Mesh(border)).length, 0);
  const edge = createCardEdgeMaterial(THREE);
  assert.equal(edge.color.getHexString(), 'd9be7c');
  assert.deepEqual([edge.metalness, edge.roughness, edge.envMapIntensity, edge.fog], [.58, .32, 1.25, false]);
  for (const geometry of resources) geometry.dispose();
  edge.dispose();
});

test('ripples reuse three slots, expire at 650ms and clear under each disabled mode', () => {
  const scene = new THREE.Scene(), pool = createTableRipples({ THREE, scene });
  pool.trigger({ x: 0, z: 0, time: 0 });
  assert.ok(pool.meshes.every(mesh => !mesh.visible));
  pool.update({ time: 0 });
  pool.trigger({ x: 1, z: -2, time: 0, won: true });
  const win = pool.meshes.find(mesh => mesh.visible);
  assert.deepEqual(win.position.toArray(), [1, .3548, -2]);
  assert.equal(win.material.uniforms.opacity.value, .26);
  for (let i = 1; i <= 4; i++) pool.trigger({ x: i, z: 0, time: i });
  assert.equal(pool.meshes.length, 3);
  assert.ok(pool.meshes.every(mesh => mesh.visible && mesh.geometry === win.geometry));
  assert.equal(win.position.z, -2);
  pool.update({ time: 325 });
  assert.ok(win.scale.x > 1 && win.material.uniforms.opacity.value < .26);
  pool.update({ time: 650 });
  assert.equal(win.visible, false);
  for (const flags of [{ lowPower: true }, { reducedMotion: true }, { paused: true }]) {
    pool.update({ time: 660 });
    pool.trigger({ x: 0, z: 0, time: 660 });
    assert.ok(pool.meshes.some(mesh => mesh.visible));
    pool.update({ time: 670, ...flags });
    pool.trigger({ x: 0, z: 0, time: 670 });
    assert.ok(pool.meshes.every(mesh => !mesh.visible));
  }
  const releases = [win.geometry, ...pool.meshes.map(mesh => mesh.material)].map(disposalCount);
  pool.dispose(); pool.dispose();
  assert.equal(scene.children.length, 0);
  assert.ok(releases.every(count => count() === 1));
});
