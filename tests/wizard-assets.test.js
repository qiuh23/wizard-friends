import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import * as THREE from 'three';
import { frameHomeCamera, orbitHomeCamera, TABLE_DEPTH_SCALE } from '../src/rendering/table-framing.mjs';
import { adaptiveTablePlaySlots, fitCompactTablePlaySlots } from '../src/table-layout.js';
import { HOME_SHOWCASE_ASSETS, FIGURINE_ASSETS, TABLE_ASSETS, TIER1_ASSETS, TIER2_ASSETS, TIER2_CONCURRENCY, WizardAssetLibrary, WizardTableAssets, disposeObjectResources } from '../src/rendering/wizard-assets.mjs';
import { enhanceTablePBRMaterials } from '../src/rendering/wizard-environment.mjs';
import { readWizardGLB, wizardAssetDirectory as directory } from './fixtures/wizard-glb.mjs';

const manifest = JSON.parse(await fs.readFile(new URL('manifest.json', directory)));
const parsed = new Map(await Promise.all(Object.keys(manifest.assets).map(async name => [name, await readWizardGLB(name)])));

function fakeTable() {
  const scene = new THREE.Scene(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const group = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(geometry, material)); scene.add(g); return g; };
  const candles = Array.from({ length: 4 }, group);
  const legacyLights = Array.from({ length: 8 }, (_, i) => {
    const light = i < 3 ? new THREE.DirectionalLight() : new THREE.PointLight();
    (i < 4 ? scene : candles[i - 4]).add(light); return light;
  });
  const table = { scene, candles, legacyLights, tableSurface: [group(), group()], tableInlay: group(),
    book: group(), orbStand: group(), deck: group(), trumpRingMaterial: new THREE.MeshBasicMaterial(),
    renderer: { toneMappingExposure: 1.4, shadowMap: { enabled: false } },
    resize() { this.resizeCount = (this.resizeCount || 0) + 1; }, requestDraw() {} };
  return table;
}
const clonedLoader = () => ({ loadAsync: async url => {
  const name = url.split('/').at(-1).replace('.glb', '');
  return { scene: parsed.get(name).scene.clone(true) };
} });

test('all 32 Meshopt GLBs match v6 checksums, node contracts, exact dimensions and vertex shading', async () => {
  const checksums = JSON.parse(await fs.readFile(new URL('checksums.json', directory)));
  assert.equal(manifest.version, 6);
  assert.deepEqual(manifest.lods, ['high', 'low']);
  assert.equal(TABLE_ASSETS.length, 14);
  assert.deepEqual([...parsed.keys()].sort(), [...TABLE_ASSETS, ...Object.values(FIGURINE_ASSETS)].sort());
  const files = manifest.lods.flatMap(lod => [...parsed.keys()].map(name => `${lod}/${name}.glb`)).sort();
  assert.equal(files.length, 32);
  assert.deepEqual(Object.keys(checksums).sort(), files);
  assert.deepEqual((await fs.readdir(directory, { recursive: true })).filter(name => name.endsWith('.glb')).sort(), files);
  const required = { wizard_candle: ['Flame'], wizard_orb_stand: ['Orb'], wizard_astrolabe: ['AstrolabeRings', 'AstrolabeCore'],
    wizard_figurine_jester: ['JesterBells'], wizard_figurine_wizard: ['StaffCrystal'] };
  for (const name of parsed.keys()) for (const lod of manifest.lods) {
    const asset = manifest.assets[name][lod];
    const { bytes, scene, scenes, parser: { json } } = lod === 'high' ? parsed.get(name) : await readWizardGLB(name, lod);
    assert.equal(asset.file, `${lod}/${name}.glb`);
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), checksums[asset.file]);
    assert.equal(asset.sha256, checksums[asset.file]);
    assert.equal(bytes.length, asset.bytes);
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(4), 2);
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    assert.ok(json.extensionsRequired.includes('EXT_meshopt_compression') && asset.meshopt);
    assert.ok(json.bufferViews.every(view => view.extensions?.EXT_meshopt_compression));
    assert.equal(json.images?.length ?? 0, 0);
    assert.equal(json.textures?.length ?? 0, 0);
    assert.equal(bytes.indexOf(Buffer.from('89504e470d0a1a0a', 'hex')), -1);
    assert.ok(json.buffers.every(buffer => !buffer.uri));
    assert.deepEqual(json.nodes.map(node => node.name), asset.nodes);
    assert.deepEqual(json.materials.map(material => material.name), asset.materials);
    for (const node of [...asset.nodes, ...(required[name] ?? [])]) assert.ok(scene.getObjectByName(node), node);
    for (const root of scenes) root.traverse(object => assert.ok(!object.isLight && !object.isCamera));
    const box = new THREE.Box3().setFromObject(scene, true);
    assert.ok(Math.abs(box.min.y) < .0002);
    box.getSize(new THREE.Vector3()).toArray().forEach((size, i) =>
      assert.ok(Math.abs(size - asset.dimensions_gltf_xyz[i]) < 1e-6, asset.file));
    let triangles = 0;
    scene.traverse(mesh => {
      if (!mesh.isMesh) return;
      assert.ok(mesh.material.vertexColors && mesh.geometry.attributes.color);
      triangles += mesh.geometry.index.count / 3;
    });
    assert.equal(triangles, asset.triangles);
  }
});

test('v6 wood and felt keep baked vertex colors and only use microtextures at full quality', () => {
  const frame = parsed.get('wizard_table_carved_frame').scene.clone(true);
  const felt = parsed.get('wizard_table_felt').scene.clone(true);
  const pbr = enhanceTablePBRMaterials({ THREE, frame, felt });
  for (const low of [false, true, false]) {
    pbr.setLow(low);
    for (const root of [frame, felt]) root.traverse(mesh => {
      if (!mesh.isMesh) return;
      assert.ok(mesh.material.vertexColors && mesh.geometry.attributes.color);
      if (mesh.material.name === 'Walnut') assert.equal(mesh.material.normalMap, low ? null : pbr.textures.woodNormal);
      if (mesh.material.name === 'Felt_emerald') {
        assert.equal(mesh.material.normalMap, low ? null : pbr.textures.feltNormal);
        assert.equal(mesh.material.roughnessMap, low ? null : pbr.textures.feltRoughness);
        assert.equal(Boolean(mesh.geometry.attributes.uv1), !low);
      }
    });
  }
  assert.equal(Object.keys(pbr.textures).length, 3);
  pbr.dispose();
});

test('a partially authored Felt adds just the missing map and confines UV changes to its clone', () => {
  const authored = new THREE.Texture(), geometry = new THREE.PlaneGeometry();
  for (const missing of ['normalMap', 'roughnessMap']) {
    const present = missing === 'normalMap' ? 'roughnessMap' : 'normalMap';
    const material = new THREE.MeshStandardMaterial({ name: 'Felt_emerald', roughness: .68,
      normalScale: new THREE.Vector2(.43, .51), [present]: authored });
    const mesh = new THREE.Mesh(geometry, material);
    const pbr = enhanceTablePBRMaterials({ THREE, felt: mesh });
    assert.equal(Object.keys(pbr.textures).length, 1);
    assert.equal(mesh.material[present], authored);
    assert.equal(mesh.material[missing], Object.values(pbr.textures)[0]);
    assert.notEqual(mesh.geometry, geometry);
    assert.ok(mesh.geometry.attributes.uv1);
    assert.equal(geometry.attributes.uv1, undefined);
    if (present === 'normalMap') assert.ok(mesh.material.normalScale.equals(material.normalScale));
    else assert.equal(mesh.material.roughness, .68);
    pbr.setLow(true);
    assert.equal(mesh.geometry, geometry);
    assert.equal(mesh.material[missing], null);
    pbr.dispose();
    material.dispose();
  }
  authored.dispose();
  geometry.dispose();
});
test('one pending load per URL; rejected requests can retry', async () => {
  let calls = 0;
  const library = new WizardAssetLibrary({ loadAsync: async () => { calls++; if (calls === 1) throw Error('404'); return { scene: new THREE.Group() }; } });
  const first = library.load('test'); assert.equal(first, library.load('test'));
  await assert.rejects(first, /404/); assert.equal(calls, 1);
  await library.load('test'); await library.load('test'); assert.equal(calls, 2);
  library.dispose(); await assert.rejects(library.load('test'), /disposed/);
});

test('progressive install retains wrappers, card-height clearance, eight exact old lights and trump material', async () => {
  const table = fakeTable(), oldBook = table.book, oldOrb = table.orbStand, oldDeck = table.deck, oldCandles = [...table.candles];
  const assets = new WizardTableAssets(table, { loader: clonedLoader() });
  assert.equal(await assets.load(), true); assert.equal(assets.status, 'ready');
  assert.equal(table.book, oldBook); assert.equal(table.orbStand, oldOrb); assert.deepEqual(table.candles, oldCandles);
  assert.equal(table.deck, oldDeck);
  assert.equal(oldDeck.children.length, 1);
  assert.equal(oldDeck.children[0].name, 'WizardCardCasket');
  assert.ok(Math.abs(new THREE.Box3().setFromObject(oldDeck).min.y - .36) < 1e-8);
  assert.equal(table.tableSurface.length, 2); assert.equal(table.legacyLights.every(light => !light.visible), true);
  assert.equal(table.scene.children.filter(object => object.name === 'WizardLightingV4').length, 1);
  assert.equal(table.orb.name, 'Orb');
  for (const i of [2, 3]) {
    const companion = table.scene.getObjectByName(`WizardCompanionCandle_${i}`);
    assert.ok(companion); assert.equal(companion.parent, assets.candles[i].visualRoot);
    assert.equal(companion.scale.x, .56);
    assert.equal(companion.getObjectByName('Flame').material.name, 'WizardCandleFlame');
  }
  const felt = new THREE.Box3().setFromObject(table.tableSurface[1]);
  assert.ok(felt.max.y < .382); assert.ok(Math.abs(felt.max.y - .35) < .001);
  table.tableInlay.traverse(mesh => {
    if (!mesh.isMesh) return;
    assert.notEqual(mesh.material, table.trumpRingMaterial);
    assert.equal(mesh.material.isMeshStandardMaterial, true);
    assert.equal(mesh.material.color.getHexString(), 'a98a4a');
    assert.equal(mesh.material.metalness, .78);
    assert.equal(mesh.material.roughness, .34);
    assert.equal(mesh.material.envMapIntensity, 1.4);
    assert.ok(mesh.material.emissive.equals(table.trumpRingMaterial.color));
  });
  const state = assets.update({ mode: 'game', width: 1440, height: 900, reducedMotion: true });
  assert.equal(state.pointLights, 6); assert.equal(state.shadowPointLights, 0);
  assert.equal(assets.corners.visible, true);
  for (const [i, candle] of assets.candles.entries()) {
    assert.equal(candle.flame.material.name, 'WizardCandleFlame');
    assert.ok(Math.abs(candle.visualRoot.getWorldPosition(new THREE.Vector3()).y - .36) < 1e-8);
    assert.ok(candle.flame.getWorldPosition(new THREE.Vector3()).distanceTo(table.assetLighting.points[i].getWorldPosition(new THREE.Vector3())) < 1e-8);
  }
  assert.equal(await assets.load(), false); assert.ok(table.resizeCount > 0);
  assets.dispose(); assert.equal(table.scene.getObjectByName('WizardLightingV4'), undefined);
});

test('missing flame retains procedural candles and legacy lighting until retry', async () => {
  const table = fakeTable(), fallback = table.candles[0].children[0];
  const source = clonedLoader(); let missing = true;
  const assets = new WizardTableAssets(table, { loader: { loadAsync: async url => {
    const gltf = await source.loadAsync(url);
    if (missing && url.endsWith('/wizard_candle.glb')) gltf.scene.getObjectByName('Flame').removeFromParent();
    return gltf;
  } } });
  assert.equal(await assets.load(), true); assert.equal(assets.status, 'ready');
  assert.match(assets.error.message, /Missing flame/);
  assert.equal(table.candles[0].children[0], fallback);
  assert.equal(table.legacyLights.every(light => light.visible), true); assert.ok(!table.assetLighting);
  missing = false;
  assert.equal(await assets.load(), true); assert.equal(assets.status, 'ready');
  assets.dispose();
});

test('404 preserves fallback and one explicit retry installs without duplicate lights', async () => {
  const table = fakeTable(), source = clonedLoader(); let fail = true, calls = 0;
  const assets = new WizardTableAssets(table, { loader: { loadAsync: async url => {
    calls++; if (fail && url.endsWith('/wizard_table_felt.glb')) throw Error('404 felt');
    return source.loadAsync(url);
  } } });
  const felt = table.tableSurface.at(-1);
  assert.equal(await assets.load(), false); assert.equal(table.tableSurface.at(-1), felt);
  assert.equal(assets.status, 'tier1');
  assert.equal(calls, 14); fail = false;
  assert.equal(await assets.load(), true); assert.equal(calls, 15);
  assert.equal(table.scene.children.filter(object => object.name === 'WizardLightingV4').length, 1);
  assets.dispose();
});

test('late load after disposal never installs and releases shared resources once', async () => {
  const table = fakeTable(), root = new THREE.Group(), geometry = new THREE.BoxGeometry(), texture = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({ map: texture, normalMap: texture });
  root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  const disposed = { geometry: 0, material: 0, texture: 0 };
  for (const [key, item] of Object.entries({ geometry, material, texture })) item.addEventListener('dispose', () => disposed[key]++);
  let resolve; const promise = new Promise(r => { resolve = r; });
  const assets = new WizardTableAssets(table, { loader: { loadAsync: () => promise } });
  const pending = assets.load(); assets.dispose(); assets.dispose(); resolve({ scene: root });
  assert.equal(await pending, false); assert.equal(assets.status, 'disposed'); assert.equal(table.resizeCount, undefined);
  assert.deepEqual(disposed, { geometry: 1, material: 1, texture: 1 });
});

test('shared texture bitmaps, geometry and materials are released only once', () => {
  const root = new THREE.Group(), geometry = new THREE.BoxGeometry(); let closed = 0;
  const bitmap = { close() { closed++; } }, map = new THREE.Texture(bitmap), normalMap = new THREE.Texture(bitmap);
  const material = new THREE.MeshStandardMaterial({ map, normalMap });
  root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  const released = disposeObjectResources([root, root]);
  disposeObjectResources([root], [map, normalMap], released); assert.equal(closed, 1);
});

test('installed crystal and lantern retain their accents beside four working candle lights', async () => {
  const table = fakeTable(), assets = new WizardTableAssets(table, { loader: clonedLoader() });
  assert.equal(await assets.load(), true);
  const rig = table.assetLighting;
  const originalExposure = 1.25;
  let state = assets.update({ width: 1440, height: 900, time: 210 });
  assert.equal(state.pointLights, 6); assert.equal(state.exposure, originalExposure);
  assert.deepEqual(rig.points.map(p => p.visible), [true, true, true, true]);
  assert.equal(rig.orbPoint.visible, true); assert.equal(rig.lanternPoint.visible, true);
  assert.equal(table.orb.material.name, 'CrystalShell');
  assert.equal(table.orb.material.transparent, true); assert.equal(table.orb.material.depthWrite, false);
  assert.equal(table.orb.material.transmission, 0);
  assert.ok(table.orb.getWorldPosition(new THREE.Vector3()).distanceTo(rig.orbPoint.getWorldPosition(new THREE.Vector3())) < 1e-8);
  assert.equal(rig.crystal.pool.position.y, .356);
  assert.ok(rig.crystal.pool.position.y < .382);
  const lantern = table.scene.getObjectByName('WizardLantern');
  assert.equal(lantern.visible, true);
  assert.equal(lantern.parent, table.candles[2]);
  assert.equal(rig.warmth.lanternCore.parent, lantern);
  assert.ok(rig.warmth.lanternCore.material.opacity > .5);
  assert.ok(Math.abs(lantern.getWorldPosition(new THREE.Vector3()).y - .36) < 1e-8);
  for (const options of [{ width: 390, height: 844 }, { compact: true }]) {
    state = assets.update(options);
    assert.equal(state.pointLights, 6);
    assert.equal(rig.orbPoint.visible, true); assert.equal(rig.lanternPoint.visible, true);
    assert.equal(lantern.visible, true); assert.equal(assets.corners.visible, true);
    state = assets.update({ ...options, lowPower: true });
    assert.equal(state.pointLights, 2);
    assert.equal(rig.orbPoint.visible, false); assert.equal(rig.lanternPoint.visible, false);
    assert.equal(lantern.visible, false); assert.equal(rig.crystal.pool.visible, true);
  }
  assets.update({ width: 1440, height: 900 });
  assert.equal(lantern.visible, true); assert.equal(rig.orbPoint.visible, true);
  table.orbStand.visible = false;
  assert.equal(assets.update({}).pointLights, 5);
  assert.equal(rig.crystal.pool.visible, false); assert.equal(rig.orbPoint.visible, false);
  table.candles[2].visible = false;
  assert.equal(assets.update({}).pointLights, 3); assert.equal(rig.lanternPoint.visible, false);
  table.orbStand.visible = true; table.orbStand.removeFromParent();
  assets.update({}); assert.equal(rig.crystal.pool.visible, false);
  assets.dispose(); assert.equal(table.scene.getObjectByName('OrbTableGlow'), undefined);
});

async function tableFixture(t) {
  const noop = () => {};
  const context = { fillRect:noop, beginPath:noop, moveTo:noop, lineTo:noop, bezierCurveTo:noop, stroke:noop,
    roundRect:noop, fill:noop, createRadialGradient:()=>({addColorStop:noop}) };
  const globals = { matchMedia:()=>({matches:false}), document:{createElement:()=>({getContext:()=>context})},
    getComputedStyle: node => node.style };
  for (const [key, value] of Object.entries(globals)) {
    const prior = globalThis[key];
    globalThis[key] = value;
    t.after(() => { if (prior) globalThis[key] = prior; else delete globalThis[key]; });
  }
  const { TableScene } = await import('../src/table-scene.js');
  const table = Object.assign(Object.create(TableScene.prototype), {
    scene:new THREE.Scene(), camera:new THREE.PerspectiveCamera(), host:{closest:()=>null}, phoneQuality:true,
    candles:[], flames:[], legacyLights:[], cards:new Map(), renderer:{toneMappingExposure:1.4, shadowMap:{enabled:false}},
    face:()=>null, requestResize:noop, requestDraw:noop,
  });
  table.buildTable();
  table.buildTrump();
  return table;
}

test('phone quality swaps real LODs and fits every mobile mesh between HUD, seats, card slots and hand', async t => {
  const table = await tableFixture(t);
  table.mode = 'game';
  const calls = [];
  const assets = table.assets = new WizardTableAssets(table, { loader:{ loadAsync(url) { calls.push(url); return decoded(url); } } });
  t.after(() => { assets.dispose(); table.backdrop.dispose(); });
  const players = Array.from({length:6}, (_,id) => ({ id, won:2 }));
  for (const low of [false, true, false]) {
    calls.length = 0;
    assert.equal(await assets.setLow(low), true);
    assert.equal(calls.length, low ? 7 : 14);
    assert.ok(calls.every(url => url.includes(low ? '/low/' : '/high/')));
    for (const [width,height] of [[320,568],[360,640],[390,844],[430,932],[568,320],[640,320],[667,275],[740,320],[844,390],[932,430]]) {
      const compact = width > height;
      const [left,right,top,bottom] = compact ? [47,21,0,0] : [0,0,44,34];
      const style = {paddingLeft:left, paddingRight:right, paddingTop:top, paddingBottom:bottom};
      table.host = {closest:()=>({dataset:{layoutMode:compact?'strip':'ring'}, style})};
      table.width = width;
      table.height = height;
      table.frameGameTable(width, height);
      const projection = new THREE.Matrix4().multiplyMatrices(table.camera.projectionMatrix, table.camera.matrixWorldInverse);
      for (const count of [0, 3, 4, 5, 6]) {
        const withSeats = count > 0;
        const seated = players.slice(0, count);
        table.state = { players: seated };
        const seats = new Map(seated.slice(1).map(({id},i) => {
          const x = left + (width-left-right)*(i+.5)/(count-1);
          return [id,{rect:{left:x-24,right:x+24,top:top+56,bottom:top+88}}];
        }));
        const area = {left:compact ? width*.17 : 10, right:width-right-10, top:top+94, bottom:height-bottom-106};
        const layout = withSeats && (adaptiveTablePlaySlots(area,seated,[],112) ?? fitCompactTablePlaySlots(area,seated,[]));
        if (withSeats) assert.ok(layout);
        table.layoutSnapshot = withSeats ? {canvasRect:{left:0,top:0,width,height}, seats, layout} : null;
        table.layoutDecorations(width,height);
        const summary = table.updateAssetLighting();
        assert.equal(summary.pointLights,low?2:6);
        assert.equal(summary.shadowPointLights,0);
        assert.equal(table.backdrop.group.visible,!low);
        assert.equal(table.surround.visible,low);
        const rich = !low && (!compact || width>=640);
        assert.equal(Boolean(assets.accentProps?.visible),rich);
        assert.equal(Boolean(assets.trickTokenPool?.visible),false);
        assert.equal(table.deck.visible,true);
        for (const prop of [table.book, table.coins]) assert.equal(prop.visible,rich);
        const accents = assets.accents.filter(a => a.wrapper.visible);
        assert.equal(accents.length,rich?4:0);
        for (const {wrapper} of accents) assert.ok(Math.abs(wrapper.position.y-.36)<1e-6);
        const roots = [...table.tableProps.map(p=>p.group), ...accents.map(a=>a.wrapper)].filter(g=>g.visible);
        for (const time of [0,3500,9000]) {
          table.animationTime = time;
          table.orb.rotation.y = time*.0002;
          table.updateAssetLighting();
          if (rich) assert.equal(assets.astrolabe.rings.rotation.y, time*.00022);
          const occupied = withSeats ? [...seats.values(), ...layout.slots.values()].map(s=>s.rect) : [];
          for (const root of roots) {
            const box = new THREE.Box3();
            root.updateWorldMatrix(true,true);
            root.traverseVisible(mesh => {
              if (!mesh.isMesh || mesh.isSprite || mesh.userData.isContactShadow) return;
              if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
              box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
            });
            const label = width+'x'+height+' '+(root.name || table.tableProps.findIndex(p=>p.group===root))+' seats='+count;
            assert.ok(Math.abs(box.min.y-.36)<.001, label+' grounded at '+box.min.y);
            assert.ok(Math.abs(root.position.x)<=6 && Math.abs(root.position.z)<=3.9,label);
            box.applyMatrix4(projection);
            const b = {left:(1+box.min.x)*width/2, right:(1+box.max.x)*width/2,
              top:(1-box.max.y)*height/2, bottom:(1-box.min.y)*height/2};
            assert.ok(b.left>=left+8 && b.right<=width-right-8 && b.top>=top+56 && b.bottom<=height-bottom-100,
              label+' outside '+JSON.stringify(b));
            if (compact) assert.ok(b.right<=left+.28*(width-left-right)+1 || b.left>=left+.72*(width-left-right)-1, label);
            for (const o of occupied) assert.ok(b.right<=o.left || b.left>=o.right || b.bottom<=o.top || b.top>=o.bottom,
              label+' overlaps '+JSON.stringify([b,o]));
            occupied.push(b);
          }
          for (const [i,c] of assets.candles.entries()) {
            const point = table.assetLighting.points[i];
            assert.ok(c.flame.getWorldPosition(new THREE.Vector3()).distanceTo(point.getWorldPosition(new THREE.Vector3()))<1e-7);
            assert.equal(point.visible,!low||i<2);
            assert.equal(point.intensity>0,!low||i<2);
          }
        }
      }
    }
  }
});

test('home loads seven models at the active LOD and upgrades in place without duplicate requests', async t => {
  assert.deepEqual(HOME_SHOWCASE_ASSETS,[...TIER1_ASSETS,'wizard_candle','wizard_open_tome']);
  assert.ok(Object.isFrozen(HOME_SHOWCASE_ASSETS));
  for (const low of [false,true]) {
    const table = await tableFixture(t);
    table.low = low;
    const calls = [];
    const assets = table.assets = new WizardTableAssets(table,{scope:'home',loader:{
      loadAsync(url) { calls.push(url); return decoded(url); },
    }});
    t.after(()=>{assets.dispose();table.backdrop.dispose();});
    await assets.load();
    const home = new Map(assets.models);
    assert.deepEqual([...home.keys()].sort(),[...HOME_SHOWCASE_ASSETS].sort());
    assert.equal(calls.length,7);
    assert.ok(calls.every(url=>url.includes(low ? '/low/' : '/high/')));
    await assets.setScope('full');
    await assets.load();
    assert.equal(calls.length,low ? 7 : 14);
    assert.equal(new Set(calls).size,calls.length);
    for (const [key,model] of home) assert.equal(assets.models.get(key),model);
    await assets.setScope('home');
    const summary=assets.update({mode:'hero',width:1440,height:900,lowPower:low});
    assert.equal(summary.pointLights,low ? 2 : 5);
    assert.ok(!assets.accentProps?.visible && !assets.corners?.visible && !assets.lantern?.root.visible);
    await assets.setScope('full');
    assert.equal(calls.length,low ? 7 : 14);
  }
});

test('home to room during decode reuses requests and the suspended queue cannot leak room assets', async () => {
  const table=fakeTable(), gate=Promise.withResolvers(), calls=[];
  const assets=new WizardTableAssets(table,{scope:'home',loader:gate.promise});
  const home=assets.load();
  const full=assets.setScope('full');
  gate.resolve({loadAsync(url){ calls.push(url);return decoded(url); }});
  await Promise.all([home,full]);
  assert.equal(assets.models.size,TABLE_ASSETS.length);
  assert.equal(calls.length,TABLE_ASSETS.length);
  assert.equal(new Set(calls).size,TABLE_ASSETS.length);
  assets.dispose();
});

test('procedural and imported home props stay on timber, framed and clear of the fan', async t => {
  const table = await tableFixture(t);
  const {homePropBounds}=await import('../src/rendering/home-table-props.mjs');
  table.mode='hero';
  table.attach(table.host,null,{deferResize:true});
  const separated=(a,b,gap=1)=>a.right+gap<=b.left||b.right+gap<=a.left||a.bottom+gap<=b.top||b.bottom+gap<=a.top;
  table.assets=new WizardTableAssets(table,{scope:'home',loader:clonedLoader()});
  t.after(()=>{table.assets.dispose();table.backdrop.dispose();});
  for (const imported of [false,true]) {
    if (imported) await table.assets.load();
    for(const [width,height] of [[1416,610],[1440,900],[390,844],[366,530],[360,640],[336,344],[844,390],[384,314],[320,568],[296,260],[296,148],[248,235],[320,320]]) {
      table.width=width;table.height=height;
      const pose=frameHomeCamera(table.camera,width,height);
      table.layoutDecorations(width,height);
      const summary=table.updateAssetLighting();
      assert.equal(table.backdrop.group.visible,true);
      if(imported) {
        assert.equal(summary.profile,'hero');
        assert.equal(summary.pointLights,5);
        assert.equal(table.assetLighting.points.filter(p=>p.visible).length,4);
      }
      for (const yaw of [0,-.054,.054,-.18,.18,-.354,.354]) for (const pitch of [0,-.126,.156]) {
        orbitHomeCamera(table.camera,pose,yaw,pitch);
        const bounds=group=>homePropBounds(group,table.camera,width,height);
        const props=table.tableProps.map(({group})=>bounds(group));
        const fan=[...table.cards.values()].map(bounds);
        for (const [i,p] of props.entries()) {
          const label=JSON.stringify({width,height,imported,yaw,pitch,i,p});
          assert.ok(p.worldBottom>=.355 && p.left>0 && p.right<width && p.top>0 && p.bottom<height,label);
          for (const card of fan) assert.ok(separated(p,card),label+' covers '+JSON.stringify(card));
          if (yaw || pitch) continue;
          for (const q of props.slice(i+1)) assert.ok(separated(p,q),label+' overlaps '+JSON.stringify(q));
          const physical=new THREE.Box3(), group=table.tableProps[i].group;
          group.traverseVisible(mesh=>{if(mesh.isMesh&&!mesh.isSprite&&!mesh.userData.isContactShadow){
            physical.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
          }});
          assert.ok(physical.min.x>=-6.5 && physical.max.x<=6.5 && physical.min.z>=-4.4 && physical.max.z<=4.4,label);
        }
      }
    }
  }
  table.mode='lobby';
  table.layoutDecorations(1440,900);
  for(const {group,position,scale} of table.tableProps){
    assert.deepEqual(group.position.toArray(),position.toArray());
    assert.deepEqual(group.scale.toArray(),scale.toArray());
  }
});

const tick = () => new Promise(resolve => setImmediate(resolve));
const nameFrom = url => url.split('/').at(-1).slice(0, -4);
const decoded = url => readWizardGLB(nameFrom(url), url.split('/').at(-2));

test('Tier 1 swaps per arrival and restores opaque and translucent materials after exactly 210 ms', async t => {
  const table = fakeTable(), [frame, felt] = table.tableSurface;
  const gate = Promise.withResolvers(), background = Promise.withResolvers();
  const calls = [];
  const assets = new WizardTableAssets(table, { loader: { async loadAsync(url) {
    const name = nameFrom(url);
    calls.push(name);
    if (name === 'wizard_table_felt') await gate.promise;
    if (TIER2_ASSETS.includes(name)) await background.promise;
    return clonedLoader().loadAsync(url);
  } } });
  t.after(() => assets.dispose());
  const pending = assets.load();
  assert.equal(assets.status, 'loading');
  assert.equal(pending, assets.load());
  assert.equal(table.tableSurface[0], frame);
  assert.ok(table.legacyLights.every(light => light.visible));
  await tick();
  assert.deepEqual(calls.slice(0, 5), TIER1_ASSETS);
  assert.equal(calls.length, 5 + TIER2_CONCURRENCY);
  assert.equal(table.tableSurface[0].name, 'WizardTableFrame');
  assert.equal(table.tableSurface[1], felt);
  assert.equal(frame.parent, table.scene);
  assert.equal(table.orb.material.name, 'CrystalShell');
  assert.equal(table.deck.children[0].name, 'WizardCardCasket');
  let wood;
  table.tableSurface[0].traverse(mesh => { if (mesh.material?.name === 'Walnut') wood = mesh.material; });
  assert.equal(wood.opacity, 0);
  assert.ok(wood.transparent && !wood.depthWrite && assets.hasActiveTransition);
  assets.update({ time: 105 });
  assert.equal(wood.opacity, .5);
  assert.equal(table.orb.material.opacity, .20);
  gate.resolve();
  await tick();
  assert.equal(assets.status, 'tier1');
  assert.equal(table.tableSurface[1].name, 'WizardTableFelt');
  assets.update({ time: 210 });
  assert.equal(frame.parent, null);
  assert.equal(felt.parent, table.scene);
  assert.deepEqual([wood.opacity, wood.transparent, wood.depthWrite], [1, false, true]);
  assert.deepEqual([table.orb.material.opacity, table.orb.material.transparent, table.orb.material.depthWrite], [.4, true, false]);
  assets.update({ time: 315 });
  assert.equal(felt.parent, null);
  assert.equal(assets.hasActiveTransition, false);
  background.resolve();
  assert.equal(await pending, true);
  assert.equal(assets.status, 'ready');
  assert.ok(assets.hasActiveTransition);
  const shader = assets.candles[0].flame.material;
  assert.equal(shader.uniforms.fade.value, 0);
  assets.update({ time: 420 });
  assert.equal(shader.uniforms.fade.value, .5);
  assets.update({ time: 525 });
  assert.equal(shader.uniforms.fade.value, 1);
  assert.equal(assets.hasActiveTransition, false);
});

test('four background requests share a serialized frame boundary before each installation', async () => {
  let active = 0, peak = 0;
  const steps = [];
  const assets = new WizardTableAssets(fakeTable(), {
    loader: { async loadAsync(url) {
      if (TIER2_ASSETS.includes(nameFrom(url))) {
        peak = Math.max(peak, ++active);
        await tick();
        active--;
      }
      return clonedLoader().loadAsync(url);
    } },
    yieldStep() {
      const gate = Promise.withResolvers();
      steps.push(gate);
      return gate.promise;
    },
  });
  const pending = assets.load();
  for (let i = 0; i < TIER2_ASSETS.length; i++) {
    await tick(); await tick();
    assert.equal(steps.length, i + 1);
    assert.equal(assets.models.size, 5 + i);
    steps[i].resolve();
  }
  assert.equal(await pending, true);
  assert.equal(peak, 4);
  assert.equal(assets.models.size, 14);
  assets.dispose();
});

test('instanced plates face outward, token batches start empty and six flames share one geometry', async () => {
  const assets = new WizardTableAssets(fakeTable(), { loader: clonedLoader() });
  await assets.load();
  assert.equal(assets.corners.name, 'WizardCornerPlates');
  assert.equal(assets.corners.children.length, 4);
  for (const mesh of assets.corners.children) {
    assert.ok(mesh.isInstancedMesh);
    assert.equal(mesh.count, 4);
    const matrix = new THREE.Matrix4(), corners = new Set();
    for (let i = 0; i < 4; i++) {
      mesh.getMatrixAt(i, matrix);
      const origin = new THREE.Vector3().setFromMatrixPosition(matrix);
      assert.ok(Math.abs(Math.abs(origin.x) - 5.7) < 1e-5 && Math.abs(Math.abs(origin.z) - 3.53 * TABLE_DEPTH_SCALE) < 1e-5);
      corners.add(origin.x + '/' + origin.z);
      const elbow = new THREE.Vector3(-.25, 0, .25).applyMatrix4(matrix);
      assert.ok(Math.abs(elbow.x) > Math.abs(origin.x) && Math.abs(elbow.z) > Math.abs(origin.z));
    }
    assert.equal(corners.size, 4);
  }
  assert.ok(assets.trickTokenPool.children.length);
  for (const mesh of assets.trickTokenPool.children) {
    assert.ok(mesh.isInstancedMesh && mesh.count === 0 && mesh.instanceMatrix.count === 48);
  }
  const flames = assets.candles.flatMap(c => [c.flame, ...c.companions.map(item => item.flame)]);
  assert.equal(flames.length, 6);
  assert.equal(new Set(flames.map(mesh => mesh.geometry)).size, 1);
  const mains = assets.candles.map(c => c.visualRoot.children[0]);
  assert.deepEqual(mains.map(root => root.scale.y), [1, .86, .78, 1.10]);
  assert.deepEqual(mains.map(root => root.rotation.y), [.15, 2.05, 4.1, 5.2]);
  assets.dispose();
});

test('trick stacks cap at eight, share transforms across primitives and write only on visible changes', async () => {
  const table = fakeTable(), assets = new WizardTableAssets(table, { loader: clonedLoader() });
  await assets.load();
  const pool = assets.trickTokenPool, batch = pool.children[0];
  const counts = [10, 1, 2, 0, 3, 4];
  const desktop = { width: 1440, height: 900, mode: 'game', trickCounts: counts };
  assets.update(desktop);
  assert.ok(pool.visible);
  const version = batch.instanceMatrix.version;
  const initial = batch.instanceMatrix.array.slice();
  for (const mesh of pool.children) {
    assert.equal(mesh.count, 18);
    assert.deepEqual(mesh.instanceMatrix.array, initial);
  }
  for (let i = 0; i < 8; i++) {
    const matrix = new THREE.Matrix4();
    batch.getMatrixAt(i, matrix);
    const p = new THREE.Vector3().setFromMatrixPosition(matrix);
    assert.ok(Math.abs(p.y - (.352 + i * .052)) < 1e-6);
    assert.ok(Math.abs(p.x) <= .012 && Math.abs(p.z - 3.055 * TABLE_DEPTH_SCALE) <= .012001);
    if (i) assert.notEqual(matrix.elements[0], initial[0]);
  }
  assets.update({ ...desktop, time: 700, trickCounts: [...counts] });
  assert.equal(batch.instanceMatrix.version, version);
  counts[1]++;
  assets.update(desktop);
  assert.equal(batch.count, 19);
  assert.equal(batch.instanceMatrix.version, version + 1);
  counts[1]--;
  for (const flags of [{ width: 850 }, { height: 1600 }, { homePortrait: true }, { lowPower: true },
    { compact: true }, { mode: 'lobby' }, { mode: 'hero' }, { trickCounts: [] }, { trickCounts: counts.map(() => 0) }]) {
    assets.update({ ...desktop, ...flags });
    assert.equal(pool.visible, false);
    assert.ok(pool.children.every(mesh => mesh.count === 0));
    assets.update(desktop);
    assert.equal(batch.count, 18);
    assert.deepEqual(batch.instanceMatrix.array.subarray(0, 18 * 16), initial.subarray(0, 18 * 16));
  }
  assets.update({ ...desktop, trickCounts: Array(6).fill(12) });
  assert.equal(batch.count, 48);
  let disposed = 0;
  batch.addEventListener('dispose', () => disposed++);
  assets.dispose();
  assets.dispose();
  assert.equal(disposed, 1);
  assert.equal(batch.count, 0);
  assert.equal(pool.parent, null);
});

test('real high/low swaps retire decoded and installed resources once, including instance buffers', async () => {
  const calls = [], releases = new Map(), table = fakeTable();
  function observe(resource) {
    if (!resource || releases.has(resource)) return;
    releases.set(resource, 0);
    resource.addEventListener('dispose', () => releases.set(resource, releases.get(resource) + 1));
  }
  function watch(root) {
    root.traverse(mesh => {
      if (mesh.isInstancedMesh) observe(mesh);
      if (!mesh.isSprite) observe(mesh.geometry);
      for (const mat of [mesh.material].flat().filter(Boolean)) {
        observe(mat);
        for (const value of Object.values(mat)) if (value?.isTexture) observe(value);
      }
    });
  }
  const assets = new WizardTableAssets(table, { loader: { async loadAsync(url) {
    calls.push(url);
    const gltf = await decoded(url);
    watch(gltf.scene);
    return gltf;
  } } });
  let retired = [];
  for (const low of [false, true, false, true, false]) {
    assert.equal(await assets.setLow(low), true);
    for (const batch of retired) {
      assert.equal(releases.get(batch), 1);
      assert.equal(releases.get(batch.geometry), 1);
    }
    const summary = assets.update({ width: 1440, lowPower: low, reducedMotion: true });
    assert.equal(summary.pointLights, low ? 2 : 6);
    assert.equal(assets.hasActiveTransition, false);
    assert.equal(assets.models.size, low ? 7 : 14);
    assert.equal(assets.library.entries.size, assets.models.size);
    assert.equal(table.scene.children.filter(child => child.name === 'WizardLightingV4').length, 1);
    assert.equal(Boolean(assets.astrolabe), !low);
    assert.equal(Boolean(assets.trickTokenPool), !low);
    assert.equal(Boolean(assets.corners), !low);
    assert.equal(table.assetLighting.crystal, assets.crystal);
    assert.equal(assets.crystal.heart.parent, table.orb);
    assert.ok(assets.rune && assets.flames && assets.contactShadows);
    assert.ok(calls.every(url => url.includes(low ? '/low/' : '/high/')));
    assert.deepEqual(calls.map(nameFrom).sort(), (low ? [...TIER1_ASSETS, 'wizard_candle', 'wizard_open_tome'] : [...TABLE_ASSETS]).sort());
    calls.length = 0;
    watch(table.scene);
    retired = low ? [] : [...assets.corners.children, ...assets.trickTokenPool.children];
  }
  assets.dispose(); assets.dispose();
  assert.equal(assets.library.entries.size, 0);
  assert.equal(table.assetLighting, null);
  assert.ok(releases.size > 300);
  for (const [item, count] of releases) assert.equal(count, 1, item.name || item.type);
});

test('a superseded phone upload cannot attach and restoring quality reloads high meshes', async () => {
  const gate = Promise.withResolvers(), waiting = Promise.withResolvers();
  const table = fakeTable(), calls = [];
  table.phoneQuality = true;
  const assets = new WizardTableAssets(table, {
    loader: { loadAsync(url) { calls.push(url); return decoded(url); } },
    yieldStep() { waiting.resolve(); return gate.promise; },
  });
  const first = assets.load();
  await waiting.promise;
  assert.ok(calls.length && calls.every(url => url.includes('/high/')));
  calls.length = 0;
  const next = assets.setLow(true);
  gate.resolve();
  assert.equal(await first, false);
  assert.equal(await next, true);
  assert.equal(assets.models.size, 7);
  assert.equal(assets.hasActiveTransition, false);
  assert.equal(calls.length, 7);
  assert.ok(calls.every(url => url.includes('/low/')));
  calls.length = 0;
  assert.equal(await assets.setLow(false), true);
  assert.equal(assets.models.size, 14);
  assert.equal(calls.length, 14);
  assert.ok(calls.every(url => url.includes('/high/')));
  assets.dispose();
});

test('total core failure leaves the procedural stage, a single accent failure keeps the full rig', async t => {
  t.mock.method(console, 'warn', () => {});
  let failCore = true;
  const table = fakeTable(), initial = [...table.tableSurface];
  const assets = new WizardTableAssets(table, { loader: { loadAsync(url) {
    if (failCore && TIER1_ASSETS.includes(nameFrom(url)) || nameFrom(url) === 'wizard_scroll') throw Error('404');
    return clonedLoader().loadAsync(url);
  } } });
  assert.equal(await assets.load(), false);
  assert.equal(assets.status, 'fallback');
  assert.equal(assets.models.size, 0);
  assert.deepEqual(table.tableSurface, initial);
  assert.ok(table.legacyLights.every(light => light.visible));
  failCore = false;
  assert.equal(await assets.load(), true);
  assert.equal(assets.status, 'ready');
  assert.equal(assets.models.size, 13);
  assert.equal(assets.update({ width: 1440 }).pointLights, 6);
  assets.dispose();
});

test('the Meshopt URL loader works in Node without DOM progress events', async () => {
  const { createWizardGLTFLoader } = await import('../src/rendering/wizard-assets.mjs');
  const loader = await createWizardGLTFLoader();
  const url = 'data:model/gltf-binary;base64,' + parsed.get('wizard_candle').bytes.toString('base64');
  const { scene } = await loader.loadAsync(url);
  assert.ok(scene.getObjectByName('Flame').isMesh);
  disposeObjectResources([scene]);
});

test('eviction respects retained resources shared across LODs and secondary scenes', async () => {
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const shared = new THREE.Mesh(geometry, material);
  const counts = new Map();
  function track(resource) {
    counts.set(resource, 0);
    resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
    return resource;
  }
  track(geometry); track(material);
  const batches = [];
  const library = new WizardAssetLibrary({ async loadAsync() {
    const batch = track(new THREE.InstancedMesh(geometry, material, 1));
    batches.push(batch);
    return { scene: shared, scenes: [shared, batch] };
  } });
  const high = library.load('candle');
  assert.equal(high, library.load('candle', { lod: 'high' }));
  const low = library.load('candle', { lod: 'low' });
  assert.notEqual(low, high);
  await Promise.all([high, low]);
  library.evict('high');
  assert.equal(counts.get(batches[0]), 1);
  assert.equal(counts.get(batches[1]), 0);
  assert.equal(counts.get(geometry), 0);
  assert.equal(counts.get(material), 0);
  library.dispose();
  assert.ok([...counts.values()].every(count => count === 1));
});

test('a cold low-power start requests only seven low models and upgrades to the complete high table', async () => {
  const table = fakeTable(), calls = [];
  table.low = true;
  const assets = new WizardTableAssets(table, { loader: { loadAsync(url) { calls.push(url); return decoded(url); } } });
  assert.equal(await assets.load(), true);
  assert.equal(calls.length, 7);
  assert.ok(calls.every(url => url.includes('/low/')));
  assert.equal(assets.hasActiveTransition, false);
  assert.equal(assets.update().pointLights, 2);
  assert.equal(assets.accentProps, undefined);
  assert.equal(assets.sharedTextures.woodNormal, undefined);
  calls.length = 0;
  assert.equal(await assets.setLow(false), true);
  assert.equal(calls.length, 14);
  assert.ok(calls.every(url => url.includes('/high/')));
  assert.equal(assets.update({ width: 1440, reducedMotion: true }).pointLights, 6);
  assert.equal(assets.hasActiveTransition, false);
  assets.dispose();
});

test('disposing at a queued frame boundary never installs late models or leaves an active transition', async () => {
  const table = fakeTable(), waiting = Promise.withResolvers(), resume = Promise.withResolvers();
  const assets = new WizardTableAssets(table, { loader: clonedLoader(), yieldStep() {
    waiting.resolve();
    return resume.promise;
  } });
  const pending = assets.load();
  await waiting.promise;
  assert.ok(assets.hasActiveTransition);
  const layouts = table.resizeCount;
  assets.dispose();
  resume.resolve();
  assert.equal(await pending, false);
  assert.equal(assets.models.size, 0);
  assert.equal(assets.hasActiveTransition, false);
  assert.equal(table.resizeCount, layouts);
  assert.equal(table.scene.getObjectByName('WizardCornerPlates'), undefined);
});
