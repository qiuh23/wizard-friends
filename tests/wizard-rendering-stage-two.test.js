import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { TABLE_ASSETS, WizardTableAssets } from '../src/rendering/wizard-assets.mjs';
import { createStudyBackdrop } from '../src/rendering/wizard-backdrop.mjs';
import { createWizardEnvironment } from '../src/rendering/wizard-environment.mjs';
import { createTableRipples } from '../src/rendering/wizard-effects.mjs';
import { frameTableCamera, projectedFeltBounds, TABLE_DEPTH_SCALE, TABLE_FELT } from '../src/rendering/table-framing.mjs';
import { adaptiveTablePlaySlots, computeTableZones, tablePlaySlots } from '../src/table-layout.js';
import { readWizardGLB } from './fixtures/wizard-glb.mjs';

const noop = () => {};
const bounds = object => new THREE.Box3().setFromObject(object);
const close = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-7, `${value} ≠ ${expected}`);

function disposalCount(resource) {
  let count = 0;
  resource.addEventListener('dispose', () => count++);
  return () => count;
}

async function assetFixture() {
  return new Map(await Promise.all(TABLE_ASSETS.map(async name => [name, await readWizardGLB(name)])));
}

async function makeTable(t, loader) {
  const context = { fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, bezierCurveTo: noop, stroke: noop,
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
    figurines: { dispose: noop, update: noop }, requestDraw: noop,
    requestResize() { this.resize(); },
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
    assert.equal(table.assets.status, 'tier1');
    assert.equal(table.deck, deck);
    assert.deepEqual(deck.children, fallback);
    assert.deepEqual(table.deckScreenRect(), pick);
    assert.ok(table.scene.getObjectByName('WizardAccentProps'));
  }
  error = null;
  assert.equal(await table.assets.load(), true);
  assert.equal(deck.children[0].name, 'WizardCardCasket');
});

test('the four accent GLBs and their AO restore desktop transforms and retain bottle PBR ownership', async t => {
  const models = await assetFixture(), table = await makeTable(t, loaderFor(models));
  assert.equal(await table.assets.load(), true);
  const group = table.scene.getObjectByName('WizardAccentProps');
  const expected = [
    ['wizard_potion_tray', [5.35, .36, -.15 * TABLE_DEPTH_SCALE], -.35, .60, .74],
    ['wizard_ink_quill', [-5.35, .36, .05 * TABLE_DEPTH_SCALE], .45, .65, .78],
    ['wizard_astrolabe', [3.35, .36, -3.42 * TABLE_DEPTH_SCALE], -.22, .62, .78],
    ['wizard_scroll', [-3.25, .36, -3.45 * TABLE_DEPTH_SCALE], .18, .64, .76],
  ];
  assert.equal(group.children.length, 4);
  const { root, rings, core } = table.assets.astrolabe;
  assert.equal(root, group.getObjectByName('wizard_astrolabe'));
  assert.ok(rings && core);
  assert.equal(rings, root.getObjectByName('AstrolabeRings'));
  assert.equal(core, root.getObjectByName('AstrolabeCore'));
  assert.ok(table.tableProps.every(({ group: item }) => !group.children.includes(item)));
  const shadows = expected.map(([, [x, , z]]) => table.assets.contactShadows.shadows.find(shadow =>
    shadow.visible && Math.abs(shadow.position.x - x) < 1e-7 && Math.abs(shadow.position.z - z) < 1e-7));
  assert.ok(shadows.every(shadow => shadow?.userData.isContactShadow && shadow.position.y === .3542));
  table.width = 390;
  table.height = 844;
  table.frameGameTable(390, 844);
  table.resize();
  assert.ok(group.children.every(prop => prop.visible && prop.scale.x < .6));
  assert.ok(shadows.every(shadow => shadow.visible));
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
    { width: 390, height: 844 }, { width: 850 }, { compact: true }, { lowPower: true },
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
    { mode: 'game', width: 390 }, { mode: 'game', width: 844, compact: true }, { mode: 'hero', width: 390, homePortrait: true },
    { mode: 'hero', width: 700 }, { mode: 'lobby', width: 500 }, { mode: 'game', width: 851 },
  ]) {
    backdrop.update(options);
    assert.equal(group.visible, true);
    assert.equal(group.getObjectByName('StudyFloor').material.envMap, scene.environment);
  }
  for (const options of [
    { mode: 'game', width: 844, compact: true, lowPower: true },
    { mode: 'hero', width: 1440, lowPower: true }, { mode: 'hero', width: 390, homePortrait: true, lowPower: true },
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
  close(table.coins.position.x, 3.85);
  close(table.coins.position.z, 2.6 * TABLE_DEPTH_SCALE);
  close(table.coins.position.y + .3775 * table.coins.scale.y, TABLE_FELT.y);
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

test('round and completed tricks steer the existing astrolabe pivots and tint the existing crystal light', async t => {
  const table = await makeTable(t, loaderFor(await assetFixture()));
  await table.assets.load();
  const { rings, core } = table.assets.astrolabe;
  const { orbPoint, crystal } = table.assetLighting;
  const initial = orbPoint.color.clone();
  table.state = { round: 2, completedTricks: 1, trump: 'red' };
  table.animationTime = 240;
  assert.equal(table.updateAssetLighting().pointLights, 6);
  const phase = 2 * Math.PI / 6 + Math.PI / 30;
  close(rings.rotation.y, phase + .00022 * 240);
  close(rings.rotation.x, Math.sin(240 * .00035) * .14);
  close(core.rotation.y, -.65 * rings.rotation.y);
  assert.equal(crystal.runeHalo.material.uniforms.suitIndex.value, 2);
  assert.ok(table.assets.hasActiveTransition);
  const half = orbPoint.color.clone();
  assert.ok(!half.equals(initial));
  const before = [rings.rotation.toArray(), core.rotation.toArray()];
  table.paused = true;
  table.animationTime = 1800;
  table.updateAssetLighting();
  assert.deepEqual([rings.rotation.toArray(), core.rotation.toArray()], before);
  assert.ok(orbPoint.color.equals(half));
  table.paused = false;
  table.animationTime += 240;
  table.updateAssetLighting();
  assert.ok(orbPoint.color.equals(initial.lerp(new THREE.Color('#e07368'), .26)));
  assert.equal(table.assets.hasActiveTransition, false);
  for (const time of [4000, 12000]) {
    table.assets.update({ ...table.state, width: 1400, reducedMotion: true, time });
    close(rings.rotation.y, phase);
    close(rings.rotation.x, 0);
    close(core.rotation.y, -.65 * phase);
  }
  table.assets.update({ width: 1400, lowPower: true, time: 15000 });
  close(rings.rotation.y, phase);
  close(core.rotation.y, -.65 * phase);
});

test('viewer-relative stacks fit the felt outside the play circle and clear each real desktop prop', async t => {
  const table = await makeTable(t, loaderFor(await assetFixture()));
  await table.assets.load();
  const { trickTokenPool, accents, corners } = table.assets;
  const batch = trickTokenPool.children[0];
  const obstacles = [...table.tableProps, ...accents.map(({ wrapper }) => ({ group: wrapper }))]
    .map(({ group }) => bounds(group));
  const matrix = new THREE.Matrix4();
  for (const plate of corners.children) {
    plate.geometry.computeBoundingBox();
    for (let i = 0; i < plate.count; i++) {
      plate.getMatrixAt(i, matrix);
      obstacles.push(plate.geometry.boundingBox.clone().applyMatrix4(matrix));
    }
  }
  for (const n of [3, 4, 5, 6]) {
    const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, won: i + 1 }));
    table.state = { players };
    table.viewer = 'p2';
    table.updateAssetLighting();
    const counts = [...players.slice(2), ...players.slice(0, 2)].map(p => p.won);
    assert.deepEqual(table.trickCounts, counts);
    let index = 0, previousAngle = -1;
    for (const count of counts) {
      batch.getMatrixAt(index, matrix);
      const p = new THREE.Vector3().setFromMatrixPosition(matrix);
      const angle = index === 0 ? 0 : THREE.MathUtils.euclideanModulo(Math.atan2(-p.x, p.z), 2 * Math.PI);
      assert.ok(angle > previousAngle);
      previousAngle = angle;
      if (!index) assert.ok(Math.abs(p.x) < .02 && p.z > 2.9);
      // A conservative .17 radius includes all yaw and micro-offsets.
      assert.ok(Math.abs(p.x) + .17 < 5.17 && Math.abs(p.z) + .17 < TABLE_FELT.halfDepth);
      assert.ok(Math.hypot(p.x, p.z) - .17 > 2.82);
      const stack = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(p.x, .57, p.z), new THREE.Vector3(.34, .46, .34));
      for (const obstacle of obstacles) assert.ok(!stack.intersectsBox(obstacle), JSON.stringify({ p, obstacle }));
      index += count;
      batch.getMatrixAt(index - 1, matrix);
      close(matrix.elements[13], .352 + (count - 1) * .052);
    }
    assert.equal(index, batch.count);
  }
  table.mode = 'lobby';
  table.updateAssetLighting();
  assert.deepEqual(table.trickCounts, []);
  assert.equal(batch.count, 0);
});

test('full stacks avoid reserved card slots in projection without rewriting unchanged visible pockets', async t => {
  const table = await makeTable(t, loaderFor(await assetFixture()));
  await table.assets.load();
  const batch = table.assets.trickTokenPool.children[0], matrix = new THREE.Matrix4();
  const obstacles = [...table.tableProps.map(p => bounds(p.group)), ...table.assets.accents.map(p => bounds(p.wrapper))];
  let relocated = false;
  for (const [width, height] of [[900, 541], [900, 600], [900, 601], [1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
    table.width = width;
    table.height = height;
    table.camera.aspect = width / height;
    table.frameGameTable(width, height);
    const projection = new THREE.Matrix4().multiplyMatrices(table.camera.projectionMatrix, table.camera.matrixWorldInverse);
    const feltBounds = projectedFeltBounds(table.camera, width, height);
    for (const handPeeking of [true, false]) for (const n of [3, 4, 5, 6]) {
      const players = Array.from({ length: n }, (_, id) => ({ id, won: 8 }));
      table.state = { players };
      const { stageRect, landscape } = computeTableZones({ width, height, feltBounds, handPeeking });
      const layout = (landscape < .5 && tablePlaySlots(stageRect, players, 112)) ||
        adaptiveTablePlaySlots(stageRect, players, [], 112);
      assert.ok(layout);
      table.layoutSnapshot = { layout, canvasRect: { width, height, left: 0, top: 0 } };
      table.updateAssetLighting();
      if (height <= 600) {
        assert.equal(batch.count, 0, 'strip keeps token stacks off the compact felt');
        continue;
      }
      assert.equal(batch.count, n * 8, `${width}x${height}, ${n} players, peek=${handPeeking}`);
      const version = batch.instanceMatrix.version;
      table.layoutSnapshot = { layout, canvasRect: { ...table.layoutSnapshot.canvasRect } };
      table.updateAssetLighting();
      assert.equal(batch.instanceMatrix.version, version);
      for (let i = 0; i < batch.count; i++) {
        batch.getMatrixAt(i, matrix);
        const p = new THREE.Vector3().setFromMatrixPosition(matrix);
        if (!i && Math.abs(p.x) > 1) relocated = true;
        p.y += .0275;
        const token = new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(.282, .055, .282));
        for (const obstacle of obstacles) assert.ok(!token.intersectsBox(obstacle), JSON.stringify({ p, obstacle }));
        const projected = token.applyMatrix4(projection);
        for (const { rect } of layout.slots.values()) {
          assert.ok(rect.left >= (1 + projected.max.x) * width / 2 || rect.right <= (1 + projected.min.x) * width / 2 ||
            rect.top >= (1 - projected.min.y) * height / 2 || rect.bottom <= (1 - projected.max.y) * height / 2);
        }
      }
    }
  }
  assert.ok(relocated);
});

test('the game scheduler stops on the final fade frame and wakes for real motion', async t => {
  const table = await makeTable(t, loaderFor(await assetFixture()));
  table.renderer.render = t.mock.fn();
  table.trump.visible = false;
  await table.assets.load();
  assert.equal(table.animate(1000), 0);
  assert.equal(table.animate(1100), 0);
  assert.equal(table.animate(1200), 0);
  assert.equal(table.animate(1210), null);
  assert.equal(table.assets.hasActiveTransition, false);
  assert.equal(table.renderer.render.mock.callCount(), 4);
  table.ripples.trigger({ x: 0, z: 0, time: 210 });
  assert.equal(table.animate(1230), 33);
  table.motion = { snapshot: () => ({ animating: true, time: 1000 }) };
  assert.equal(table.animate(1250), 0);
  table.motion = { snapshot: () => ({ animating: false, time: 1100 }) };
  assert.equal(table.animate(1260), null);
});
