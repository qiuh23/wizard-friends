import test from 'node:test';
import assert from 'node:assert/strict';
import { loadCardFace, preloadCardFaces } from '../src/card-face.js';
import * as THREE from 'three';
import { SpecialFigurines } from '../src/rendering/special-figurines.mjs';
import { createTableSparkles } from '../src/rendering/wizard-effects.mjs';
import { FrameScheduler } from '../src/frame-scheduler.js';
import { TRICK_REVIEW_MS } from '../src/game.js';
import { CARD_COLLECT_MS, CARD_ENTER_MS, CARD_LABEL_FADE_MS, TableMotion } from '../src/table-motion.js';

test('a missing card anchor hides its separate shadow until the anchor returns', async t => {
  const previousMedia = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: false });
  t.after(() => previousMedia ? (globalThis.matchMedia = previousMedia) : delete globalThis.matchMedia);
  const { TableScene } = await import('../src/table-scene.js');
  const { frameTableCamera } = await import('../src/rendering/table-framing.mjs');
  const canvas = {}, table = {}, host = { closest: () => table };
  const canvasRect = { left: 0, top: 0, width: 900, height: 541 };
  const card = { id: 'a', kind: 'number', suit: 'red', rank: 8 };
  const state = { phase: 'play', trick: [{ card, player: 0 }], players: [{ id: 'p0' }], options: { deckMode: 'standard' } };
  const sample = { poses: new Map([['a', { enter: 1, collect: 0, lift: 0, opacity: 1, scale: 1 }]]) };
  const scene = Object.assign(Object.create(TableScene.prototype), {
    mode: 'game', host, renderer: { domElement: canvas }, camera: new THREE.PerspectiveCamera(),
    viewer: 'p0', state, motion: { snapshot: () => sample }, cards: new Map(),
    scene: new THREE.Scene(), face: () => null, figurines: new SpecialFigurines(), contactShadowTexture: new THREE.Texture(),
  });
  frameTableCamera(scene.camera, canvasRect.width, canvasRect.height);
  scene.updateCards(state.trick, state);
  const group = scene.cards.get('a');
  const { shadow } = group.userData;
  const anchor = { x: 440, y: 250, width: 58, angle: 3, offsets: [0, 0, 0, 0] };
  const align = cards => {
    scene.setLayoutSnapshot({ table, host, canvas, canvasRect, viewer: 'p0', cards, trickPlayers: new Map([['a', 'p0']]) });
    scene.alignCardSeats();
  };
  align(new Map([['a', anchor]]));
  scene.drawCards();
  assert.equal(shadow.visible, true);
  align(new Map());
  assert.equal(group.userData.layoutHidden, true);
  assert.equal(group.visible, false);
  assert.equal(shadow.visible, false);
  scene.drawCards();
  assert.equal(shadow.visible, false);
  align(new Map([['a', anchor]]));
  scene.drawCards();
  assert.equal(group.userData.layoutHidden, false);
  assert.equal(group.visible, true);
  assert.equal(shadow.visible, true);
});

test('home overlays freeze the scene clock and the lobby clears sample cards on the shared renderer', async t => {
  const oldMatchMedia = globalThis.matchMedia;
  const oldDocument = globalThis.document;
  globalThis.matchMedia = () => ({matches:false});
  globalThis.document = {hidden:false,body:{classList:{add(){}}}};
  t.after(() => {
    if (oldMatchMedia) globalThis.matchMedia = oldMatchMedia; else delete globalThis.matchMedia;
    if (oldDocument) globalThis.document = oldDocument; else delete globalThis.document;
  });
  const {TableScene} = await import('../src/table-scene.js');
  const canvas = {};
  const mount = () => ({isConnected:true, classList:{add(){this.ready=true;},remove(){this.ready=false;}}, append(node) { this.canvas = node; }});
  const home = mount(), lobby = mount(), game = mount();
  const scene = Object.assign(Object.create(TableScene.prototype), {
    mode:'hero', key:'', homeOverlayOpen:false, cards:new Map(), scene:new THREE.Scene(),
    camera:new THREE.PerspectiveCamera(), figurines:new SpecialFigurines(), trump:new THREE.Group(),
    trumpCard:new THREE.Group(), trumpFace:{material:{}}, trumpRingMaterial:{color:new THREE.Color()},
    surround:new THREE.Group(), orb:new THREE.Group(), dust:new THREE.Group(), flames:[],
    face:()=>null, observer:{disconnect(){}, observe(){}}, requestResize(){},
    renderer:{domElement:canvas, render:t.mock.fn()}, drawFrame:{request:t.mock.fn(),cancel:t.mock.fn()},
    qualityAdviser:{reset(){}}, assets:{suspend:t.mock.fn(),setEnvironment(){},update(){}},
  });
  scene.trump.userData.baseHeight = 1.9;
  scene.trumpMotion = true;
  scene.attach(home, null, {deferResize:true});
  assert.deepEqual([...scene.cards.keys()], ['hero-jester','hero-wizard','hero-trump']);
  assert.equal(scene.trump.visible, false);
  assert.equal(scene.animate(100), 33);
  scene.animate(133);
  const samplePosition = scene.cards.get('hero-trump').position.clone();
  scene.setHomeOverlayOpen(true);
  assert.equal(scene.animate(200), null);
  assert.equal(scene.animate(5000), null);
  assert.equal(scene.animationTime, 33);
  assert.equal(scene.frame, 0);
  assert.equal(scene.drawFrame.cancel.mock.callCount(), 1);
  assert.equal(scene.assets.suspend.mock.callCount(), 1);
  assert.equal(scene.renderer.render.mock.callCount(), 2);
  assert.equal(scene.canWarm(), false);
  assert.deepEqual(scene.cards.get('hero-trump').position, samplePosition);
  scene.setHomeOverlayOpen(false);
  assert.equal(scene.drawFrame.request.mock.callCount(), 1);
  assert.equal(scene.animate(6000), 33);
  assert.equal(scene.animationTime, 33);
  scene.animate(6033);
  assert.equal(scene.animationTime, 66);

  document.hidden = true;
  scene.onFocusChange();
  assert.equal(scene.frame, 0);
  assert.equal(scene.drawFrame.cancel.mock.callCount(), 2);
  assert.equal(scene.assets.suspend.mock.callCount(), 2);
  assert.equal(scene.animate(7000), null);
  document.hidden = false;
  scene.onFocusChange();
  assert.equal(scene.drawFrame.request.mock.callCount(), 2);

  scene.attach(lobby, {phase:'lobby', trick:[]}, {deferResize:true});
  assert.equal(scene.mode, 'lobby');
  assert.equal(lobby.classList.ready, true);
  assert.ok(scene.glide);
  assert.equal(scene.cards.size, 0);
  assert.equal(scene.scene.children.length, 0);
  assert.equal(scene.trump.visible, false);
  scene.attach(game, {phase:'play', trick:[], options:{deckMode:'standard'}}, {deferResize:true});
  assert.equal(scene.mode, 'game');
  assert.equal(scene.cards.size, 0);
  assert.equal(game.classList.ready, true);
  assert.deepEqual([home.canvas,lobby.canvas,game.canvas], [canvas,canvas,canvas]);
  scene.attach(home, null, {deferResize:true});
  assert.equal(scene.cards.size, 3);
  assert.equal(scene.trump.visible, false);
});

test('flat played cards use a physical edge, lit paper, and the rule engine leader without an elevated shadow caster',async t=>{
  const original=globalThis.matchMedia;
  globalThis.matchMedia=()=>({matches:false});
  t.after(()=>{if(original)globalThis.matchMedia=original;else delete globalThis.matchMedia;});
  const {TableScene}=await import('../src/table-scene.js');
  const scene={cards:new Map(),figurines:new SpecialFigurines(),scene:new THREE.Scene(),mode:'game',material:TableScene.prototype.material,mesh:TableScene.prototype.mesh,face:()=>null};
  const entries=[{player:0,card:{id:'a',kind:'number',suit:'red',rank:2}},{player:1,card:{id:'b',kind:'number',suit:'red',rank:8}}];
  TableScene.prototype.updateCards.call(scene,entries,{phase:'play',trick:entries,trump:'blue',options:{deckMode:'standard'}});
  for(const group of scene.cards.values())for(const mesh of [group.userData.face,group.userData.edge]) {
    assert.equal(mesh.castShadow,false);assert.equal(mesh.receiveShadow,false);
  }
  for(const [id,group] of scene.cards) {
    assert.equal(group.rotation.x,0);
    assert.equal(group.userData.target.y,.382);
    assert.equal(group.userData.face.rotation.x,-Math.PI/2);
    assert.equal(group.userData.face.material.isMeshStandardMaterial,true);
    assert.equal(group.userData.face.material.toneMapped,true);
    assert.equal(group.userData.face.material.fog,false);
    assert.equal(group.userData.rim.visible,id==='b');
    assert.equal(group.userData.rimBack.visible,id==='b');
    assert.equal(group.userData.rim.material.color.getHexString(),'e6c486');
    assert.equal(group.userData.rimBack.material.color.getHexString(),'0d2230');
  }
  assert.equal(scene.cards.size,2);
  const environment = scene.scene.environment = new THREE.Texture();
  const wizard = {player:2,card:{id:'w',kind:'wizard'}};
  const jester = {player:3,card:{id:'j',kind:'jester'}};
  scene.state = {phase:'play',trump:'red',options:{deckMode:'standard'}};
  TableScene.prototype.updateCards.call(scene,[...entries,wizard,jester],scene.state);
  TableScene.prototype.updateAssetLighting.call(scene);
  for (const [id,group] of scene.cards) {
    const {face,edge,sheen} = group.userData;
    assert.equal(face.material.envMap,environment);
    assert.equal(edge.material.envMap,environment);
    assert.equal(face.material.roughnessMap,scene.cardGeometry.paper);
    assert.ok(sheen.material.isShaderMaterial);
    assert.equal(sheen.material.name,({w:'wizard',j:'jester'})[id] ?? 'trump');
    assert.equal(sheen.material.depthWrite,false);
    assert.equal(sheen.position.y,face.position.y+.0008);
  }
  scene.scene.environment = null;
  TableScene.prototype.updateAssetLighting.call(scene);
  assert.equal(scene.cards.get('w').userData.face.material.envMap,null);
  environment.dispose();
});

test('high-contrast rim follows Wizard, Jester, trump, led-suit and mono ties after every play',async t=>{
  const original=globalThis.matchMedia;
  globalThis.matchMedia=()=>({matches:false});
  t.after(()=>{if(original)globalThis.matchMedia=original;else delete globalThis.matchMedia;});
  const {TableScene}=await import('../src/table-scene.js');
  const n=(suit,rank)=>({kind:'number',suit,rank}),w={kind:'wizard'},j={kind:'jester'};
  for(const [cards,leaders,trump,deckMode] of [
    [[j,n('red',2),n('green',13),n('blue',1)],[0,1,1,3],'blue','standard'],
    [[n('red',13),w,w,n('blue',13)],[0,1,1,1],'blue','standard'],
    [[j,j,j],[0,0,0],null,'standard'],
    [[n('red',4),n('red',9),j,n('green',13)],[0,1,1,1],null,'standard'],
    [[n('red',4),n('blue',13),n('green',13),w],[0,1,1,3],null,'mono'],
  ]) {
    const scene={cards:new Map(),figurines:new SpecialFigurines(),scene:new THREE.Scene(),mode:'game',material:TableScene.prototype.material,mesh:TableScene.prototype.mesh,face:()=>null};
    const entries=cards.map((card,player)=>({player,card:{...card,id:`card-${player}`}}));
    for(let count=1;count<=entries.length;count++) {
      const trick=entries.slice(0,count);
      TableScene.prototype.updateCards.call(scene,trick,{phase:'play',trick,trump,options:{deckMode}});
      const highlighted=[...scene.cards.values()].filter(group=>group.userData.rim.visible);
      assert.equal(highlighted.length,1);assert.equal(highlighted[0].userData.player,leaders[count-1]);
      for(const group of scene.cards.values())assert.equal(group.userData.target.y,.382);
    }
  }
});

test('background face retry updates every existing GPU texture without another face lookup', async t => {
  const originals = new Map(['Image', 'document', 'matchMedia'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  const images = [];
  globalThis.Image = class {
    constructor() { images.push(this); }
    set src(url) {
      this.url = url;
      if (images.length > 1) queueMicrotask(() => this.onload());
    }
    async decode() {}
  };
  globalThis.document = {createElement() {
    const ctx = {
      fillRect() {}, strokeRect() {}, beginPath() {}, arc() {}, fill() {}, fillText() {}, drawImage() {},
      measureText() { return {actualBoundingBoxAscent:20,actualBoundingBoxDescent:0,actualBoundingBoxLeft:0,actualBoundingBoxRight:20}; },
    };
    return {getContext() { return ctx; }};
  }};
  globalThis.matchMedia = () => ({matches:false});
  const {TableScene} = await import('../src/table-scene.js');
  const scene = () => ({textures:new Map(),draws:0,requestDraw() { this.draws++; },renderer:{capabilities:{getMaxAnisotropy:()=>4}}});
  const card = {kind:'number',suit:'green',rank:13};
  const firstScene = scene(), secondScene = scene(), disposedScene = scene();
  const first = TableScene.prototype.face.call(firstScene,card);
  const second = TableScene.prototype.face.call(secondScene,card);
  const disposed = TableScene.prototype.face.call(disposedScene,card); disposed.dispose();
  assert.equal(first.image, second.image); assert.equal(images.length, 1);
  const initialVersion = first.version;
  assert.ok(initialVersion > 0); assert.equal(second.version, initialVersion); assert.equal(disposed.version, initialVersion);
  const failed = loadCardFace(card); images[0].onerror();
  await assert.rejects(failed, /加载失败/);
  assert.equal(first.userData.faceReady, false); assert.equal(first.version, initialVersion);
  assert.equal(second.userData.faceReady, false); assert.equal(second.version, initialVersion);

  // A waiting-stage preload is the only action after failure: no scene.face()
  // call, render-loop scan or unconditional texture upload can hide the bug.
  await preloadCardFaces();
  assert.equal(first.userData.faceReady, true); assert.equal(first.version, initialVersion + 1);
  assert.equal(second.userData.faceReady, true); assert.equal(second.version, initialVersion + 1);
  assert.equal(disposed.userData.faceReady, false); assert.equal(disposed.version, initialVersion);
  assert.equal(firstScene.draws, 1); assert.equal(secondScene.draws, 1); assert.equal(disposedScene.draws, 0);
  await preloadCardFaces(); await loadCardFace(card);
  assert.equal(first.version, initialVersion + 1); assert.equal(second.version, initialVersion + 1);
});

test('mobile candle footprints retain their 21/24 px budget instead of shrinking twice', async t => {
  const original=globalThis.matchMedia;globalThis.matchMedia=()=>({matches:false});
  t.after(()=>{if(original)globalThis.matchMedia=original;else delete globalThis.matchMedia;});
  const {TableScene}=await import('../src/table-scene.js');
  for (const [width,height,compact] of [[844,390,true],[667,275,true],[1024,460,true],[390,844,false]]) {
    const camera=new THREE.PerspectiveCamera(compact?32:43,width/height,.1,80);
    camera.position.set(0,8.48,5.3);camera.lookAt(0,0,0);camera.updateProjectionMatrix();camera.updateMatrixWorld();
    const candles=Array.from({length:4},()=>new THREE.Group());
    const props=Array.from({length:4},()=>new THREE.Group());
    const scene={mode:'game',camera,candles,book:props[0],orbStand:props[1],deck:props[2],coins:props[3],
      host:{closest:()=>({dataset:{layoutMode:compact?'strip':'ring'}})},trumpRingMaterial:{},
      tableProps:[...candles,...props].map(group=>({group,position:group.position.clone(),scale:group.scale.clone()}))};
    TableScene.prototype.layoutDecorations.call(scene,width,height);
    for(const candle of candles){
      const p=new THREE.Vector3(candle.position.x,.36,candle.position.z);
      const a=p.clone().project(camera),b=p.clone().add(new THREE.Vector3(.78*candle.scale.x,0,0)).project(camera);
      const pixels=Math.abs(b.x-a.x)*width/2;
      assert.ok(Math.abs(pixels-(compact?24:21))<1e-7,`${width}x${height}: ${pixels}`);
    }
    if(compact) { assert.equal(props[1].visible,true,'high quality retains the crystal'); assert.equal(props[2].visible,true); assert.ok([props[0],props[3]].every(p=>p.visible === (width >= 640))); }
  }
});

test('larger miniatures land on their own card and survive shared-geometry card removal', async t => {
  const original=globalThis.matchMedia;globalThis.matchMedia=()=>({matches:false});
  t.after(()=>{if(original)globalThis.matchMedia=original;else delete globalThis.matchMedia;});
  const {TableScene}=await import('../src/table-scene.js');
  const {TableMotion}=await import('../src/table-motion.js');
  const scene={cards:new Map(),figurines:new SpecialFigurines(),scene:new THREE.Scene(),mode:'game',
    material:TableScene.prototype.material,mesh:TableScene.prototype.mesh,face:()=>null,motion:new TableMotion(()=>1000)};
  const entries=[0,1].map(player=>({player,card:{id:`wizard-${player}`,kind:'wizard'}}));
  const state={phase:'play',round:1,completedTricks:0,trick:entries,trump:null,events:[],options:{deckMode:'standard'}};
  scene.motion.sync(state,{initial:true,serverNow:1000});
  TableScene.prototype.updateCards.call(scene,entries,state);
  for(const group of scene.cards.values()){
    const d=group.userData;d.from=d.target.clone();d.baseScale=new THREE.Vector3(.5,.5,.5);
    d.collectTo=new THREE.Vector3(2,.382,0);d.liftPerPixel=.02;
  }
  TableScene.prototype.drawCards.call(scene,scene.motion.snapshot());
  for(const group of scene.cards.values()){
    const figure=group.userData.figurine;assert.equal(figure.parent,group);assert.equal(figure.visible,true);
    assert.equal(figure.position.z,.10);assert.equal(figure.position.y,.027);assert.equal(figure.scale.x,.8);
    group.updateWorldMatrix(true,true);
    const feet=new THREE.Box3().setFromObject(figure).min.y;
    const faceY=group.userData.face.getWorldPosition(new THREE.Vector3()).y;
    assert.ok(feet>faceY&&feet-faceY<.01,'feet sit just above the actual face');
  }
  const geometry=scene.cards.get('wizard-1').userData.figurine.geometry;let disposed=0;
  geometry.addEventListener('dispose',()=>disposed++);
  TableScene.prototype.updateCards.call(scene,entries.slice(1),state);
  assert.equal(disposed,0);assert.equal(scene.cards.get('wizard-1').userData.figurine.geometry,geometry);
  TableScene.prototype.updateCards.call(scene,[],state);assert.equal(disposed,0);
  scene.figurines.dispose();assert.equal(disposed,1);
});

test('live arrival freezes mid-flight, lands once and a new trickEnd accents the winning card', async t => {
  const previousMedia = globalThis.matchMedia, previousDocument = globalThis.document;
  const media = { matches: false };
  globalThis.matchMedia = () => media; globalThis.document = { hidden: false };
  t.after(() => {
    if (previousMedia) globalThis.matchMedia = previousMedia; else delete globalThis.matchMedia;
    if (previousDocument) globalThis.document = previousDocument; else delete globalThis.document;
  });
  const { TableScene, TABLE_CARD_Y } = await import('../src/table-scene.js?stage-one-arrival');
  const { createTableRipples } = await import('../src/rendering/wizard-effects.mjs');
  const scene = Object.assign(Object.create(TableScene.prototype), {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), cards: new Map(),
    figurines: new SpecialFigurines(), face: () => null, requestResize() {}, updateAssetLighting() {},
    host: { isConnected: true }, renderer: { render() {} }, observer: { disconnect() {} },
    dust: new THREE.Object3D(), orb: new THREE.Object3D(), trump: new THREE.Object3D(),
    surround: new THREE.Object3D(), assetLighting: {}, trumpRingMaterial: new THREE.MeshBasicMaterial(),
  });
  scene.ripples = createTableRipples({ THREE, scene: scene.scene });
  scene.sparkles = createTableSparkles({ THREE, scene: scene.scene });
  const { color, position } = scene.sparkles.points.geometry.attributes;
  const hex = index => new THREE.Color().fromBufferAttribute(color, index).getHexString();
  const card = { id: 'single-arrival', kind: 'number', suit: 'red', rank: 8 };
  const state = { phase: 'play', round: 1, completedTricks: 0, trick: [{ card, player: 0 }],
    trump: 'red', options: { deckMode: 'standard' } };
  let enter = .5;
  scene.motion = { snapshot: () => ({
    poses: new Map([[card.id, { enter, collect: 0, lift: 0, opacity: 1, scale: 1 }]]), animating: enter < 1,
  }), emphasisAt: () => 1 };
  scene.attach(scene.host, state, { deferResize: true });
  const group = scene.cards.get(card.id), data = group.userData;
  data.from = data.target.clone();
  data.baseScale = new THREE.Vector3(1, 1, 1);
  data.liftPerPixel = .01;
  scene.animate(10);
  assert.equal(group.position.y, TABLE_CARD_Y + .26 + .008);
  assert.equal(group.rotation.x, .10);
  scene.attach(scene.host, { ...state, lifecycle: { paused: true } }, { deferResize: true });
  assert.equal(scene.animate(10), null);
  assert.equal(group.position.y, TABLE_CARD_Y + .26 + .008);
  scene.attach(scene.host, state, { deferResize: true });
  enter = 1;
  scene.animate(20);
  const [landing] = scene.ripples.meshes.filter(mesh => mesh.visible);
  assert.ok(scene.sparkles.hasActive);
  assert.equal(hex(0), 'e07368');
  assert.equal(color.getW(16), 0);
  assert.equal(landing.material.uniforms.ink.value.getHexString(), 'e07368');
  assert.equal(group.position.y, TABLE_CARD_Y + .008);
  assert.equal(group.rotation.x, 0);
  scene.cardsDirty = true;
  scene.animate(30);
  assert.equal(scene.ripples.meshes.filter(mesh => mesh.visible).length, 1);
  const won = { ...state, phase: 'trickEnd', completedTricks: 1, lastWinner: 0 };
  scene.attach(scene.host, won, { deferResize: true });
  scene.animate(40);
  assert.equal(group.userData.rim.material.color.getHexString(), 'f5dfaf');
  const win = scene.ripples.meshes.find(mesh => mesh.visible && mesh !== landing);
  assert.equal(win.material.uniforms.opacity.value, .26);
  assert.equal(win.material.uniforms.ink.value.getHexString(), 'f5d388');
  assert.equal(hex(16), 'f5dfaf');
  assert.ok(Math.abs(position.getZ(16) - data.target.z) < 1e-6);
  assert.ok(color.getW(0) > 0);
  scene.attach(scene.host, won, { deferResize: true });
  scene.animate(50);
  assert.equal(scene.ripples.meshes.filter(mesh => mesh.visible).length, 2);
  media.matches = true;
  assert.equal(scene.animate(60), null);
  assert.ok(scene.ripples.meshes.every(mesh => !mesh.visible));
  assert.equal(scene.sparkles.hasActive, false);
  media.matches = false;
  for (const phase of ['roundEnd', 'finished']) {
    scene.attach(scene.host, state, { deferResize: true });
    scene.attach(scene.host, { ...won, phase }, { deferResize: true });
    assert.ok(scene.pendingTrickRipple);
    scene.animate(80);
    assert.ok(scene.sparkles.hasActive);
    assert.equal(scene.pendingTrickRipple, false);
    scene.sparkles.update({ reducedMotion: true });
  }
  scene.sparkles.dispose(); scene.ripples.dispose(); scene.figurines.dispose();
  assert.equal(scene.ripples.hasActiveRipples, false);
});

test('one pooled cloud supports two bounded bursts, preserves a win and clears every disabled mode', () => {
  const scene = new THREE.Scene(), sparks = createTableSparkles({ THREE, scene });
  const { points } = sparks, { material, geometry } = points, { position, color } = geometry.attributes;
  assert.ok(points.isPoints && !points.visible && material.transparent && !material.depthWrite && !material.toneMapped);
  assert.equal(material.blending, THREE.AdditiveBlending);
  assert.equal(position.count, 32);
  const target = { x: 1.2, z: -.5 }, tint = new THREE.Color('#e69cd6');
  sparks.trigger(target, 0);
  sparks.trigger(target, 20, tint);
  sparks.trigger(target, 30, tint);
  assert.equal(new THREE.Color().fromBufferAttribute(color, 0).getHexString(), 'f5dfaf');
  assert.equal(new THREE.Color().fromBufferAttribute(color, 16).getHexString(), 'e69cd6');
  assert.ok(Math.abs(position.getY(0) - .37) < 1e-6);
  sparks.update({ time: 170 });
  assert.ok(color.getW(0) > .1);
  sparks.update({ time: 679 });
  assert.ok(color.getW(0) > 0 && color.getW(0) < .01);
  for (let i = 0; i < 32; i++) {
    assert.ok(Math.hypot(position.getX(i) - target.x, position.getZ(i) - target.z) <= .65);
    assert.ok(position.getY(i) > .63 && position.getY(i) <= .78);
  }
  sparks.update({ time: 680 });
  assert.ok(sparks.hasActive && color.getW(0) === 0);
  sparks.update({ time: 710 });
  assert.equal(sparks.hasActive, false);
  for (const flags of [{ lowPower: true }, { reducedMotion: true }, { paused: true }]) {
    sparks.update({ time: 800 });
    sparks.trigger(target, 800);
    assert.ok(points.visible);
    sparks.update({ time: 830, ...flags });
    sparks.trigger(target, 840);
    assert.equal(sparks.hasActive, false);
  }
  assert.equal(points.geometry.attributes.position, position);
  const released = [geometry, material, material.map].map(resource => {
    let n = 0;
    resource.addEventListener('dispose', () => n++);
    return () => n;
  });
  sparks.dispose(); sparks.dispose(); sparks.trigger(target, 1000);
  assert.ok(released.every(count => count() === 1));
  assert.equal(sparks.hasActive, false);
  assert.equal(points.parent, null);
});

test('special arrivals shimmer once, ordinary cards stay quiet and the last covered frame returns to idle', async t => {
  const media = { matches: false };
  const globals = { matchMedia: () => media, document: { hidden: false, removeEventListener() {} }, removeEventListener() {} };
  for (const [name, value] of Object.entries(globals)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    globalThis[name] = value;
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  }
  const { TableScene, TABLE_CARD_Y } = await import('../src/table-scene.js?phase-four');
  const render = t.mock.fn(), noop = () => {};
  const table = Object.assign(Object.create(TableScene.prototype), {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), cards: new Map(), textures: new Map(),
    mode: 'game', low: false, figurines: new SpecialFigurines(), face: () => null, updateAssetLighting: noop,
    host: { isConnected: true }, observer: { disconnect: noop }, drawFrame: { dispose: noop, request: noop },
    renderer: { render, dispose: noop, domElement: { remove: noop, removeEventListener: noop } },
    dust: new THREE.Group(), orb: new THREE.Group(), trump: { visible: false }, assetLighting: {}, coinMaterial: new THREE.MeshStandardMaterial(),
    backdrop: { dispose: noop }, environment: { ensure: noop, dispose: noop }, ripples: { trigger: noop, update: noop, dispose: noop },
    assets: { hasActiveTransition: false, dispose: noop }, state: { phase: 'play', trump: 'red', options: {} },
  });
  table.sparkles = createTableSparkles({ THREE, scene: table.scene });
  const { points } = table.sparkles;
  const hex = index => new THREE.Color().fromBufferAttribute(points.geometry.attributes.color, index).getHexString();
  assert.equal(TABLE_CARD_Y, .382);
  let start = 100;
  for (const [kind, tint] of [['number', null], ['wizard', '7ae0ff'], ['jester', 'e69cd6']]) {
    const card = { kind, id: kind, suit: 'blue', rank: 1 };
    table.updateCards([{ player: 0, card }], table.state);
    const data = table.cards.get(kind).userData;
    data.from = data.target.clone();
    data.baseScale = new THREE.Vector3(1, 1, 1);
    data.liftPerPixel = .01;
    const landing = start + 1;
    table.motion = { snapshot: time => ({ time, animating: time < landing,
      poses: new Map([[kind, { enter: time < landing ? .5 : 1, collect: 0, lift: 0, opacity: 1, scale: 1 }]]) }) };
    table.animate(start);
    start += 1000;
    assert.equal(table.animate(landing), tint ? 0 : null);
    assert.equal(points.visible, Boolean(tint));
    if (!tint) continue;
    assert.equal(hex(1), tint);
    assert.equal(hex(0), kind === 'wizard' ? 'f5dfaf' : tint);
    table.cardsDirty = true;
    table.setGameOverlayOpen(true);
    assert.equal(table.animate(landing + 679), null);
    assert.ok(table.sparkles.hasActive);
    table.setGameOverlayOpen(false);
    assert.equal(table.animate(landing + 680), null);
    assert.equal(table.sparkles.hasActive, false);
    table.setGameOverlayOpen(true);
    const draws = render.mock.callCount();
    assert.equal(table.animate(landing + 681), null);
    assert.equal(render.mock.callCount(), draws);
    table.setGameOverlayOpen(false);
  }
  table.sparkles.trigger({ x: 0, z: 0 }, start);
  document.hidden = true;
  assert.equal(table.animate(start + 20), null);
  document.hidden = false;
  table.paused = true;
  assert.equal(table.animate(start + 40), null);
  assert.equal(table.sparkles.hasActive, false);
  table.dispose();
  assert.equal(points.parent, null);
});

test('WebGL sleeps through trick review and wakes to animate collection', async t => {
  const media = { matches: false };
  for (const [name, value] of Object.entries({ matchMedia: () => media, document: { hidden: false } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    globalThis[name] = value;
    t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name]);
  }
  const { TableScene, TABLE_CARD_Y } = await import('../src/table-scene.js?collect-review');

  for (const phase of ['trickEnd', 'roundEnd']) await t.test(phase, () => {
    const start = 1000;
    let now = start, frame, timer;
    const scheduler = new FrameScheduler({
      now: () => now,
      requestFrame(callback) { frame = callback; return callback; },
      cancelFrame() { frame = undefined; },
      setTimer(callback, delay) { timer = { callback, at: now + delay }; return callback; },
      clearTimer() { timer = undefined; },
    });
    const drawAt = time => {
      now = time;
      const callback = frame;
      assert.ok(callback, 'a display frame was scheduled');
      frame = undefined;
      callback(now);
    };
    const end = start + TRICK_REVIEW_MS;
    const collectAt = end - CARD_COLLECT_MS;
    const wakeAt = collectAt - CARD_LABEL_FADE_MS;
    const card = { id: 'red-1', kind: 'number', suit: 'red', rank: 1 };
    const motion = new TableMotion(() => now);
    motion.sync({
      phase, round: 1, completedTricks: 1, trick: [{ card, player: 0 }],
      lifecycle: phase === 'trickEnd' ? { nextTrickAt: end } : {},
      events: [{ type: 'play', round: 1, card, time: start },
        { type: 'trickEnd', round: 1, completedTricks: 1, time: start }],
    }, { serverNow: now });
    const group = new THREE.Group();
    const target = new THREE.Vector3(0, TABLE_CARD_Y, 0);
    const collectTo = new THREE.Vector3(2, TABLE_CARD_Y, 3);
    group.userData = {
      card, from: new THREE.Vector3(-2, TABLE_CARD_Y, 0), target, collectTo,
      rotation: 0, baseScale: new THREE.Vector3(1, 1, 1), liftPerPixel: .01,
      face: { material: {} }, edge: { material: {} }, rim: { material: {} }, rimBack: { material: {} },
    };
    const render = t.mock.fn();
    const scene = Object.assign(Object.create(TableScene.prototype), {
      mode: 'game', gameOverlayOpen: false, assets: { hasActiveTransition: false },
      host: { isConnected: true }, motion, cards: new Map([[card.id, group]]), renderer: { render },
      dust: new THREE.Group(), orb: new THREE.Group(), trump: { visible: false }, assetLighting: {},
      updateAssetLighting() {},
    });
    let delay;
    scheduler.add(time => (delay = scene.animate(time))).request();
    drawAt(start);
    assert.equal(group.position.x, group.userData.from.x);
    drawAt(start + CARD_ENTER_MS);
    assert.ok(group.position.equals(target));
    assert.equal(group.userData.face.material.opacity, 1);
    assert.equal(delay, wakeAt - now);
    assert.equal(frame, undefined);
    assert.equal(timer?.at, wakeAt - 16);

    if (phase === 'roundEnd') {
      const draws = render.mock.callCount();
      scene.setGameOverlayOpen(true);
      assert.equal(scene.animate(now), null);
      assert.equal(render.mock.callCount(), draws);
      scene.setGameOverlayOpen(false);
      assert.equal(scene.animate(now), wakeAt - now);
    }
    scene.paused = true;
    assert.equal(scene.animate(now), null);
    scene.paused = false;
    media.matches = true;
    assert.equal(scene.animate(now), null);
    media.matches = false;

    now = timer.at;
    const wake = timer.callback;
    timer = undefined;
    wake();
    drawAt(wakeAt);
    assert.ok(group.position.equals(target), 'cards hold still while labels begin to fade');
    drawAt(collectAt + CARD_COLLECT_MS / 2);
    assert.equal(group.position.x, 1);
    assert.equal(group.position.z, 1.5);
    drawAt(collectAt + CARD_COLLECT_MS * .8);
    assert.ok(group.position.x > 1 && group.position.x < collectTo.x);
    assert.ok(group.userData.face.material.opacity > 0 && group.userData.face.material.opacity < 1);
    drawAt(end);
    assert.ok(group.position.equals(collectTo));
    assert.equal(group.userData.face.material.opacity, 0);
    assert.equal(group.visible, false);
    assert.equal(delay, null);
    assert.equal(frame, undefined);
    assert.equal(timer, undefined);
  });
});
