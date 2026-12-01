import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { TABLE_ASSETS, WizardTableAssets } from '../src/rendering/wizard-assets.mjs';
import { createStudyBackdrop } from '../src/rendering/wizard-backdrop.mjs';
import { createWizardEnvironment } from '../src/rendering/wizard-environment.mjs';
import { createTableRipples } from '../src/rendering/wizard-effects.mjs';
import { frameTableCamera } from '../src/rendering/table-framing.mjs';

const noop = () => {};
const bounds = object => new THREE.Box3().setFromObject(object);
const close = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-7, `${value} ≠ ${expected}`);

function disposalCount(resource) {
  let count = 0;
  resource.addEventListener('dispose', () => count++);
  return () => count;
}

async function assetFixture() {
  const parser = new GLTFLoader();
  parser.register(() => ({ name: 'CPU_ONLY_TEXTURES', loadTexture: async () => new THREE.Texture() }));
  return new Map(await Promise.all(TABLE_ASSETS.map(async name => {
    const bytes = await readFile(new URL(`../public/assets/wizard-v4/${name}.glb`, import.meta.url));
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    return [name, await parser.parseAsync(data, '')];
  })));
}

async function makeTable(t, loader) {
  const context = { fillRect: noop, beginPath: noop, moveTo: noop, bezierCurveTo: noop, stroke: noop,
    roundRect: noop, fill: noop, createRadialGradient: () => ({ addColorStop: noop }) };
  const globals = { matchMedia: () => ({ matches: false }), removeEventListener: noop,
    document: { createElement: () => ({ getContext: () => context }), removeEventListener: noop } };
  const prior = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  Object.assign(globalThis, globals);
  const { TableScene } = await import('../src/table-scene.js');
  const width = 1440, height = 900;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  scene.fog = new THREE.FogExp2('#101a1e', .033);
  frameTableCamera(camera, width, height);
  const renderer = { toneMappingExposure: 1.4, shadowMap: { enabled: false }, dispose: noop,
    domElement: { remove: noop, removeEventListener: noop,
      getBoundingClientRect: () => ({ left: 12, top: 20, right: width + 12, bottom: height + 20, width, height }) } };
  const table = Object.assign(Object.create(TableScene.prototype), {
    scene, camera, renderer, mode: 'game', width, height, low: false,
    textures: new Map(), cards: new Map(), candles: [], flames: [], legacyLights: [],
    host: { isConnected: true, closest: () => null }, observer: { disconnect: noop }, drawFrame: { dispose: noop },
    figurines: { dispose: noop }, requestDraw: noop,
    resize() { this.layoutDecorations(this.width, this.height); this.updateAssetLighting(); },
  });
  table.buildTable();
  table.buildTrump();
  table.environment = createWizardEnvironment({ THREE, scene, renderer });
  table.ripples = createTableRipples({ THREE, scene });
  table.assets = new WizardTableAssets(table, { loader });
  table.resize();
  t.after(() => {
    table.dispose();
    for (const [key, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return table;
}

const loaderFor = models => ({ loadAsync: async url => models.get(url.split('/').at(-1).slice(0, -4)) });

test('GLB casket preserves the deck pick target and seats at world .36 through responsive scaling and disposal', async t => {
  const table = await makeTable(t, loaderFor(await assetFixture()));
  const deck = table.deck, fallbacks = [...deck.children];
  const oldRect = table.deckScreenRect();
  assert.ok(oldRect.width > 0 && oldRect.height > 0);
  const retired = fallbacks.map(mesh => disposalCount(mesh.geometry));
  assert.equal(await table.assets.load(), true);
  const [casket] = deck.children;
  assert.equal(table.deck, deck);
  assert.equal(casket.name, 'WizardCardCasket');
  assert.equal(deck.children.length, 1);
  assert.ok(fallbacks.every(mesh => mesh.parent === null));
  assert.deepEqual(casket.scale.toArray(), [.78, .78, .78]);
  const originalDesktopBounds = bounds(deck);
  close(originalDesktopBounds.min.y, .36);
  const size = originalDesktopBounds.getSize(new THREE.Vector3()).divideScalar(deck.scale.x);
  assert.ok(size.x > .80 && size.x < .85 && size.z > 1.20 && size.z < 1.28);
  const deckRect = table.deckScreenRect();
  assert.ok(deckRect.width > 0 && deckRect.height > 0);
  const previousPickX = oldRect.left + oldRect.width / 2, previousPickY = oldRect.top + oldRect.height / 2;
  assert.ok(previousPickX >= deckRect.left && previousPickX <= deckRect.left + deckRect.width);
  assert.ok(previousPickY >= deckRect.top && previousPickY <= deckRect.top + deckRect.height);

  const casketShadow = table.assets.contactShadows.shadows.find(shadow =>
    shadow.visible && Math.abs(shadow.position.x - deck.position.x) < 1e-7);
  assert.ok(casketShadow);
  assert.equal(casketShadow.position.y, .3542);
  for (const scale of [.26, .5, 1]) {
    deck.scale.setScalar(scale); deck.position.y = .09;
    table.updateAssetLighting();
    close(bounds(deck).min.y, .36);
  }
  deck.visible = false;
  table.updateAssetLighting();
  assert.equal(table.deckScreenRect(), null);
  assert.equal(casketShadow.visible, false);

  const resources = new Set();
  casket.traverse(object => {
    if (object.isMesh) { resources.add(object.geometry); resources.add(object.material); }
  });
  const releases = [...resources].map(disposalCount);
  table.dispose();
  table.dispose();
  assert.equal(casket.parent, null);
  assert.ok([...retired, ...releases].every(count => count() === 1));
});

test('a missing or invalid casket retains every fallback deck layer and its pick rectangle', async t => {
  t.mock.method(console, 'warn', noop);
  const models = await assetFixture(), loader = loaderFor(models);
  let error = '404';
  const table = await makeTable(t, { loadAsync: async url => {
    if (url.endsWith('/wizard_card_casket.glb')) {
      if (error === '404') throw new Error('404 casket');
      if (error === 'bad geometry') return { scene: new THREE.Group() };
    }
    return loader.loadAsync(url);
  } });
  const deck = table.deck, fallback = [...deck.children], pick = table.deckScreenRect();
  assert.equal(fallback.length, 9);
  for (const failure of ['404', 'bad geometry']) {
    error = failure;
    assert.equal(await table.assets.load(), false);
    assert.equal(table.assets.status, 'fallback');
    assert.equal(table.deck, deck);
    assert.deepEqual(deck.children, fallback);
    assert.deepEqual(table.deckScreenRect(), pick);
    assert.equal(table.scene.getObjectByName('WizardAccentProps'), undefined);
  }
  error = null;
  assert.equal(await table.assets.load(), true);
  assert.equal(deck.children[0].name, 'WizardCardCasket');
});

test('the three accent GLBs and their AO share the wide desktop gate and bottle PBR ownership', async t => {
  const models = await assetFixture(), table = await makeTable(t, loaderFor(models));
  assert.equal(await table.assets.load(), true);
  const group = table.scene.getObjectByName('WizardAccentProps');
  const expected = [
    ['wizard_potion_tray', [5.35, .36, -.15], -.35, .60, .74],
    ['wizard_ink_quill', [-5.35, .36, .05], .45, .65, .78],
    ['wizard_scroll', [-3.25, .36, -3.45], .18, .64, .76],
  ];
  assert.equal(group.children.length, 3);
  assert.ok(table.tableProps.every(({ group: item }) => !group.children.includes(item)));
  const shadows = expected.map(([, [x, , z]]) => table.assets.contactShadows.shadows.find(shadow =>
    shadow.visible && Math.abs(shadow.position.x - x) < 1e-7 && Math.abs(shadow.position.z - z) < 1e-7));
  assert.ok(shadows.every(shadow => shadow?.userData.isContactShadow && shadow.position.y === .3542));
  for (const mode of ['game', 'hero']) {
    table.assets.update({ mode, width: 1440, height: 900 });
    assert.equal(group.visible, true);
    expected.forEach(([name, position, angle, game, hero], i) => {
      const prop = group.getObjectByName(name), scale = mode === 'game' ? game : hero;
      assert.equal(prop.visible, true);
      assert.equal(shadows[i].visible, true);
      assert.deepEqual(prop.position.toArray(), position);
      assert.equal(prop.rotation.y, angle);
      assert.deepEqual(prop.scale.toArray(), [scale, scale, scale]);
    });
  }
  for (const overrides of [
    { width: 390, height: 844 }, { width: 850 }, { compact: true }, { lowPower: true }, { homePortrait: true },
  ]) {
    table.assets.update({ mode: 'hero', width: 1440, height: 900, ...overrides });
    assert.equal(group.visible, false);
    assert.ok(group.children.every(prop => !prop.visible));
    assert.ok(shadows.every(shadow => !shadow.visible));
  }
  // The home canvas has no .table layout dataset, including on wider phones.
  table.mode = 'hero'; table.width = 932; table.height = 430;
  table.updateAssetLighting();
  assert.equal(group.visible, false);
  assert.ok(shadows.every(shadow => !shadow.visible));
  assert.equal(table.backdrop.group.visible, true);

  const originalBottles = new Map();
  models.get('wizard_potion_tray').scene.traverse(mesh => {
    if (mesh.isMesh && mesh.material.name.startsWith('Bottle_')) originalBottles.set(mesh.material.name, mesh.material);
  });
  const pmremTexture = new THREE.Texture(), hues = [];
  table.assets.setEnvironment(pmremTexture);
  group.getObjectByName('wizard_potion_tray').traverse(mesh => {
    if (!mesh.isMesh || !originalBottles.has(mesh.material.name)) return;
    const material = mesh.material, original = originalBottles.get(material.name);
    assert.notEqual(material, original);
    assert.equal(original.envMap, null);
    assert.equal(material.envMap, pmremTexture);
    assert.equal(material.roughness, .14);
    assert.equal(material.metalness, .08);
    assert.equal(material.envMapIntensity, 1.6);
    assert.ok(material.emissive.equals(material.color));
    assert.equal(material.emissiveIntensity, .12);
    hues.push(material);
  });
  assert.equal(hues.length, 3);
  const accentMeshes = group.children.flatMap(prop => {
    const items = [];
    prop.traverse(object => { if (object.isMesh) items.push(object); });
    return items;
  });
  const releases = [...new Set(accentMeshes.flatMap(mesh => [mesh.geometry, mesh.material])),
    table.assets.contactShadows.texture].map(disposalCount);
  const environmentRelease = disposalCount(pmremTexture);
  table.dispose();
  assert.equal(group.parent, null);
  assert.equal(group.children.length, 0);
  assert.ok(shadows.every(shadow => shadow.parent === null));
  assert.ok(releases.every(count => count() === 1));
  assert.equal(environmentRelease(), 0);
  pmremTexture.dispose();
});

test('the study uses fewer than 450 actual submitted triangles, switches modes and disposes its own resources once', () => {
  const scene = new THREE.Scene();
  const backdrop = createStudyBackdrop({ THREE, scene });
  const { group } = backdrop;
  assert.equal(group.visible, false);
  const triangles = group.children.reduce((total, item) =>
    total + (item.geometry.index?.count ?? item.geometry.attributes.position.count) / 3 *
      (item.isInstancedMesh ? item.count : 1), 0);
  assert.equal(backdrop.triangleCount, triangles);
  assert.ok(triangles > 0 && triangles < 450);
  assert.equal(group.getObjectByName('StudyTaperedLegs').count, 4);
  assert.equal(group.getObjectByName('StudyPilasters').count, 4);
  close(bounds(group.getObjectByName('StudyTableApron')).max.y, -.40);
  assert.equal(group.getObjectByName('StudyFloor').position.y, -3.8);
  assert.equal(group.getObjectByName('StudyMoonWindowGlass').material.emissiveIntensity, .45);
  const lamps = group.children.filter(item => item.isSprite);
  assert.deepEqual(lamps.map(lamp => lamp.position.toArray()), [[-6.2, 3.6, -8.3], [6.2, 3.6, -8.3]]);
  assert.ok(lamps.every(lamp => lamp.material === lamps[0].material));
  const texture = lamps[0].material.map;
  assert.deepEqual([texture.image.width, texture.image.height], [64, 64]);
  assert.equal(lamps[0].material.depthWrite, false);
  assert.equal(lamps[0].material.blending, THREE.AdditiveBlending);
  assert.equal(lamps[0].material.opacity, .14);
  scene.environment = new THREE.Texture();
  for (const options of [
    { mode: 'hero', width: 700 }, { mode: 'lobby', width: 500 }, { mode: 'game', width: 851 },
  ]) {
    backdrop.update(options);
    assert.equal(group.visible, true);
    assert.equal(group.getObjectByName('StudyFloor').material.envMap, scene.environment);
  }
  for (const options of [
    { mode: 'game', width: 850 }, { mode: 'game', width: 1440, compact: true },
    { mode: 'hero', width: 1440, lowPower: true }, { mode: 'hero', width: 1440, homePortrait: true },
  ]) {
    backdrop.update(options);
    assert.equal(group.visible, false);
    assert.equal(group.getObjectByName('StudyFloor').material.envMap, null);
  }
  backdrop.update({ mode: 'hero' });
  const owned = new Set([texture]);
  for (const item of group.children) {
    if (item.isInstancedMesh) owned.add(item);
    if (!item.isSprite) owned.add(item.geometry);
    owned.add(item.material);
  }
  const releases = [...owned].map(disposalCount);
  const sharedReleases = [scene.environment, lamps[0].geometry].map(disposalCount);
  backdrop.dispose(); backdrop.dispose(); backdrop.update({ mode: 'hero' });
  assert.equal(group.parent, null);
  assert.ok(releases.every(count => count() === 1));
  assert.ok(sharedReleases.every(count => count() === 0));
  scene.environment.dispose();
});

test('relief coins stay in the original layout envelope and the shared resources release once', async t => {
  const table = await makeTable(t);
  const [coin] = table.coins.children, { geometry, material } = coin;
  assert.equal(table.coins.children.length, 7);
  assert.deepEqual(table.coins.position.toArray(), [3.85, 0, 2.6]);
  assert.equal(table.tableProps.find(entry => entry.group === table.coins).group, table.coins);
  assert.ok(table.coins.children.every(item => item.geometry === geometry && item.material === material));
  assert.equal(geometry.type, 'LatheGeometry');
  assert.equal(material.color.getHexString(), 'd8b35a');
  assert.deepEqual([material.metalness, material.roughness, material.envMapIntensity], [.85, .24, 1.45]);

  const formerGeometry = new THREE.CylinderGeometry(.16, .16, .045, 20);
  const former = new THREE.Group();
  former.position.copy(table.coins.position); former.scale.copy(table.coins.scale);
  for (const item of table.coins.children) {
    const oldCoin = new THREE.Mesh(formerGeometry, material);
    oldCoin.position.copy(item.position); oldCoin.rotation.copy(item.rotation);
    former.add(oldCoin);
  }
  const actual = bounds(table.coins), original = bounds(former);
  for (const corner of ['min', 'max']) actual[corner].toArray().forEach((value, i) => close(value, original[corner].getComponent(i)));
  formerGeometry.dispose();

  assert.equal(table.backdrop.group.visible, true);
  assert.equal(table.surround.visible, false);
  table.low = true;
  table.updateAssetLighting();
  assert.equal(table.backdrop.group.visible, false);
  assert.equal(table.surround.visible, true);
  const releases = [geometry, material].map(disposalCount);
  table.dispose(); table.dispose();
  assert.ok(releases.every(count => count() === 1));
});
