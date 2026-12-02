import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';
import * as THREE from 'three';
import { frameTableCamera } from '../src/rendering/table-framing.mjs';
import { FIGURINE_ASSETS, TABLE_ASSETS, WizardAssetLibrary, WizardTableAssets, disposeObjectResources } from '../src/rendering/wizard-assets.mjs';
import { enhanceTablePBRMaterials } from '../src/rendering/wizard-environment.mjs';
import { readWizardGLB, wizardAssetDirectory as directory } from './fixtures/wizard-glb.mjs';

const manifest = JSON.parse(await fs.readFile(new URL('manifest.json', directory)));
const parsed = new Map(await Promise.all(manifest.assets.map(async ({ name }) => [name, await readWizardGLB(name)])));

function assertEmbeddedPNG(png, { width, height }) {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let offset = 8, ended = false;
  const imageData = [];
  for (; offset < png.length;) {
    const size = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const end = offset + 8 + size;
    assert.ok(end + 4 <= png.length);
    assert.equal(crc32(png.subarray(offset + 4, end)), png.readUInt32BE(end));
    const chunk = png.subarray(offset + 8, end);
    if (offset === 8) {
      assert.equal(type, 'IHDR');
      assert.equal(size, 13);
      assert.equal(chunk.readUInt32BE(0), width);
      assert.equal(chunk.readUInt32BE(4), height);
      assert.deepEqual([...chunk.subarray(8)], [8, 2, 0, 0, 0]); // RGB8, non-interlaced
    }
    if (type === 'IDAT') imageData.push(chunk);
    offset = end + 4;
    if (type === 'IEND') {
      assert.equal(size, 0);
      ended = true;
      break;
    }
  }
  assert.ok(ended);
  assert.equal(offset, png.length);
  const pixels = inflateSync(Buffer.concat(imageData)), stride = width * 3 + 1;
  assert.equal(pixels.length, height * stride);
  for (let row = 0; row < height; row++) assert.ok(pixels[row * stride] <= 4);
}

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

test('all 18 v5 GLBs match the manifest, embed valid PNGs and parse without cameras or lights', async () => {
  const checksums = JSON.parse(await fs.readFile(new URL('checksums.json', directory)));
  assert.equal(manifest.version, 5);
  assert.equal(manifest.assets.length, 18);
  assert.equal(TABLE_ASSETS.length, 15);
  assert.deepEqual(Object.keys(FIGURINE_ASSETS), ['wizard', 'jester']);
  assert.deepEqual([...parsed.keys()].sort(), [...TABLE_ASSETS, ...Object.values(FIGURINE_ASSETS), 'wizard_closed_tome'].sort());
  const files = manifest.assets.map(asset => asset.file).sort();
  assert.deepEqual(Object.keys(checksums).sort(), files);
  assert.deepEqual((await fs.readdir(directory)).filter(name => name.endsWith('.glb')).sort(), files);
  for (const asset of manifest.assets) {
    const { bytes, scene, scenes, parser } = parsed.get(asset.name);
    const { json } = parser;
    assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), checksums[asset.file]);
    assert.equal(bytes.length, asset.bytes);
    assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
    assert.equal(bytes.readUInt32LE(4), 2);
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    assert.equal(bytes.toString('ascii', 16, 20), 'JSON');
    const bin = 20 + bytes.readUInt32LE(12);
    assert.equal(bytes.toString('ascii', bin + 4, bin + 8), 'BIN\0');
    assert.equal(bin + 8 + bytes.readUInt32LE(bin), bytes.length);
    assert.equal(json.buffers.length, 1);
    assert.equal(json.buffers[0].uri, undefined);
    assert.equal(json.cameras?.length ?? 0, 0);
    assert.equal(json.extensions?.KHR_lights_punctual?.lights.length ?? 0, 0);
    const images = json.images || [], packaged = asset.images || [];
    assert.equal(images.length, packaged.length);
    for (const image of images) {
      assert.equal(image.uri, undefined);
      assert.equal(image.mimeType, 'image/png');
      const metadata = packaged.find(candidate => candidate.name === image.name);
      assert.equal(metadata?.mime_type, image.mimeType);
      const png = await parser.getDependency('bufferView', image.bufferView);
      assertEmbeddedPNG(Buffer.from(png), metadata);
    }
    for (const root of scenes) root.traverse(object => assert.ok(!object.isLight && !object.isCamera));
    let triangles = 0;
    scene.traverse(object => {
      if (object.isMesh) triangles += (object.geometry.index?.count || object.geometry.attributes.position.count) / 3;
    });
    assert.equal(triangles, asset.triangles);
  }
});

test('authored Walnut and Felt retain maps, factors and original tangent geometry in either quality mode', () => {
  const frame = parsed.get('wizard_table_carved_frame').scene.clone(true);
  const felt = parsed.get('wizard_table_felt').scene.clone(true);
  const surfaces = new Map();
  for (const root of [frame, felt]) root.traverse(mesh => {
    if (['Walnut', 'Felt_emerald'].includes(mesh.material?.name)) {
      surfaces.set(mesh.material.name, { mesh, material: mesh.material, geometry: mesh.geometry });
    }
  });
  assert.equal(surfaces.size, 2);
  const pbr = enhanceTablePBRMaterials({ THREE, frame, felt });
  for (const low of [false, true, false]) {
    pbr.setLow(low);
    for (const { mesh, material, geometry } of surfaces.values()) {
      for (const key of ['normalMap', 'roughnessMap', 'aoMap']) {
        assert.ok(material[key]?.isTexture);
        assert.equal(mesh.material[key], material[key]);
      }
      assert.ok(geometry.attributes.tangent);
      assert.equal(mesh.geometry, geometry);
      assert.ok(mesh.material.normalScale.equals(material.normalScale));
      assert.equal(mesh.material.roughness, material.roughness);
    }
    assert.equal(pbr.textures.feltNormal, undefined);
    assert.equal(pbr.textures.feltRoughness, undefined);
    assert.ok(pbr.textures.woodNormal, 'the untextured Wood_recess still uses the procedural normal');
  }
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

test('atomic install retains wrappers, card-height clearance, eight exact old lights and trump material', async () => {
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
    assert.equal(companion.scale.x, .6);
    assert.equal(companion.getObjectByName('wizard_candle_070_Flame').material.name, 'WizardCandleFlame');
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
  assert.equal(await assets.load(), false); assert.equal(table.resizeCount, 1);
  assets.dispose(); assert.equal(table.scene.getObjectByName('WizardLightingV4'), undefined);
});

test('missing flame leaves all procedural geometry and lights untouched', async () => {
  const table = fakeTable(), surfaces = [...table.tableSurface], bookChildren = [...table.book.children];
  const source = clonedLoader(); let missing = true;
  const assets = new WizardTableAssets(table, { loader: { loadAsync: async url => {
    const gltf = await source.loadAsync(url);
    if (missing && url.endsWith('/wizard_candle.glb')) gltf.scene.getObjectByName('Flame').removeFromParent();
    return gltf;
  } } });
  assert.equal(await assets.load(), false); assert.equal(assets.status, 'fallback');
  assert.match(assets.error.message, /Missing flame/);
  assert.deepEqual(table.tableSurface, surfaces); assert.deepEqual(table.book.children, bookChildren);
  assert.equal(table.legacyLights.every(light => light.visible), true); assert.equal(table.assetLighting, undefined);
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
  assert.equal(await assets.load(), false); assert.equal(table.legacyLights.every(light => light.visible), true);
  assert.equal(calls, 15); fail = false;
  assert.equal(await assets.load(), true); assert.equal(calls, 16);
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

test('model preparation starts as each GLB arrives and disposal at either yield keeps the fallback', async () => {
  for (const stopAt of [1, 2]) {
    const table = fakeTable(), surfaces = [...table.tableSurface], source = clonedLoader();
    const original = source.loadAsync;
    const cloned = Promise.withResolvers(), releaseLast = Promise.withResolvers(), yielded = Promise.withResolvers();
    const resume = Promise.withResolvers();
    const textures = {};
    let steps = 0;
    const assets = new WizardTableAssets(table, {
      sharedTextures: textures,
      loader: { loadAsync: async url => {
        if (url.endsWith('/wizard_table_felt.glb')) await releaseLast.promise;
        const gltf = await original.call(source, url);
        if (url.endsWith('/wizard_table_carved_frame.glb')) {
          const clone = gltf.scene.clone.bind(gltf.scene);
          gltf.scene.clone = (...args) => { cloned.resolve(); return clone(...args); };
        }
        return gltf;
      } },
      yieldStep: () => {
        if (++steps !== stopAt) return;
        yielded.resolve();
        return resume.promise;
      },
    });
    const pending = assets.load();
    await cloned.promise;
    assert.equal(steps, 0, 'a completed model was cloned while another download was held');
    releaseLast.resolve();
    await yielded.promise;
    assert.equal(assets.status, 'loading');
    assert.deepEqual(table.tableSurface, surfaces);
    assert.equal(table.assetLighting, undefined);
    assets.dispose();
    resume.resolve();
    assert.equal(await pending, false);
    assert.equal(assets.status, 'disposed');
    assert.deepEqual(table.tableSurface, surfaces);
    assert.equal(table.resizeCount, undefined);
    for (const texture of Object.values(textures)) texture.dispose();
  }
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
  let state = assets.update({ width: 1440, height: 900 });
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

test('actual GLB flames remain in mobile portrait/landscape viewport with player-selected light budgets', async t => {
  const original=globalThis.matchMedia,originalStyle=globalThis.getComputedStyle;globalThis.matchMedia=()=>({matches:false});
  let padding={};globalThis.getComputedStyle=()=>padding;
  t.after(()=>{if(original)globalThis.matchMedia=original;else delete globalThis.matchMedia;if(originalStyle)globalThis.getComputedStyle=originalStyle;else delete globalThis.getComputedStyle;});
  const {TableScene}=await import('../src/table-scene.js');
  const table=fakeTable();table.mode='game';
  table.coins=new THREE.Group();
  table.tableProps=[table.book,table.orbStand,table.coins,table.deck,...table.candles]
    .map(group=>({group,position:group.position.clone(),scale:group.scale.clone()}));
  const assets=new WizardTableAssets(table,{loader:clonedLoader()});table.assets=assets;await assets.load();
  for(const [width,height] of [[320,568],[390,844],[430,932],[568,320],[667,275],[740,320],[844,390],[932,430]]) {
    const compact=width>height, fov=compact?32:43;
    padding=compact?{paddingLeft:'47px',paddingRight:'21px'}:{paddingTop:'44px',paddingBottom:'34px'};
    table.host={closest:()=>({dataset:{layoutMode:compact?'strip':'ring'}})};
    table.camera=new THREE.PerspectiveCamera(fov,width/height,.1,80);
    frameTableCamera(table.camera,width,height,{compact});
    for(const lowPower of [false,true,false]) {
      table.low=lowPower;
      TableScene.prototype.layoutDecorations.call(table,width,height);
      const summary=assets.update({width,height,compact,lowPower,reducedMotion:true});
      for (const {group} of table.tableProps) {
        assert.ok(Math.abs(group.position.x)<=6 && Math.abs(group.position.z)<=3.9,
          `${width}x${height} prop remains on physical tabletop`);
      }
      assert.equal(summary.pointLights,lowPower?2:6);assert.equal(summary.shadowPointLights,0);
      assert.equal(table.assetLighting.orbPoint.visible,!lowPower);
      assert.equal(table.assetLighting.lanternPoint.visible,!lowPower);
      if (!lowPower) for (const root of [table.orbStand, table.scene.getObjectByName('WizardLantern')]) {
        const bounds = new THREE.Box3();
        root.updateWorldMatrix(true,true);
        root.traverseVisible(object => {
          if (!object.isMesh || object.isSprite) return;
          object.geometry.computeBoundingBox();
          bounds.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
        });
        for (const x of [bounds.min.x,bounds.max.x]) for (const y of [bounds.min.y,bounds.max.y]) for (const z of [bounds.min.z,bounds.max.z]) {
          const point = new THREE.Vector3(x,y,z).project(table.camera);
          const px = (point.x+1)*width/2, py = (1-point.y)*height/2;
          assert.ok(px >= (compact?47:0)+7 && px <= width-(compact?21:0)-7, `${width}x${height} ${root.name || 'crystal'} x=${px}`);
          assert.ok(py >= (compact?0:44)+55 && py <= height-(compact?100:46)+1, `${width}x${height} ${root.name || 'crystal'} y=${py}`);
        }
      }
      for(const [i,c] of assets.candles.entries()) {
        const position=c.flame.getWorldPosition(new THREE.Vector3());
        const screen=position.clone().project(table.camera);
        assert.ok(screen.x>-1&&screen.x<1&&screen.y>-1&&screen.y<1,`${width}x${height} flame ${i}: ${screen.toArray()}`);
        assert.ok(Math.abs(c.visualRoot.getWorldPosition(new THREE.Vector3()).y-.36)<1e-7);
        const point=table.assetLighting.points[i];
        assert.ok(position.distanceTo(point.getWorldPosition(new THREE.Vector3()))<1e-7);
        assert.equal(point.visible,!lowPower||i<2);assert.equal(point.intensity>0,!lowPower||i<2);
        const bounds=new THREE.Box3().setFromObject(c.visualRoot);
        for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]) {
          const p=new THREE.Vector3(x,y,z).project(table.camera),px=(p.x+1)*width/2,py=(1-p.y)*height/2;
          assert.ok(px>=(compact?47:0)+7 && px<=width-(compact?21:0)-7,`${width}x${height} horizontal bounds ${px}`);
          assert.ok(py>=(compact?0:44)+55 && py<=height-(compact?100:46)+1,`${width}x${height} reserved HUD/hand bounds ${py}`);
        }
      }
    }
  }
  assets.dispose();
});

test('portrait home fits actual props around the original three cards with no camera change',async t=>{
  const original=globalThis.matchMedia,originalDocument=globalThis.document,originalStyle=globalThis.getComputedStyle;
  globalThis.matchMedia=()=>({matches:false});globalThis.getComputedStyle=()=>{throw Error('home props need no game table DOM')};
  const noop=()=>{};const context={fillRect:noop,beginPath:noop,moveTo:noop,bezierCurveTo:noop,stroke:noop,roundRect:noop,fill:noop,createRadialGradient:()=>({addColorStop:noop})};
  globalThis.document={createElement:()=>({getContext:()=>context})};
  t.after(()=>{for(const [key,value] of [['matchMedia',original],['document',originalDocument],['getComputedStyle',originalStyle]])if(value)globalThis[key]=value;else delete globalThis[key];});
  const {TableScene}=await import('../src/table-scene.js');
  const {homePropBounds}=await import('../src/rendering/home-table-props.mjs');
  const table={scene:new THREE.Scene(),mode:'hero',homePortrait:true,host:{closest:()=>null},candles:[],flames:[],legacyLights:[],cards:new Map(),
    renderer:{toneMappingExposure:1.4,shadowMap:{enabled:false}},face:()=>null,resize(){},requestDraw(){}};
  for(const key of ['material','mesh','candle','updateAssetLighting'])table[key]=TableScene.prototype[key];
  TableScene.prototype.buildTable.call(table);TableScene.prototype.buildTrump.call(table);
  for(const [width,height] of [[320,280],[320,368],[390,644]]) {
    table.width=width;table.height=height;table.camera=new THREE.PerspectiveCamera(43,width/height,.1,80);
    table.camera.position.set(0,7.3,10.2);table.camera.lookAt(0,0,0);table.camera.updateMatrixWorld();
    TableScene.prototype.layoutDecorations.call(table,width,height);
    for(const {group} of table.tableProps) {
      const b=homePropBounds(group,table.camera,width,height);
      assert.ok(b.worldBottom>=.355&&b.left>=7&&b.right<=width-7&&b.top>=54&&b.bottom<=height-12,'procedural fallback remains visible above felt');
    }
  }
  table.homePortrait=false;TableScene.prototype.layoutDecorations.call(table,1440,900);table.homePortrait=true;
  table.assets=new WizardTableAssets(table,{loader:clonedLoader()});await table.assets.load();
  TableScene.prototype.updateCards.call(table,[{player:0,card:{id:'sample-blue',kind:'number',suit:'blue',rank:13}},{player:1,card:{id:'sample-red',kind:'number',suit:'red',rank:7}}]);
  for(const card of table.cards.values()){card.position.copy(card.userData.target);card.rotation.y=card.userData.rotation;}
  table.trump.position.set(0,1.9,0);table.trump.scale.setScalar(1.5);
  const separated=(a,b,gap=3)=>a.right+gap<=b.left||b.right+gap<=a.left||a.bottom+gap<=b.top||b.bottom+gap<=a.top;
  for(const [width,height] of [[320,280],[320,368],[360,440],[390,368],[390,644],[430,732],[600,500]]) {
    table.width=width;table.height=height;table.camera=new THREE.PerspectiveCamera(43,width/height,.1,80);
    table.camera.position.set(0,7.3,10.2);table.camera.lookAt(0,0,0);table.camera.updateMatrixWorld();
    const matrix=table.camera.matrixWorld.toArray();
    for(const low of [false,true,false]) {
      table.low=low;let lightingPasses=0;
      table.updateAssetLighting=function(){lightingPasses++;return TableScene.prototype.updateAssetLighting.call(this)};
      TableScene.prototype.layoutDecorations.call(table,width,height);
      assert.ok(lightingPasses<=7,'one lighting update per fitting pass, not per prop');
      const summary=table.updateAssetLighting();
      assert.equal(summary.profile,'hero');assert.equal(summary.pointLights,low?2:6);assert.equal(summary.exposure,1.20);
      assert.deepEqual(table.camera.matrixWorld.toArray(),matrix);assert.equal(table.trumpRingMaterial.opacity,.35);
      for(const time of [0,1000,2500]) {
        table.animationTime=time;table.updateAssetLighting();
        const props=table.tableProps.map(({group},i)=>({i,...homePropBounds(group,table.camera,width,height)}));
        for(const p of props) {
          assert.ok(p.worldBottom>=.355,`${width}×${height} prop ${p.i} buried under felt: ${p.worldBottom}`);
          assert.ok(p.left>=7&&p.right<=width-7&&p.top>=54&&p.bottom<=height-12,`${width}×${height} prop ${p.i} outside visible home: ${JSON.stringify(p)}`);
          for(const q of props)if(q.i>p.i)assert.ok(separated(p,q),`${width}×${height} props ${p.i}/${q.i} overlap: ${JSON.stringify([p,q])}`);
        }
        for(const {group} of table.tableProps) {
          const physical=new THREE.Box3();group.updateWorldMatrix(true,true);
          group.traverseVisible(mesh=>{if(mesh.isMesh&&!mesh.isSprite){mesh.geometry.computeBoundingBox();physical.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld))}});
          assert.ok(physical.min.x>=-6.5&&physical.max.x<=6.5&&physical.min.z>=-4.4&&physical.max.z<=4.4,`${width}×${height} prop stays on the physical timber: ${JSON.stringify(physical)}`);
        }
        const cardBounds=[...table.cards.values()].map(card=>homePropBounds(card,table.camera,width,height));
        for(let step=0;step<64;step++)for(const bob of [-.07,.07]) {
          table.trumpCard.rotation.y=step*Math.PI/32;table.trump.position.y=1.9+bob;
          for(const card of [...cardBounds,homePropBounds(table.trump,table.camera,width,height)])for(const p of props)
            assert.ok(separated(p,card),`${width}×${height} prop ${p.i} covers a card: ${JSON.stringify([p,card])}`);
        }
      }
    }
  }
  table.homePortrait=false;TableScene.prototype.layoutDecorations.call(table,1440,900);
  for(const {group,position,scale} of table.tableProps){assert.deepEqual(group.position.toArray(),position.toArray());assert.deepEqual(group.scale.toArray(),scale.toArray());}
  table.assets.dispose();
});
