import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTableTelemetry } from '../src/rendering/table-telemetry.mjs';
import { WizardTableAssets } from '../src/rendering/wizard-assets.mjs';
import { readWizardGLB } from './fixtures/wizard-glb.mjs';
import { SpecialFigurines } from '../src/rendering/special-figurines.mjs';
import { adaptiveTablePlaySlots, computeTableZones, tablePlaySlots } from '../src/table-layout.js';
import { TABLE_DEPTH_SCALE, TABLE_FELT, frameTableCamera, projectedFeltBounds } from '../src/rendering/table-framing.mjs';
import { updateTableLayout, positionFeltReadouts } from '../src/table-layout-dom.js';
import { CARD_FACE_Y } from '../src/rendering/card-geometry.mjs';
import { LEADING_CARD_SCALE } from '../src/table-motion.js';
import { homePropBounds } from '../src/rendering/home-table-props.mjs';
import { phaseDuration } from '../src/game.js';

const noop = () => {};
const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, `${a} vs ${b}`);
const bounds = object => new THREE.Box3().setFromObject(object);
const game = (count, phase='play') => ({
  phase, round: 4, cardsPerRound: 4, dealer: 1, turn: 0, completedTricks: 0, trick: [],
  players: Array.from({length:count}, (_,i) => ({ id:'p'+i, bid:null, won:0 })),
  options: { deckMode:'standard', turnSeconds:45 }, turnDeadline: 50000,
});
function telemetry(t) {
  const instance = createTableTelemetry(new THREE.Scene());
  t.after(() => instance.dispose());
  return instance;
}
function releaseCount(object) {
  let n = 0;
  object.addEventListener('dispose', () => n++);
  return () => n;
}

test('three through six channels start at the viewer and follow clockwise play, including a submitted hidden bid', t => {
  const dial = telemetry(t);
  for (const n of [3,4,5,6]) {
    const state = game(n,'bid');
    state.players[2].bidSubmitted = true;
    dial.sync(state,'p1');
    dial.update(0,0,true);
    const channels = dial.channels.filter(c => c.mount.visible);
    assert.equal(channels.length,n);
    let previous = -1;
    for (const {mount,light} of channels) {
      assert.equal(light.name,'seat-rim-channel');
      close(light.geometry.parameters.height,.032);
      const {x,z} = mount.position;
      assert.ok(Math.abs(x)<TABLE_FELT.halfWidth && Math.abs(z)<TABLE_FELT.halfDepth);
      const angle = THREE.MathUtils.euclideanModulo(Math.atan2(-x,z),2*Math.PI);
      assert.ok(angle>previous);
      previous = angle;
    }
    assert.equal(channels[0].light.material.color.getHexString(),'6e5a3b');
    close(channels[0].light.material.opacity,.22);
    assert.equal(channels[1].light.material.color.getHexString(),'66b89a');
    assert.equal(dial.bids.count,0);
    const turn = channels.at(-1).light.material;
    assert.equal(turn.color.getHexString(),'e6c486');
    const opacity = turn.opacity;
    dial.update(600,600);
    assert.notEqual(turn.opacity,opacity);
  }
});

test('a settled trick pulses exactly once, freezes on pause and respects reduced motion', t => {
  const dial = telemetry(t);
  const state = game(4);
  dial.sync(state,'p3');
  const won = {...state,phase:'trickEnd',lastWinner:1,completedTricks:1};
  dial.sync(won,'p3',100);
  dial.update(475,1000);
  const winner = dial.channels[2];
  assert.equal(winner.light.material.color.getHexString(),'e6c486');
  close(winner.light.material.opacity,.90);
  assert.equal(dial.glow.parent,winner.mount);
  assert.equal(dial.glow.visible,true);
  assert.equal(dial.glow.position.y,.356);
  assert.equal(dial.glow.material.blending,THREE.AdditiveBlending);
  dial.sync({...won,lifecycle:{paused:true}},'p3',475);
  assert.equal(dial.update(475,5000),null);
  close(dial.glow.material.uniforms.strength.value,.12);
  dial.sync(won,'p3',475);
  dial.update(850,6000);
  assert.equal(dial.glow.visible,false);
  close(winner.light.material.opacity,.22);
  dial.sync(state,'p3',900);
  dial.sync({...won,phase:'roundEnd'},'p3',900);
  dial.update(1275,7000,true);
  assert.equal(dial.glow.visible,false);
  dial.root.traverse(item => assert.ok(!item.isLight && !item.castShadow));
});

test('needle crosses the ±π seam by the short route and the dial uses phase-specific deadlines', t => {
  const dial = telemetry(t);
  const state = game(3,'deal');
  dial.sync(state,'p0');
  dial.update(0,0);
  const start = dial.channels[1].angle;
  close(dial.pointer.rotation.y,start);
  const uniforms = dial.progress.material.uniforms;
  assert.ok(dial.progress.material.isShaderMaterial);
  for (const phase of ['trump','bid','play']) {
    const next = {...state,phase,turn:2};
    dial.sync(next,'p0');
    if (phase==='trump') {
      dial.update(50,30000);
      assert.ok(dial.pointer.rotation.y < start);
    }
    dial.update(100,40000,true);
    close(dial.pointer.rotation.y,dial.channels[2].angle);
    close(uniforms.progress.value,10000/phaseDuration(next));
    close(uniforms.urgency.value,0);
    dial.update(200,45000,true);
    close(uniforms.urgency.value,.5);
    dial.update(300,51000,true);
    close(uniforms.progress.value,0);
    close(uniforms.urgency.value,1);
    dial.sync({...next,turnDeadline:null,lifecycle:{paused:true,remainingMs:6000}},'p0');
    assert.equal(dial.update(300,60000),null);
    close(uniforms.progress.value,6000/phaseDuration(next));
    close(uniforms.strength.value,.25);
  }
  dial.sync({...state,phase:'play',options:{turnSeconds:0}},'p0');
  assert.equal(dial.update(400,100000,true),null);
  close(uniforms.progress.value,1);
  close(uniforms.strength.value,.25);
  dial.sync({...state,phase:'trickEnd',lastWinner:2},'p0');
  dial.update(500,100000,true);
  close(dial.pointer.rotation.y,dial.channels[2].angle);
});

test('physical bid and trick stacks encode exact public counts and avoid reserved cards', t => {
  const dial = telemetry(t);
  const state = game(3);
  for (const [i,bid] of [2,1,0].entries()) Object.assign(state.players[i],{bid,won:1});
  dial.sync(state,'p0');
  assert.ok(dial.wells.isInstancedMesh && dial.chips.isInstancedMesh && dial.bids.isInstancedMesh);
  assert.deepEqual([dial.wells.count,dial.bids.count,dial.chips.count],[3,3,3]);
  const color = new THREE.Color(), matrix = new THREE.Matrix4();
  for (const [i,hex] of ['c9a96d','6eb896','c97466'].entries()) {
    dial.chips.getColorAt(i,color);
    assert.equal(color.getHexString(),hex);
  }
  const camera = new THREE.PerspectiveCamera(45,1,.1,100);
  camera.position.set(0,10,5);
  camera.lookAt(0,0,0);
  camera.updateMatrixWorld();
  dial.wells.getMatrixAt(0,matrix);
  const point = new THREE.Vector3().setFromMatrixPosition(matrix).project(camera);
  const y = (1-point.y)*500;
  dial.layout(camera,{canvasRect:{left:0,top:0,width:1000,height:1000},
    layout:{slots:new Map([[0,{rect:{left:480,right:520,top:y-25,bottom:y+25}}]])}});
  dial.wells.getMatrixAt(0,matrix);
  const moved = new THREE.Vector3().setFromMatrixPosition(matrix).project(camera);
  assert.ok(Math.abs(moved.x)*500>20 || Math.abs(point.y-moved.y)*500>25);
  const version = dial.chips.instanceMatrix.version;
  for (let i=0;i<100;i++) dial.update(i*16,i*16);
  assert.equal(dial.chips.instanceMatrix.version,version);
});

test('full rows retain one well per seat without projecting stacks into the card slots', t => {
  const dial = telemetry(t), camera = new THREE.PerspectiveCamera();
  const matrix = new THREE.Matrix4(), projection = new THREE.Matrix4();
  for (const [width,height] of [[320,568],[390,844],[640,320],[844,390],[1024,768],[1440,900],[1920,1080]]) {
    frameTableCamera(camera,width,height,{compact:height<=600});
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    const feltBounds = projectedFeltBounds(camera,width,height);
    const {stageRect,landscape} = computeTableZones({width,height,feltBounds});
    for (const count of [3,4,5,6]) {
      const state = game(count);
      for (const p of state.players) Object.assign(p,{bid:6,won:8});
      const layout = (landscape<.5 && width>640 && tablePlaySlots(stageRect,state.players,112))
        || adaptiveTablePlaySlots(stageRect,state.players,[],112);
      assert.ok(layout);
      dial.sync(state,'p0');
      dial.layout(camera,{layout,canvasRect:{left:0,top:0,width,height}});
      assert.equal(dial.wells.count,count);
      for (let i=0; i<count; i++) {
        dial.wells.getMatrixAt(i,matrix);
        const box = new THREE.Box3(new THREE.Vector3(-.216,-.002,-.216),new THREE.Vector3(.216,.228,.216))
          .applyMatrix4(matrix).applyMatrix4(projection);
        for (const {rect} of layout.slots.values()) {
          assert.ok(rect.left >= (1+box.max.x)*width/2 || rect.right <= (1+box.min.x)*width/2 ||
            rect.top >= (1-box.min.y)*height/2 || rect.bottom <= (1-box.max.y)*height/2);
        }
      }
    }
  }
});

const media = {matches:false};
async function tableFixture(t) {
  const ctx = {fillRect:noop, beginPath:noop, moveTo:noop, lineTo:noop, stroke:noop,
    roundRect:noop, fill:noop, createRadialGradient:()=>({addColorStop:noop})};
  const globals = {matchMedia:()=>media, removeEventListener:noop,
    document:{createElement:()=>({getContext:()=>ctx}),removeEventListener:noop}};
  const previous = Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]);
  Object.assign(globalThis,globals);
  const {TableScene} = await import('../src/table-scene.js');
  const table = Object.assign(Object.create(TableScene.prototype), {
    scene:new THREE.Scene(), camera:new THREE.PerspectiveCamera(), textures:new Map(), cards:new Map(),
    observer:{disconnect:noop}, drawFrame:{dispose:noop}, figurines:new SpecialFigurines(),
    environment:{dispose:noop,ensure:noop}, ripples:{dispose:noop,update:noop},
    width:1440,height:900,mode:'game',viewer:'p0',candles:[],flames:[],legacyLights:[],
    host:{isConnected:true,closest:()=>({dataset:{layoutMode:table.width>table.height && table.height<600?'strip':'ring'}})},
    renderer:{render:noop,dispose:noop,shadowMap:{},domElement:{remove:noop,removeEventListener:noop,
      getBoundingClientRect:()=>({left:0,top:0,width:table.width,height:table.height,right:table.width,bottom:table.height})}},
    requestResize:noop, requestDraw:noop, face:()=>null,
  });
  table.buildTable();
  table.buildTrump();
  table.assets = new WizardTableAssets(table,{loader:{loadAsync:url => readWizardGLB(url.split('/').at(-1).slice(0,-4))}});
  table.frameGameTable(table.width,table.height);
  t.after(() => {
    table.dispose();
    media.matches = false;
    for (const [key,value] of previous) {
      if (value) Object.defineProperty(globalThis,key,value);
      else delete globalThis[key];
    }
  });
  return table;
}

test('the carpet, ebony, velvet and lit paper stay separated across a real v6 fade and dispose once', async t => {
  const table = await tableFixture(t);
  const carpet = table.scene.getObjectByName('environment-ground');
  assert.ok(carpet.material.map.isCanvasTexture);
  assert.equal(carpet.geometry.index.count,6);
  assert.equal(carpet.material.roughness,.95);
  assert.ok(table.backdrop.triangleCount<450);
  const [base,trim,felt] = table.tableSurface;
  for (const bed of [base,felt]) assert.deepEqual(bed.scale.toArray(),[1,1,TABLE_DEPTH_SCALE]);
  assert.deepEqual(trim.scale.toArray(),[1,1,1]);
  assert.ok(bounds(carpet).max.y < bounds(base).min.y);
  assert.ok(bounds(base).max.y < bounds(felt).max.y && bounds(felt).max.y < .351);
  for (const [width,height] of [[900,800],[1024,768],[1440,900],[1920,1080]]) {
    const camera = new THREE.PerspectiveCamera();
    frameTableCamera(camera,width,height);
    const crop = bounds(trim).applyMatrix4(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    assert.ok(crop.min.x>=-1 && crop.max.x<=1 && crop.min.y>=-1 && crop.max.y<=1);
  }
  const clasp = trim.getObjectByName('corner-brass-clasp');
  assert.equal(clasp.count,4);
  assert.equal(trim.getObjectByName('corner-ear-wing').count,4);
  assert.equal(trim.children.filter(child=>child.name==='hand-rest-rail').reduce((n,m)=>n+m.count,0),4);
  assert.equal(clasp.material.metalness,.72);
  const wingTop = bounds(trim.getObjectByName('corner-ear-wing')).max.y;
  assert.ok(bounds(clasp).min.y < wingTop && bounds(clasp).max.y > wingTop+.008);
  const releases = [carpet.material.map,base.geometry,clasp,clasp.material,table.cardGeometry.paper,
    table.telemetry.wells,table.telemetry.progress.material,table.telemetry.glow.geometry].map(releaseCount);
  const state = game(4);
  state.trick = [{player:0,card:{id:'b',kind:'number',suit:'blue',rank:4}}];
  table.attach(table.host,state,{deferResize:true});
  assert.equal(await table.assets.load(),true);
  table.animationTime = 500;
  table.updateAssetLighting();
  assert.equal(trim.parent,table.scene);
  assert.equal(base.parent,null);
  assert.equal(felt.parent,null);
  assert.ok(table.tableSurface.includes(trim));
  for (const bed of [table.tableSurface[0],table.tableSurface.at(-1)])
    assert.deepEqual(bed.scale.toArray(),[1,1,TABLE_DEPTH_SCALE]);
  assert.ok(bounds(table.tableSurface[0]).max.y < bounds(clasp).min.y);
  assert.ok(bounds(table.tableSurface.at(-1)).max.y < table.telemetry.progress.position.y);
  assert.ok(table.cards.get('b').userData.target.y > table.telemetry.pointer.position.y);
  assert.equal(table.assets.trickTokenPool.visible,false);
  table.layoutDecorations(table.width,table.height);
  for (const {group} of table.tableProps) close(group.scale.x,group.scale.z);
  table.updateAssetLighting();
  const obstacles = [...table.tableProps.map(p=>p.group), ...table.assets.accents.map(a=>a.wrapper)].map(bounds);
  const dial = table.telemetry, matrix = new THREE.Matrix4();
  for (const n of [3,4,5,6]) {
    dial.sync(game(n),'p0');
    dial.layout(table.camera);
    assert.equal(dial.wells.count,n);
    for (let i=0;i<n;i++) {
      dial.wells.getMatrixAt(i,matrix);
      const stack = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3().setFromMatrixPosition(matrix),
        new THREE.Vector3(.44,1.1,.44));
      for (const obstacle of obstacles) assert.ok(!stack.intersectsBox(obstacle), `${n} players, seat ${i}`);
    }
  }
  const height = bounds(table.deck).max.y;
  table.updateDeck({...state,cardsPerRound:15});
  assert.ok(bounds(table.deck).max.y < height);
  close(bounds(table.deck).min.y,.36);
  assert.ok(table.deckScreenRect().height>0);
  table.dispose();
  assert.deepEqual(releases.map(get=>get()),releases.map(()=>1));
});

test('hero and played faces share paper and PMREM, and same-trick trump changes retire only the sheen',async t=>{
  const table = await tableFixture(t);
  const state = {...game(3),trump:'red',trick:[{player:1,card:{id:'red',kind:'number',suit:'red',rank:2}}]};
  table.attach(table.host,state,{deferResize:true});
  const {userData:data} = table.cards.get('red');
  const environment = table.scene.environment = new THREE.Texture();
  table.updateAssetLighting();
  for (const {material:m} of [data.face,table.trumpFace,table.trumpBackFace]) {
    assert.ok(m.isMeshStandardMaterial && m.toneMapped && !m.fog);
    assert.equal(m.roughnessMap,table.cardGeometry.paper);
    assert.equal(m.envMap,environment);
    assert.deepEqual([m.roughness,m.metalness,m.envMapIntensity,m.emissiveIntensity],[.78,.04,.42,.08]);
    assert.equal(m.emissive.getHexString(),'12100c');
  }
  const released = releaseCount(data.sheen.material);
  assert.equal(data.sheen.material.uniforms.tint.value.getHexString(),'e6c486');
  media.matches = true;
  table.animate(100);
  assert.equal(data.sheen.material.uniforms.still.value,true);
  table.low = true;
  table.animate(150);
  assert.equal(data.sheen.visible,false);
  table.attach(table.host,{...state,trump:'blue'},{deferResize:true});
  assert.equal(data.sheen,null);
  assert.equal(released(),1);
  table.scene.environment = null;
  table.updateAssetLighting();
  environment.dispose();
});

test('strip, smooth and portrait preserve a projected deck, channels and central dial even with no free slot',async t=>{
  const table = await tableFixture(t);
  const state = game(6);
  table.attach(table.host,state,{deferResize:true});
  const before = bounds(table.deck).max.y;
  table.updateDeck({...state,cardsPerRound:10});
  assert.ok(bounds(table.deck).max.y < before);
  for (const low of [false,true]) for (const [width,height] of [[320,568],[390,844],[667,275],[844,390]]) {
    Object.assign(table,{low,width,height,layoutSnapshot:{canvasRect:{left:0,top:0,width,height},
      zones:{stageObstacles:[{left:0,top:0,right:width,bottom:height}]}}});
    table.frameGameTable(width,height);
    table.layoutDecorations(width,height);
    table.telemetry.layout(table.camera,table.layoutSnapshot);
    table.animate(100);
    const rect = table.deckScreenRect();
    assert.ok(table.deck.visible && rect?.width > 5 && rect.height > 7);
    assert.equal(table.telemetry.root.visible,true);
    for (const item of [table.telemetry.pointer,table.telemetry.progress,...table.telemetry.channels.map(c=>c.light)]) {
      assert.ok(item.visible && item.parent.visible);
      const p = item.getWorldPosition(new THREE.Vector3()).project(table.camera);
      assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1);
    }
  }
});

test('desktop trick slots, raised card faces and felt scores clear the projected clock for 3–6 seats', async t => {
  const scene = await tableFixture(t);
  const { width, height, camera, host } = scene;
  const canvas = scene.renderer.domElement;
  const frame = { left:12, top:20, width, height, right:width+12, bottom:height+20 };
  canvas.getBoundingClientRect = () => frame;
  const dial = scene.astrolabeScreenRect();
  scene.mode = 'lobby';
  assert.equal(scene.astrolabeScreenRect(), null);
  scene.mode = 'game';
  const project = point => {
    const p = point.project(camera);
    return { x:frame.left+(1+p.x)*width/2, y:frame.top+(1-p.y)*height/2 };
  };
  for (let i=0;i<360;i++) {
    const angle = i*Math.PI/180;
    const {x,y} = project(new THREE.Vector3(.68*Math.cos(angle),.358,.68*Math.sin(angle)));
    assert.ok(x>=dial.left && x<=dial.right && y>=dial.top && y<=dial.bottom);
  }
  const clear = (a,b,gap=0) => a.left>=b.right+gap || a.right<=b.left-gap || a.top>=b.bottom+gap || a.bottom<=b.top-gap;
  const node = (box, dataset={}) => {
    const props = new Map();
    return { dataset, getBoundingClientRect:()=>box, classList:{contains:()=>false}, querySelector:()=>null,
      style:{getPropertyValue:key=>props.get(key),setProperty:(key,value)=>props.set(key,value)} };
  };
  for (const [key,value] of Object.entries({window:{innerWidth:width,innerHeight:height},getComputedStyle:()=>({})})) {
    const before = Object.getOwnPropertyDescriptor(globalThis,key);
    globalThis[key] = value;
    t.after(() => before ? Object.defineProperty(globalThis,key,before) : delete globalThis[key]);
  }
  assert.ok(await scene.assets.load());
  scene.layoutDecorations(width,height);
  scene.updateAssetLighting();
  const candles = scene.candles.map(group => homePropBounds(group,camera,width,height));
  const table = node(frame), played = node(), header = node({left:560,top:30,width:310,height:48});
  host.closest = () => table;
  host.querySelector = selector => selector === 'canvas' ? canvas : null;
  table.querySelector = selector => selector === '.scene-host' ? host : null;
  document.body = node(frame);
  document.querySelector = selector => ({'.table':table,'.played-cards':played,'.north-badge':header})[selector];
  for (const count of [3,4,5,6]) {
    const state = scene.state = game(count);
    const opponents = state.players.slice(1).map(({id})=>node({left:0,top:0,width:132,height:27},{player:id}));
    const cards = state.players.map(({id})=>node(null,{player:id,cardId:id}));
    const badges = state.players.map((_,seat)=>node(null,{seat}));
    document.querySelectorAll = selector => selector === '.opponents [data-player]' ? opponents : [];
    table.querySelectorAll = selector => selector === '.played' ? cards : selector === '.felt-seat-telemetry' ? badges : [];
    scene.cards = new Map(state.players.map(({id},player)=>{
      const group = new THREE.Group();
      group.userData = {player,target:new THREE.Vector3()};
      return [id,group];
    }));
    updateTableLayout({state,me:'p0',tableMotion:{setEmphasisScale:noop},
      feltBounds:(w,h)=>scene.feltScreenBounds(w,h),centerKeepOut:rect=>scene.astrolabeScreenRect(rect),
      onLayoutSnapshot:snapshot=>scene.setLayoutSnapshot(snapshot)});
    const snapshot = scene.layoutSnapshot;
    const slots = [...snapshot.layout.slots.values()];
    assert.equal(slots.length,count);
    assert.ok(snapshot.layout.width>=90);
    assert.ok(slots[0].rect.top>=dial.bottom+8);
    if (count===3) {
      assert.ok(slots[1].x<slots[0].x && slots[2].x>slots[0].x);
      assert.ok(slots.slice(1).every(s=>s.rect.bottom<=dial.top-8));
    } else if (count===4) {
      assert.ok(slots[1].rect.right<=dial.left-8 && slots[3].rect.left>=dial.right+8);
      assert.equal(slots[1].y,(dial.bottom+dial.top)/2);
      assert.equal(slots[3].y,slots[1].y);
      assert.ok(slots[2].rect.bottom<=dial.top-8);
      close(snapshot.seats.get('p2').x,slots[2].x);
    } else {
      assert.equal(slots.filter(s=>s.rect.top>=dial.bottom+8).length,3);
      assert.equal(slots.filter(s=>s.rect.bottom<=dial.top-8).length,count-3);
    }
    const occupied = [dial,...slots.map(s=>s.rect)];
    for (const {rect} of snapshot.seats.values()) {
      for (const c of candles) assert.ok(clear(rect,{left:c.left+frame.left,right:c.right+frame.left,
        top:c.top+frame.top,bottom:c.bottom+frame.top},4));
      occupied.push(rect);
    }
    for (const [i,slot] of slots.entries()) {
      assert.ok(clear(slot.rect,dial,8));
      for (const other of slots.slice(i+1)) assert.ok(clear(slot.rect,other.rect,4));
    }
    scene.alignCardSeats();
    for (const {userData:data} of scene.cards.values()) {
      const points = [];
      for (const x of [-.55,.55]) for (const z of [-.83,.83]) {
        const corner = new THREE.Vector3(x,CARD_FACE_Y,z).applyAxisAngle(new THREE.Vector3(0,1,0),data.rotation)
          .multiply(data.baseScale).multiplyScalar(LEADING_CARD_SCALE).add(data.target);
        corner.y += .008;
        points.push(project(corner));
      }
      const xs = points.map(p=>p.x), ys = points.map(p=>p.y);
      assert.ok(clear({left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)},dial));
    }
    positionFeltReadouts(snapshot,scene.deckScreenRect());
    for (const badge of badges) {
      assert.equal(badge.dataset.positioned,'true',count+' seats, badge '+badge.dataset.seat);
      const x = frame.left+parseFloat(badge.style.getPropertyValue('--felt-x'));
      const y = frame.top+parseFloat(badge.style.getPropertyValue('--felt-y'));
      const box = {left:x-40,right:x+40,top:y-19,bottom:y+14};
      assert.ok(occupied.every(other=>clear(box,other,4)));
      occupied.push(box);
    }
  }
  scene.cards.clear();
});
