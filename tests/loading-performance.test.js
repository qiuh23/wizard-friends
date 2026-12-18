import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { buildSync } from 'esbuild';
import * as THREE from 'three';
import { mountUI, homeModel } from './ui-dom.js';
import { nextGraphicsTier, readGraphicsTier, readLowGraphics, saveGraphicsTier } from '../src/graphics-quality.js';
import { createTableTelemetry } from '../src/rendering/table-telemetry.mjs';
import { WizardTableAssets } from '../src/rendering/wizard-assets.mjs';
import { positionFeltReadouts } from '../src/table-layout-dom.js';
import { loadCardFace, preloadCardFaces } from '../src/card-face.js';

const main = readFileSync('src/main.js', 'utf8');
const between = (start, end) => main.slice(main.indexOf(start), main.indexOf(end, main.indexOf(start)));
const tick = () => new Promise(resolve => setImmediate(resolve));
const noop = () => {};
const lobby = { phase: 'lobby', players: [], trick: [] };

test('landingStatic3DModules: bootstrap and main have no static path to the renderer, Three or GLBs', () => {
  const { inputs } = buildSync({ entryPoints: ['src/bootstrap.js'], bundle: true, format: 'esm',
    packages: 'external', write: false, metafile: true, outdir: 'unused', loader: { '.css': 'empty' } }).metafile;
  const visited = new Set();
  function visit(path) {
    assert.doesNotMatch(path, /^(three($|\/)|src\/(rendering\/|table-scene\.js))|\.glb\b/);
    if (visited.has(path) || !inputs[path]) return;
    visited.add(path);
    for (const edge of inputs[path].imports) {
      if (edge.kind !== 'dynamic-import') visit(edge.path);
    }
  }
  visit('src/bootstrap.js');
  visit('src/main.js');
  assert.ok(visited.has('src/ui/entry.tsx'));
  assert.ok(inputs['src/table-scene.js']);
  assert.deepEqual(inputs['src/main.js'].imports.filter(edge => edge.kind === 'dynamic-import').map(e => e.path),
    ['src/table-scene.js']);
  assert.doesNotMatch(readFileSync('index.html','utf8'), /three|table-scene|\.glb/);
  assert.equal((main.match(/import\('\.\/table-scene\.js'\)/g) ?? []).length, 1);
});

test('Vite keeps both landing graphs free of Three modules, scene preloads and model URLs', async t => {
  const { build } = await import('vite');
  const previous = process.env.SITE_EDITION;
  t.after(() => {
    if (previous === undefined) delete process.env.SITE_EDITION;
    else process.env.SITE_EDITION = previous;
  });
  for (const edition of ['cn', 'global']) {
    process.env.SITE_EDITION = edition;
    const {output} = await build({logLevel:'silent', build:{write:false}});
    const chunks = output.filter(file => file.type === 'chunk');
    const entry = chunks.find(file => file.isEntry);
    const app = chunks.find(file => Object.keys(file.modules).some(id => id.endsWith('/src/main.js')));
    const scene = chunks.find(file => file.facadeModuleId?.endsWith('/src/table-scene.js'));
    const vendor = chunks.find(file => file.name === 'three');
    assert.ok(entry.dynamicImports.includes(app.fileName));
    assert.ok(app.dynamicImports.includes(scene.fileName));
    assert.ok(scene.imports.includes(vendor.fileName));
    const three = id => id.includes('/node_modules/three/');
    const total = Object.keys(vendor.modules).filter(three).length;
    assert.ok(total > 0);
    const landing = new Set([entry,app]);
    for (const chunk of landing) {
      for (const name of chunk.imports) landing.add(chunks.find(file => file.fileName === name));
      assert.equal(Object.keys(chunk.modules).filter(three).length,0);
      assert.doesNotMatch(chunk.code,/\.glb\b/);
    }
    assert.ok(!landing.has(scene) && !landing.has(vendor));
    for (const file of output) {
      if (/\.(html|css)$/.test(file.fileName)) assert.doesNotMatch(file.source,/\.glb\b|(?:three|table-scene)-[\w-]+\.js/);
    }
    // Vite's bootstrap dependency map must preload only the app and its CSS.
    for (const file of [scene,vendor]) assert.ok(!entry.code.includes(file.fileName.split('/').at(-1)));
    t.diagnostic(`${edition} landingStatic3DModules=0 · index/main 0 Three modules · ${total} in ${vendor.fileName} · ${Buffer.byteLength(vendor.code)} bytes`);
  }
});

function controller(loader) {
  const storage = new Map();
  const classes = new Set(), tasks = new Map();
  let id = 0;
  const enqueue = fn => { tasks.set(++id,fn); return id; };
  const cancel = key => tasks.delete(key);
  const context = {
    graphicsTier: 'standard-3d', state: null, scenePending: false, sceneFailed: false, tableScene: null,
    me: 'self', serverClockOffset: 0, importChunk: loader, nextGraphicsTier,
    requestAnimationFrame:enqueue, cancelAnimationFrame:cancel,
    requestIdleCallback:enqueue, cancelIdleCallback:cancel, setTimeout:enqueue, clearTimeout:cancel,
    tasks, step() {
      const [key,fn] = tasks.entries().next().value;
      tasks.delete(key);
      fn();
    },
    readLowGraphics:()=>readLowGraphics({getItem:k=>storage.get(k)}), updateUIDraft: noop,
    saveGraphicsTier: tier => saveGraphicsTier(tier, {setItem: (k,v) => storage.set(k,v)}),
    saved: () => readGraphicsTier({getItem: k => storage.get(k)}),
    tableMotion: {sync: noop}, layoutSchedule: {request: noop}, htmlFrame: {request: noop},
    qualityHint: {once:{}, dismiss:noop}, syncSceneOverlays: noop, updateTrumpMotion: noop,
    document: {querySelector: () => context.mount, body: {classList: {remove: name => classes.delete(name)}}},
    classes, mount: {},
  };
  // Exercise the real controller, substituting only the network boundary.
  runInNewContext(between('function afterHomePaint(', 'const $ =').replace("import('./table-scene.js')", 'importChunk()') +
    between('function toggleGraphics()', 'function toggleTrumpMotion()'), context);
  return context;
}

test('poster paints before the only import and a 2D choice cancels every scheduling phase', async t => {
  for (const fallback of [false,true]) for (const steps of [0,1,2,3]) {
    const pending = Promise.withResolvers();
    const load = t.mock.fn(()=>pending.promise);
    const c = controller(load);
    if (fallback) delete c.requestIdleCallback;
    c.syncScene();
    c.syncScene();
    assert.equal(c.tasks.size,1);
    for (let i=0;i<steps;i++) {
      assert.equal(load.mock.callCount(),0);
      c.step();
    }
    c.toggleHomeStageMode();
    assert.equal(c.saved(),'pure-2d');
    c.syncScene();
    assert.equal(c.tasks.size,0);
    assert.equal(load.mock.callCount(),Number(steps===3));
    c.state=lobby;
    c.syncScene();
    assert.equal(load.mock.callCount(),Number(steps===3));
    const construct=t.mock.fn();
    pending.resolve({TableScene:construct});
    await tick();
    assert.equal(construct.mock.callCount(),0);
    assert.equal(c.scenePending,false);
  }
});

test('entering a room bypasses idle and a late import mounts into the current home host', async t => {
  const pending=Promise.withResolvers(), load=t.mock.fn(()=>pending.promise);
  const c=controller(load);
  c.syncScene();
  c.step();
  c.state=lobby;
  c.syncScene();
  assert.equal(c.tasks.size,0);
  assert.equal(load.mock.callCount(),1);
  c.state=null;
  c.mount={};
  c.syncScene();
  const attach=t.mock.fn();
  pending.resolve({TableScene:class {low=false;attach=attach;}});
  await tick();
  assert.equal(attach.mock.calls[0].arguments[0],c.mount);
  assert.equal(attach.mock.calls[0].arguments[1],null);
  assert.equal(c.sceneFailed,false);
});

test('the home toggle immediately restores the last 3D quality and cold pure 2D stays idle', async t => {
  for (const tier of ['standard-3d','smooth-3d']) {
    const load=t.mock.fn(async()=>({TableScene:class {low=tier==='smooth-3d';attach= noop;}}));
    const c=controller(load);
    c.graphicsTier=tier;
    c.saveGraphicsTier(tier);
    c.toggleHomeStageMode();
    c.syncScene();
    assert.equal(c.tasks.size,0);
    assert.equal(load.mock.callCount(),0);
    c.toggleHomeStageMode();
    assert.equal(c.saved(),tier);
    assert.equal(load.mock.callCount(),1);
    await tick();
    assert.equal(c.sceneFailed,false);
  }
});

test('home freeze includes controller state and open native panels, and clears on room entry', () => {
  const c={state:null,social:{setSuppressed:noop},scoresOpen:false,menuOpen:false,lastTrickOpen:false,
    rulesOpen:false,joinOpen:false,settingsOpen:false,confirmation:null,modalIsOpen:()=>false,
    tableScene:{setHomeOverlayOpen:open=>{c.frozen=open;}},document:{querySelector:selector=>selector.includes(c.selector)}};
  runInNewContext(between('function syncSceneOverlays()', 'const sceneOverlaySelector'),c);
  for (const key of ['rulesOpen','joinOpen','settingsOpen','confirmation']) {
    c[key]=true;
    c.syncSceneOverlays();
    assert.equal(c.frozen,true);
    c[key]=false;
    c.syncSceneOverlays();
    assert.equal(c.frozen,false);
  }
  for (const selector of ['dialog[open]','#quick-settings[open]','.home-directory[open]']) {
    c.selector=selector;
    c.syncSceneOverlays();
    assert.equal(c.frozen,true);
  }
  c.state=lobby;
  c.syncSceneOverlays();
  assert.equal(c.frozen,false);
});

test('WebGL initialization failure falls back once and keeps the saved quality intact', async t => {
  const load = t.mock.fn(async () => ({TableScene:class {constructor(){throw Error('no WebGL');}}}));
  const c = controller(load);
  c.toggleGraphics();
  c.state = lobby;
  c.syncScene();
  await tick();
  assert.equal(c.sceneFailed,true);
  assert.equal(c.tableScene,null);
  c.toggleGraphics();
  c.syncScene();
  assert.equal(load.mock.callCount(),1);
  assert.equal(c.saved(),'smooth-3d');
});

test('React renders the inlay, three illustrated cards, all tier labels and disabled WebGL fallback', () => {
  const ui = mountUI();
  for (const [graphicsTier, label] of [['standard-3d','◇ 标准 3D'],['smooth-3d','◇ 流畅 3D'],['pure-2d','◇ 纯 2D']]) {
    ui.renderUI({...homeModel, graphicsTier});
    assert.ok(ui.find('.study-dial'));
    const cards = ui.find('.hero-cards').children;
    assert.equal(cards.length,3);
    assert.deepEqual(Array.from(cards,card=>card.getAttribute('aria-label').split(' ').at(-1)),['J','W','13']);
    assert.ok(cards[2].getAttribute('class').includes('blue'));
    assert.equal(ui.find('#home-stage-toggle').getAttribute('aria-pressed'),String(graphicsTier!=='pure-2d'));
    assert.equal(ui.find('canvas'), undefined);
    assert.equal(ui.find('#graphics').textContent, label);
    assert.equal(ui.find('#graphics').getAttribute('disabled'), null);
  }
  ui.renderUI({...homeModel, sceneFailed:true});
  assert.equal(ui.find('#home-stage-toggle').getAttribute('disabled'),'');
  assert.equal(ui.find('#home-stage-toggle').getAttribute('aria-pressed'),'false');
  assert.equal(ui.find('#graphics').textContent, '◇ 纯 2D');
  assert.equal(ui.find('#graphics').getAttribute('disabled'), '');
});

async function sceneClass(t) {
  const previous = {document:globalThis.document, matchMedia:globalThis.matchMedia};
  globalThis.matchMedia = () => ({matches:false});
  globalThis.document = {hidden:false};
  t.after(() => {
    for (const [key,value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  return (await import('../src/table-scene.js')).TableScene;
}

test('one TableScene and canvas survive home, lobby, game, modal, 2D, re-entry and home', async t => {
  const Scene = await sceneClass(t);
  const mount = () => ({isConnected:true, classList:{remove:noop}, append(node) { node.parent = this; }});
  const canvas = {remove() { this.parent = null; }};
  let constructions = 0;
  class TableScene extends Scene {
    constructor() {
      // Use real attach, detach and overlay methods with a renderer stand-in.
      constructions++;
      return Object.assign(Object.create(Scene.prototype), {
        renderer:{domElement:canvas}, observer:{disconnect:noop,observe:noop},
        drawFrame:{cancel:t.mock.fn(),request:t.mock.fn()}, cards:new Map(), surround:{},
        scene:new THREE.Scene(),face:()=>null,figurines:{release:noop,releaseAura:noop},
        assets:{suspend:t.mock.fn()}, trumpRingMaterial:{color:new THREE.Color()},
        updateTrump:noop, requestResize:noop, setLow(low){this.low=low;},
      });
    }
  }
  const c = controller(async () => ({TableScene}));
  c.mount = mount();
  c.syncScene();
  for (let i=0;i<3;i++) c.step();
  await tick();
  const scene = c.tableScene;
  assert.equal(canvas.parent,c.mount);
  assert.equal(scene.cards.size,3);
  c.mount = mount();
  c.state = lobby;
  c.syncScene();
  assert.equal(canvas.parent, c.mount);
  c.mount = mount();
  c.state = {...lobby, phase:'play', round:1, completedTricks:0};
  c.syncScene();
  const priorSuspends = scene.assets.suspend.mock.callCount();
  scene.setGameOverlayOpen(true);
  scene.setGameOverlayOpen(false);
  assert.equal(canvas.parent, c.mount);
  c.toggleGraphics();
  assert.equal(scene.low, true);
  c.classes.add('has-webgl');
  c.toggleGraphics();
  assert.equal(canvas.parent, null);
  assert.equal(scene.host, null);
  assert.equal(scene.state, null);
  assert.equal(c.classes.has('has-webgl'), false);
  assert.equal(scene.assets.suspend.mock.callCount(), priorSuspends + 2);
  c.toggleGraphics();
  assert.equal(scene.low, false);
  assert.equal(canvas.parent, c.mount);
  c.state = null;
  c.mount = mount();
  c.syncScene();
  assert.equal(canvas.parent, c.mount);
  c.toggleGraphics();
  assert.equal(canvas.parent, c.mount);
  c.state = lobby;
  c.mount = mount();
  c.syncScene();
  assert.equal(canvas.parent, c.mount);
  assert.equal(scene.low, true);
  assert.equal(c.tableScene, scene);
  assert.equal(constructions, 1);
});

test('both shader APIs warm mapped PBR faces, satin variants and actual hidden instanced telemetry', async t => {
  const Scene = await sceneClass(t);
  for (const api of ['compileAsync','compile']) {
    const compile = t.mock.fn();
    const table = Object.assign(Object.create(Scene.prototype), {
      scene:new THREE.Scene(), camera:new THREE.PerspectiveCamera(), renderer:{[api]:compile},
    });
    table.buildTrump();
    table.telemetry = createTableTelemetry(table.scene);
    await table.warmShaders();
    const [scene,proxy] = compile.mock.calls.map(call => call.arguments[0]);
    for (const name of ['seat-rim-channel','center-progress-ring','recessed-seat-slots','won-chips']) {
      assert.ok(scene.getObjectByName(name));
    }
    assert.ok(table.telemetry.chips.instanceColor);
    assert.equal(table.telemetry.root.visible, false);
    assert.ok(proxy.children.some(m => m.material.isMeshStandardMaterial && m.material.map && m.material.roughnessMap));
    for (const name of ['wizard','jester','trump']) {
      assert.ok(proxy.children.some(m => m.material.isShaderMaterial && m.material.name === name));
    }
    table.telemetry.dispose();
  }
});

test('cold table renders before model and PMREM work, idle slices abort after detach', async t => {
  const Scene = await sceneClass(t);
  const events = [], idle = [];
  t.mock.method(globalThis, 'setTimeout', cb => idle.push(cb));
  const table = Object.assign(Object.create(Scene.prototype), {
    mode:'game', host:{isConnected:true}, cards:new Map(), assets:{suspended:true,
      resume(){this.suspended=false; events.push('models'); return Promise.resolve(false);}},
    environmentPending:true, environment:{ensure(){events.push('PMREM');}},
    renderer:{render(){events.push('render');}}, figurines:{load(){events.push('figures');},update:noop},
    updateAssetLighting:noop, assetLighting:{}, dust:new THREE.Group(), orb:new THREE.Group(),
    trump:{visible:false}, requestDraw:noop, telemetry:{update(){events.push('dial');return null;}},
  });
  table.startBackgroundWork();
  assert.equal(idle.length, 0);
  assert.equal(table.animate(10),null);
  table.startBackgroundWork();
  assert.deepEqual(events,['dial','render']);
  table.host = null;
  for (const cb of idle.splice(0)) cb();
  await tick();
  assert.deepEqual(events,['dial','render']);
  table.host = {isConnected:true};
  table.startBackgroundWork();
  for (const cb of idle.splice(0)) cb();
  await table.assetLoad;
  assert.deepEqual(events,['dial','render','models','figures','PMREM']);
});

test('detaching during decoder initialization prevents even the first GLB request', async () => {
  const group = new THREE.Group(), decoder = Promise.withResolvers();
  const assets = new WizardTableAssets({tableSurface:[],tableInlay:group,book:group,orbStand:group,deck:group,candles:[]},
    {loader:decoder.promise});
  const pending = assets.load();
  await tick();
  assets.suspend();
  let requests = 0;
  decoder.resolve({loadAsync(){requests++;return {scene:group};}});
  assert.equal(await pending,false);
  assert.equal(requests,0);
  assets.dispose();
});

test('suspending a pending GLB batch stops new requests and discards queued installations', async () => {
  const group = new THREE.Group();
  const gate = Promise.withResolvers();
  let requests = 0, installs = 0;
  const assets = new WizardTableAssets({tableSurface:[],tableInlay:group,book:group,orbStand:group,deck:group,candles:[]},
    {loader:{loadAsync(){requests++;return gate.promise;}},yieldCore:true});
  assets.install = () => installs++;
  const pending = assets.load();
  await tick();
  const started = requests;
  assert.ok(started > 0);
  assets.suspend();
  gate.resolve({scene:group});
  assert.equal(await pending,false);
  assert.equal(await assets.load(),false);
  assert.equal(requests,started);
  assert.equal(installs,0);
  assets.dispose();
});

test('prewarm uploads only public faces and own visible hand, one CanvasTexture per idle slice', async t => {
  const Scene = await sceneClass(t);
  const previous = globalThis.Image;
  globalThis.Image = class {
    set src(_) { queueMicrotask(() => this.onload()); }
    async decode() {}
  };
  t.after(() => { if (previous) globalThis.Image = previous; else delete globalThis.Image; });
  const ctx = {fillRect:noop,strokeRect:noop,fillText:noop,drawImage:noop,beginPath:noop,arc:noop,fill:noop,
    measureText:() => ({actualBoundingBoxAscent:20,actualBoundingBoxDescent:0,actualBoundingBoxLeft:0,actualBoundingBoxRight:20})};
  document.createElement = () => ({getContext:() => ctx});
  const publicCard = {kind:'wizard'}, reveal = {kind:'jester'}, own = {kind:'number', suit:'blue',rank:5};
  await Promise.all([publicCard,reveal,own].map(loadCardFace));
  let slices = 0, forbidden = 0;
  const uploads = [];
  const denied = () => { forbidden++; throw Error('private state accessed'); };
  const table = Object.assign(Object.create(Scene.prototype), {
    host:{isConnected:true}, renderedScene:true, facesPending:true, viewer:'me', maximumAnisotropy:4,
    state:{trick:[{card:publicCard}],reveal, get deck(){return denied();},
      players:[{id:'other',get hand(){return denied();}},{id:'me',hand:[own]}]},
    textures:new Map(),renderer:{initTexture(texture){uploads.push([slices,texture]);}},
  });
  globalThis.requestIdleCallback = cb => { slices++; queueMicrotask(cb); };
  t.after(() => { delete globalThis.requestIdleCallback; });
  await table.prewarmCardFaces();
  await preloadCardFaces();
  assert.deepEqual(uploads.map(([slice]) => slice),[1,2,3]);
  assert.ok(uploads.every(([,texture]) => texture.isCanvasTexture));
  assert.equal(table.textures.size,3);
  table.facesPending = true;
  table.state.foresightActive = true;
  table.state.players[1] = {id:'me', get hand(){return denied();}};
  await table.prewarmCardFaces();
  assert.equal(uploads.length,3);
  assert.equal(forbidden,0);
});

test('idle, hidden, paused and covered tables sleep, while countdowns and overlay close wake', async t => {
  const Scene = await sceneClass(t);
  const request = t.mock.fn(), render = t.mock.fn();
  let delay = null;
  const table = Object.assign(Object.create(Scene.prototype), {
    mode:'game', host:{isConnected:true}, cards:new Map(), renderer:{render}, drawFrame:{request,cancel:noop},
    drawCards:noop, updateAssetLighting:noop, assetLighting:{}, dust:new THREE.Group(), orb:new THREE.Group(),
    trump:{visible:false}, telemetry:{update:()=>delay},
  });
  assert.equal(table.animate(0), null);
  delay = 66;
  assert.equal(table.animate(66),66);
  table.paused = true;
  assert.equal(table.animate(100),null);
  table.paused = false;
  document.hidden = true;
  assert.equal(table.animate(150),null);
  document.hidden = false;
  table.setGameOverlayOpen(true);
  table.requestDraw();
  assert.equal(table.animate(200),null);
  assert.equal(render.mock.callCount(),3);
  assert.equal(request.mock.callCount(),0);
  table.setGameOverlayOpen(false);
  assert.equal(request.mock.callCount(),1);
  assert.equal(table.animate(250),66);
});

test('deck projection and subsecond clock ticks skip redundant HUD writes', () => {
  const writes = [];
  const capsule = {dataset:{},style:{getPropertyValue:()=>'',setProperty:(...args)=>writes.push(args)}};
  const snapshot = {table:{querySelector:()=>capsule,querySelectorAll:()=>[]},tableRect:{left:0,top:0},
    seats:new Map(),zones:{stageObstacles:[]}};
  const deck = {left:20,top:30,width:40,height:50};
  for (let i=0;i<100;i++) positionFeltReadouts(snapshot,deck);
  deck.left++;
  positionFeltReadouts(snapshot,deck);
  assert.deepEqual(writes,[['--deck-x','40px'],['--deck-y','70px'],['--deck-x','41px']]);
  const times = [];
  let now = 0;
  const c = {Date:{now:()=>now},serverClockOffset:100, state:{turnDeadline:10400},pageSuspended:false,
    practice:true,tickClock:value=>times.push(value),setInterval:()=>1,clearInterval:noop};
  runInNewContext(between('let countdownTimer;', 'function toggleTableMenu()'), c);
  for (now=0;now<=1000;now+=250) c.updateCountdown();
  assert.deepEqual(times,[100,600]);
});
