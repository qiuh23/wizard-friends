import test from 'node:test';
import assert from 'node:assert/strict';
import { GRAPHICS_TIERS, GRAPHICS_TIER_KEY, GRAPHICS_PREFERENCE_KEY, readGraphicsTier, saveGraphicsTier,
  nextGraphicsTier, readLowGraphics, saveLowGraphics, SlowFrameAdviser, QualityHintOnce, QUALITY_HINT_SEEN_KEY } from '../src/graphics-quality.js';
import { GraphicsQualityHint, qualityHintPosition } from '../src/graphics-quality-hint.js';
import * as THREE from 'three';
import { FrameScheduler } from '../src/frame-scheduler.js';
const storage = () => { const data = new Map(); return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) }; };
const blocked = { getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); } };

test('fresh phone/desktop defaults high, only explicit true stays low, persistence failure is harmless', () => {
  for (const raw of [null, 'false', '', 'automatic', 'true']) {
    const store = storage(); if (raw !== null) store.setItem('wizard-low-graphics', raw);
    assert.equal(readLowGraphics(store), raw === 'true');
    assert.equal(store.data.size, raw === null ? 0 : 1, 'reading never creates an automatic choice');
    saveLowGraphics(true, store); assert.equal(readLowGraphics(store), true);
    saveLowGraphics(false, store); assert.equal(readLowGraphics(store), false);
  }
  assert.equal(readLowGraphics(blocked), false); assert.doesNotThrow(() => saveLowGraphics(true, blocked));
});
test('three tiers cycle, migrate legacy choices without writes and tolerate blocked storage', () => {
  assert.deepEqual(GRAPHICS_TIERS, ['standard-3d', 'smooth-3d', 'pure-2d']);
  assert.equal(GRAPHICS_TIER_KEY, 'wizard-graphics-tier');
  const store = storage();
  assert.equal(readGraphicsTier(store), 'standard-3d');
  store.setItem(GRAPHICS_PREFERENCE_KEY, 'true');
  assert.equal(readGraphicsTier(store), 'smooth-3d');
  assert.equal(store.data.size, 1);
  for (const tier of ['pure-2d', ...GRAPHICS_TIERS]) {
    assert.equal(nextGraphicsTier(readGraphicsTier(store)), tier);
    saveGraphicsTier(tier, store);
    assert.equal(readGraphicsTier(store), tier);
    assert.equal(store.getItem(GRAPHICS_TIER_KEY), tier);
    assert.equal(store.getItem(GRAPHICS_PREFERENCE_KEY), String(tier !== 'standard-3d'));
    assert.equal(readLowGraphics(store), tier !== 'standard-3d', 'pure 2D remembers the previous smooth setting');
    assert.doesNotThrow(() => saveGraphicsTier(tier, blocked));
  }
  saveLowGraphics(false, store);
  assert.equal(readGraphicsTier(store), 'standard-3d');
  saveLowGraphics(true, store);
  assert.equal(readGraphicsTier(store), 'smooth-3d');
  assert.equal(readGraphicsTier(blocked), 'standard-3d');
  assert.equal(nextGraphicsTier('invalid'), 'standard-3d');
});

function stream(adviser, { time = 6000, delta = 100, delay = 33, count = 60, eligible = true } = {}) {
  let advised = 0;
  for (let i = 0; i < count; i++, time += delta) if (adviser.sample(time, delay, eligible)) advised++;
  return { time, advised };
}
test('sustained genuinely missed cadence advises without changing settings', () => {
  const adviser = new SlowFrameAdviser();
  assert.equal(stream(adviser, { count: 50 }).advised, 0, 'two complete windows required');
  assert.equal(adviser.sample(11000, 33, true), true);
  assert.equal(readLowGraphics(storage()), false);
});
test('standard telemetry cadence distinguishes the 66 ms pulse from sustained stalls', () => {
  assert.equal(stream(new SlowFrameAdviser(), {delta:70, delay:66, count:200}).advised, 0);
  assert.ok(stream(new SlowFrameAdviser(), {delta:190, delay:66, count:60}).advised > 0);
});
test('intentional 20/30 Hz and normal 30/60 Hz card motion never trigger', () => {
  for (const [delta, delay] of [[50,50],[50,33],[33.4,33],[33.4,0],[16.7,0]]) {
    assert.equal(stream(new SlowFrameAdviser(), { delta, delay, count: 1800 }).advised, 0);
  }
});
test('initial load, idle work, lost focus, hidden/paused/low/fallback and long gaps are not samples', () => {
  assert.equal(stream(new SlowFrameAdviser(), { time: 0, count: 50 }).advised, 0);
  for (const options of [{eligible:false},{delay:null},{delay:4000},{delta:1001}]) {
    assert.equal(stream(new SlowFrameAdviser(), { ...options, count: 200 }).advised, 0);
  }
  const adviser = new SlowFrameAdviser(); stream(adviser,{count:30});
  adviser.reset(9000,2000);
  assert.equal(stream(adviser,{time:9000,count:45}).advised,0,'resize/focus drops old bad windows and gives grace');
});
test('a healthy window breaks intermittent stalls; one hitch cannot trip it', () => {
  const adviser = new SlowFrameAdviser();
  let run = stream(adviser,{count:27});
  run = stream(adviser,{time:run.time,delta:33.4,count:160}); assert.equal(run.advised,0);
  assert.equal(stream(adviser,{time:run.time,count:27}).advised,0);
});
test('actual shared FrameScheduler replay accounts for its deliberate timers and detects sustained late frames', () => {
  for (const step of [1000/60,1000/30,1000/20,100]) {
    let now=0, frame, timer, detections=0, draws=0;
    const adviser = new SlowFrameAdviser();
    const scheduler = new FrameScheduler({now:()=>now,requestFrame:cb=>{frame=cb;return 1;},cancelFrame:()=>{frame=null;},
      setTimer:(cb,delay)=>{timer={cb,at:now+delay};return 1;},clearTimer:()=>{timer=null;}});
    const client=scheduler.add(time=>{
      draws++;
      // Ambient 33ms switches to unthrottled card motion and back, like TableScene.
      const delay=now%2000<400?0:33;
      if(adviser.sample(time,delay,true))detections++;
      return delay;
    });
    client.request();
    for(let i=0;i<Math.ceil(18000/step);i++) {
      now+=step;
      if(timer&&timer.at<=now){const t=timer;timer=null;t.cb();}
      if(frame){const cb=frame;frame=null;cb(now);}
    }
    assert.ok(draws>0); assert.equal(detections>0,step===100);
    client.cancel(); assert.equal(frame,null); assert.equal(timer,null);
  }
});
test('shown flag survives new controllers, refresh and reconnect; blocked storage falls back to current page once', () => {
  const store=storage(), first=new QualityHintOnce(store);
  assert.equal(first.available(),true); assert.equal(store.getItem(QUALITY_HINT_SEEN_KEY),null);
  first.shown(); assert.equal(first.available(),false); assert.equal(new QualityHintOnce(store).available(),false);
  const fallback=new QualityHintOnce(blocked); assert.equal(fallback.available(),true); fallback.shown(); assert.equal(fallback.available(),false);
});
test('position avoids cards/controls and defers when no safe visible slot exists', () => {
  const viewport={right:390,bottom:844};
  const obstacles=[{left:0,right:390,top:0,bottom:130},{left:0,right:390,top:500,bottom:844}];
  const pos=qualityHintPosition(280,76,viewport,obstacles); assert.ok(pos);
  assert.ok(pos.y>=140&&pos.y+76<=490);
  assert.equal(qualityHintPosition(280,76,viewport,[{left:0,right:390,top:0,bottom:844}]),null);
  assert.equal(qualityHintPosition(400,76,viewport,[]),null);
});
function fakeDOM() {
  const nodes=[];
  const doc={documentElement:{clientWidth:390,clientHeight:844},body:{append:node=>nodes.push(node)},querySelectorAll:()=>[],
    createElement:()=>{const buttons=new Map();return {style:{},setAttribute(){},getBoundingClientRect:()=>({width:280,height:76}),
      querySelector:key=>{if(!buttons.has(key))buttons.set(key,{});return buttons.get(key);},remove(){this.removed=true;}};}};
  return {doc,nodes};
}
test('real hint controller: explicit lower only, keep/close/timeout ignore, repeated clicks, no space and navigation', () => {
  for(const action of ['lower','keep','close','timeout','navigation']) {
    const {doc}=fakeDOM(), store=storage();let lower=0,timer,allowed=true;
    const hint=new GraphicsQualityHint({document:doc,once:new QualityHintOnce(store),canShow:()=>allowed,lower:()=>lower++,setTimer:cb=>{timer=cb;return 1;},clearTimer(){}});
    assert.equal(hint.suggest(0),true); const node=hint.node;
    assert.equal(store.getItem(QUALITY_HINT_SEEN_KEY),'true'); assert.equal(lower,0);
    if(action==='timeout')timer();else if(action==='navigation'){allowed=false;hint.refresh();}
    else { const button=node.querySelector(`[data-quality-${action}]`);button.onclick();button.onclick(); }
    assert.equal(lower,action==='lower'?1:0);assert.equal(hint.node,null);
    assert.equal(hint.suggest(20000),false);assert.equal(new QualityHintOnce(store).available(),false);
  }
  const {doc}=fakeDOM(),store=storage();doc.documentElement.clientHeight=60;
  const hint=new GraphicsQualityHint({document:doc,once:new QualityHintOnce(store),canShow:()=>true});
  assert.equal(hint.suggest(0),false);assert.equal(store.getItem(QUALITY_HINT_SEEN_KEY),null);
});

test('TableScene setter is the only quality transition, persists across scenes and tolerates denied storage', async t => {
  const originalMedia=globalThis.matchMedia,originalStorage=globalThis.localStorage;
  globalThis.matchMedia=()=>({matches:false});globalThis.localStorage=storage();
  t.after(()=>{if(originalMedia)globalThis.matchMedia=originalMedia;else delete globalThis.matchMedia;
    if(originalStorage)globalThis.localStorage=originalStorage;else delete globalThis.localStorage;});
  const {TableScene}=await import('../src/table-scene.js');
  let layouts=0,lighting=0;const material={};
  const texture=new THREE.Texture();
  const scene={low:readLowGraphics(),phoneQuality:true,maximumAnisotropy:16,textures:new Map([['face',texture]]),renderer:{shadowMap:{enabled:false}},scene:{traverse:cb=>cb({material})},
    environment:{setLow:t.mock.fn()},resize(){layouts++;},updateAssetLighting(){lighting++;},qualityAdviser:new SlowFrameAdviser()};
  assert.equal(scene.low,false);
  for(const low of [true,false,true]) {
    TableScene.prototype.setLow.call(scene,low);assert.equal(scene.low,low);assert.equal(readLowGraphics(),low);
    assert.equal(scene.renderer.shadowMap.enabled,false);assert.equal(material.needsUpdate,true);
    assert.equal(texture.anisotropy,low?4:8);
  }
  assert.equal(layouts,3);assert.equal(lighting,3);
  assert.deepEqual(scene.environment.setLow.mock.calls.map(call=>call.arguments[0]),[true,false,true]);
  globalThis.localStorage=blocked;
  assert.doesNotThrow(()=>TableScene.prototype.setLow.call(scene,false));assert.equal(scene.low,false);
});

test('actual TableScene sleeps at rest and paces active card motion by quality', async t => {
  const originalMedia=globalThis.matchMedia,originalDoc=globalThis.document;
  const media={matches:false};globalThis.matchMedia=()=>media;globalThis.document={hidden:false};
  t.after(()=>{if(originalMedia)globalThis.matchMedia=originalMedia;else delete globalThis.matchMedia;
    if(originalDoc)globalThis.document=originalDoc;else delete globalThis.document;});
  const {TableScene}=await import('../src/table-scene.js?quality-cadence');
  const {TableMotion}=await import('../src/table-motion.js');
  let now=0;const motion=new TableMotion(()=>now);
  const state={phase:'play',round:1,completedTricks:0,trick:[],events:[]};
  motion.sync(state,{serverNow:0});
  let renders=0;const scene={renderCamera:TableScene.prototype.renderCamera,host:{isConnected:true},mode:'game',motion,assetLighting:{},low:false,paused:false,
    dust:new THREE.Object3D(),orb:{rotation:{}},trump:{visible:false},cards:new Map(),drawCards(){},updateAssetLighting(){},
    renderer:{render(){renders++;}}};
  assert.equal(TableScene.prototype.animate.call(scene,now),null);
  state.trick.push({card:{id:'red-1'},player:0});
  state.events.push({type:'play',round:1,card:{id:'red-1'},time:0});motion.sync(state,{serverNow:0});
  now=50;assert.equal(TableScene.prototype.animate.call(scene,now),0);
  scene.low=true;assert.equal(TableScene.prototype.animate.call(scene,now),33);
  now=2000;assert.equal(TableScene.prototype.animate.call(scene,now),null);
  scene.paused=true;assert.equal(TableScene.prototype.animate.call(scene,now),null);
  scene.paused=false;media.matches=true;assert.equal(TableScene.prototype.animate.call(scene,now),null);
  globalThis.document.hidden=true;const before=renders;assert.equal(TableScene.prototype.animate.call(scene,now),null);assert.equal(renders,before);
});

test('default browser timers never receive the hint object as their native receiver', t => {
  const originalSet=globalThis.setTimeout,originalClear=globalThis.clearTimeout;
  let callback,cleared=false;
  globalThis.setTimeout=function(fn,delay) { assert.ok(!(this instanceof GraphicsQualityHint),'native timers reject a custom receiver'); assert.equal(delay,12000); callback=fn; return 23; };
  globalThis.clearTimeout=function(id) { assert.ok(!(this instanceof GraphicsQualityHint),'native clearTimeout rejects a custom receiver'); if(id===23)cleared=true; };
  t.after(()=>{globalThis.setTimeout=originalSet;globalThis.clearTimeout=originalClear;});
  const {doc}=fakeDOM();
  const hint=new GraphicsQualityHint({document:doc,once:new QualityHintOnce(storage()),canShow:()=>true});
  assert.equal(hint.suggest(0),true);callback();assert.equal(hint.node,null);assert.equal(cleared,true);
});

test('a game overlay suppresses even active frames and wakes as soon as it closes', async t => {
  const previous = globalThis.document;
  globalThis.document = { hidden: false };
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  const { TableScene } = await import('../src/table-scene.js');
  let animating = false, activeAura = false;
  const render = t.mock.fn(), request = t.mock.fn();
  const table = Object.assign(Object.create(TableScene.prototype), {
    host: { isConnected: true }, mode: 'game', low: false, renderedScene: true,
    motion: { snapshot: () => ({ animating }) },
    figurines: { update() {}, get hasActiveAuras() { return activeAura; } },
    assetLighting: {}, dust: new THREE.Object3D(), orb: { rotation: {} }, trump: { visible: false },
    cards: new Map(), drawCards() {}, updateAssetLighting() {},
    renderer: { render }, drawFrame: { request },
  });
  table.setGameOverlayOpen(true);
  assert.equal(table.animate(1000), null);
  assert.equal(render.mock.callCount(), 0);
  table.requestDraw();
  assert.equal(table.animate(1016), null);
  animating = true;
  activeAura = true;
  assert.equal(table.animate(1032), null);
  assert.equal(render.mock.callCount(), 0);
  assert.equal(request.mock.callCount(), 0);
  table.setGameOverlayOpen(false);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(table.animate(1100), 0);
  animating = activeAura = false;
  assert.equal(table.animate(1200), null);
  assert.equal(render.mock.callCount(), 2);
});
