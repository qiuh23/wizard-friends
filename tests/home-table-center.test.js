import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { OBB } from 'three/addons/math/OBB.js';
import { frameHomeCamera, orbitHomeCamera, frameTableCamera } from '../src/rendering/table-framing.mjs';
import { homePropBounds } from '../src/rendering/home-table-props.mjs';
import { createTableTelemetry } from '../src/rendering/table-telemetry.mjs';
import { SpecialFigurines } from '../src/rendering/special-figurines.mjs';

const motion = {matches:false};
const noop = () => {};
globalThis.matchMedia = () => motion;
globalThis.document = {hidden:false, body:{classList:{add:noop}}};
const {TableScene} = await import('../src/table-scene.js');
const sizes = [[1440,900],[1416,610],[390,844],[366,530],[360,640],[336,344],
  [844,390],[384,314],[320,568],[296,258],[296,148],[248,235],[280,280],[240,950],[1600,240]];

function fixture(width, height) {
  const events = new Map(), captures = new Set();
  const host = {isConnected:true, closest:()=>null, append:noop,
    getBoundingClientRect:()=>({width,height,left:10,top:20}),
    classList:{add:noop,remove:noop}, events, captures,
    addEventListener:(key,fn)=>events.set(key,fn), removeEventListener:key=>events.delete(key),
    hasPointerCapture:id=>captures.has(id),setPointerCapture:id=>captures.add(id),releasePointerCapture:id=>captures.delete(id)};
  const scene = new THREE.Scene();
  const table = Object.assign(Object.create(TableScene.prototype), {
    mode:'hero', camera:new THREE.PerspectiveCamera(43,1,.1,80), scene,
    telemetry:createTableTelemetry(scene), observer:{observe:noop,disconnect:noop}, cards:new Map(),
    tableProps:[], tableSurface:[], tableInlay:new THREE.Group(), surround:new THREE.Group(),
    dust:new THREE.Group(), orb:new THREE.Group(), flames:[], candles:[], figurines:new SpecialFigurines(),
    book:new THREE.Group(), deck:new THREE.Group(), coins:new THREE.Group(), orbStand:new THREE.Group(),
    trumpRingMaterial:new THREE.MeshBasicMaterial(), contactShadowTexture:new THREE.Texture(),
    renderer:{domElement:{getBoundingClientRect:host.getBoundingClientRect},setDrawingBufferSize:noop,render:noop},
    face:()=>new THREE.Texture(),
  });
  table.candles = Array.from({length:4},()=>new THREE.Group());
  table.buildTrump();
  table.attach(host,null);
  return table;
}

test('the showcase has exactly three lit faces, tilted toward +Z, with satin and grounded shadows', () => {
  const table = fixture(1416,610);
  const environment = table.scene.environment = new THREE.Texture();
  table.animate(10);
  assert.equal(table.tableInlay.visible,true);
  assert.equal(table.trump.visible,false);
  assert.equal(table.dust.visible,false);
  assert.equal(table.heroRuneGlow.visible,false);
  assert.deepEqual([...table.cards.keys()],['hero-jester','hero-wizard','hero-trump']);
  for (const [id,group] of table.cards) {
    const {face,edge,sheen,shadow,card} = group.userData;
    assert.equal(sheen.material.name,id.slice(5));
    if (id === 'hero-trump') assert.deepEqual([card.kind,card.suit,card.rank],['number','blue',13]);
    else assert.equal(card.kind,id.slice(5));
    for (const mesh of [edge,face]) {
      assert.ok(mesh.material.isMeshStandardMaterial);
      assert.equal(mesh.material.envMap,environment);
    }
    const normal = face.getWorldDirection(new THREE.Vector3());
    assert.ok(normal.y > .95 && normal.z > .23);
    assert.ok(group.localToWorld(new THREE.Vector3(0,0,-.83)).y > group.position.y);
    assert.ok(shadow.visible && shadow.position.y > .35 && shadow.material.map === table.contactShadowTexture);
    assert.equal(sheen.material.uniforms.still.value,false);
    assert.equal(sheen.visible,true);
  }
  const wizard = table.cards.get('hero-wizard');
  table.animate(100);
  assert.notEqual(wizard.position.y,wizard.userData.target.y);
  table.low = true;
  table.animate(200);
  assert.equal(wizard.userData.sheen.visible,false);
});

test('all fan meshes clear the felt, the dial and the canvas at hover and orbit limits', () => {
  const table = fixture(1440,900);
  const {camera, cards, telemetry} = table;
  for (const [width,height] of sizes) {
    const pose = frameHomeCamera(camera,width,height);
    for (const yaw of [0,-.354,.354]) for (const pitch of [0,-.126,.156]) {
      orbitHomeCamera(camera,pose,yaw,pitch);
      const dial = homePropBounds(telemetry.root,camera,width,height);
      for (const hover of [-.018,.018]) {
        const fan = Array.from(cards.values(),group=>{
          group.position.y = group.userData.target.y + hover;
          return homePropBounds(group,camera,width,height);
        });
        for (const b of [dial,...fan]) {
          assert.ok(b.left>width*.025 && b.right<width*.975 && b.top>height*.025 && b.bottom<height*.975,
            JSON.stringify({width,height,yaw,pitch,b}));
        }
        for (const card of fan) {
          assert.ok(card.worldBottom > .36);
          assert.ok(card.right < width - 78 || card.bottom < height - 56, 'stage toggle covers card');
        }
        if (!yaw && !pitch) {
          assert.ok(dial.bottom < fan[1].top, JSON.stringify({width,height,dial,fan}));
          if (width <= height && height >= 300) assert.ok((fan[2].right-fan[0].left)/width > .55);
        }
      }
    }
  }
});

test('the Wizard clears both outer cards even at opposite hover extremes', () => {
  const {cards} = fixture(366,530);
  const volumes = Array.from(cards.values(), group => {
    group.position.y += group.userData.player === 1 ? -.018 : .018;
    group.updateWorldMatrix(true,true);
    const {edge} = group.userData;
    edge.geometry.computeBoundingBox();
    return new OBB().fromBox3(edge.geometry.boundingBox).applyMatrix4(edge.matrixWorld);
  });
  assert.ok(!volumes[1].intersectsOBB(volumes[0]) && !volumes[1].intersectsOBB(volumes[2]));
});

test('showcase clock sweeps once per 72 seconds and restores all game channels on exit', () => {
  const t = createTableTelemetry(new THREE.Scene());
  const state = {phase:'play',players:[{id:1},{id:2},{id:3}],turn:1,options:{}};
  t.sync(state,1);
  t.syncShowcase(true);
  const visible = [];
  t.root.traverseVisible(o=>{if (o.isMesh) visible.push(o.name);});
  assert.deepEqual(visible,['astrolabe-recess','astrolabe-bezel','astrolabe-inner','center-turn-pointer','astrolabe-pivot']);
  assert.equal(t.update(18000,0),33);
  assert.ok(Math.abs(t.pointer.rotation.y - Math.PI/2) < 1e-10);
  assert.equal(t.update(36000,0,false,false,true),null);
  assert.ok(Math.abs(t.pointer.rotation.y - Math.PI/2) < 1e-10);
  assert.equal(t.update(72000,0,true),null);
  assert.equal(t.pointer.rotation.y,-.42);
  t.sync(state,1);
  assert.deepEqual(t.root.position.toArray(),[0,0,0]);
  assert.deepEqual(t.root.scale.toArray(),[1,1,1]);
  assert.equal(t.channels.filter(c=>c.mount.visible).length,3);
  for (const obj of [t.wells,t.collars,t.studs,t.bids,t.chips,t.progress]) assert.ok(obj.visible);
});

test('host-local orbit clamps, holds for 1.4s, eases for 2.2s and releases capture on freeze', () => {
  const table = fixture(1416,610);
  const {homeOrbit:orbit,host,camera,homePose:pose} = table;
  const emit = (key,props) => host.events.get(key)({pointerId:1,pointerType:'mouse',target:{},button:0,clientX:100,clientY:100,...props});
  emit('pointerdown',{target:{closest:()=>true}});
  assert.equal(orbit.drag,null);
  emit('pointermove',{clientX:1426,clientY:20});
  orbit.update(camera,pose,6500,false);
  assert.ok(Math.abs(Math.atan2(camera.position.x,camera.position.z-pose.target.z)-.054)<1e-6);
  emit('pointerdown');
  emit('pointermove',{clientX:3000,clientY:-800});
  assert.deepEqual([orbit.yaw,orbit.pitch],[-.30,-.10]);
  emit('pointermove',{clientX:-3000,clientY:800});
  emit('pointerup');
  orbit.update(camera,pose,7900,false);
  assert.deepEqual([orbit.yaw,orbit.pitch],[.30,.13]);
  orbit.update(camera,pose,9000,false);
  assert.deepEqual([orbit.yaw,orbit.pitch],[.15,.065]);
  orbit.update(camera,pose,10100,false);
  assert.deepEqual([orbit.yaw,orbit.pitch],[0,0]);
  emit('pointerdown');
  table.setHomeOverlayOpen(true);
  assert.equal(orbit.drag,null);
  assert.equal(host.captures.size,0);
  table.setHomeOverlayOpen(false);
  table.attach({...host},{phase:'lobby',trick:[]});
  assert.equal(host.events.size,0);
});

test('reduced motion sleeps at the canonical pose, suppresses gestures and skips glide', t => {
  const table = fixture(366,530);
  const canonical = table.camera.matrixWorld.clone();
  motion.matches = true;
  t.after(()=>{motion.matches=false;});
  table.host.events.get('pointerdown')({button:0,target:{},pointerId:1});
  assert.equal(table.homeOrbit.drag,null);
  for (const time of [1000,5000,10000]) {
    assert.equal(table.animate(time),null);
    assert.deepEqual(table.camera.matrixWorld,canonical);
    for (const group of table.cards.values()) {
      assert.equal(group.userData.sheen.material.uniforms.still.value,true);
      assert.deepEqual(group.position,group.userData.target);
    }
  }
  table.attach({...table.host},{phase:'lobby',trick:[]});
  assert.equal(table.glide,null);
});

test('glides use a render-only camera and never move the final lobby/game projections', () => {
  for (const direct of [true,false]) {
    const table = fixture(1440,900);
    table.animate(100);
    let start = 200;
    for (const phase of direct ? ['play'] : ['lobby','play']) {
      const from = table.camera.clone();
      const state = {phase,trick:[],round:1,completedTricks:0,players:[{id:1},{id:2},{id:3}],options:{}};
      const host = {...table.host};
      if (phase === 'play') {
        state.trick.push({player:0,card:{id:'played',kind:'number',suit:'blue',rank:4}});
        const surface = {dataset:{layoutMode:'ring'}};
        host.closest = () => surface;
        const canvas = table.renderer.domElement;
        table.setLayoutSnapshot({table:surface, host, canvas, canvasRect:canvas.getBoundingClientRect(),
          trickPlayers:new Map([['played',1]]),
          cards:new Map([['played',{x:730,y:650,width:96,angle:0,offsets:[0,0,0,0]}]])});
      }
      table.attach(host,state);
      assert.ok(table.glide);
      const target = table.camera.clone();
      if (phase === 'play') {
        const expected = new THREE.PerspectiveCamera(43,1,.1,80);
        frameTableCamera(expected,1440,900);
        assert.deepEqual(target.matrixWorld,expected.matrixWorld);
        assert.equal(table.tableInlay.visible,false);
      } else assert.deepEqual(target.position.toArray(),[0,7.3,10.2]);
      const seat = table.cards.get('played')?.userData;
      const anchor = seat?.target.clone();
      if (phase === 'play') assert.ok(seat?.baseScale, 'seat was aligned using the layout snapshot');
      const dial = table.astrolabeScreenRect();
      const felt = table.feltScreenBounds();
      const channel = table.telemetry.channels[0].mount.position.clone();
      assert.equal(table.animate(start),0);
      assert.deepEqual(table.glide.view.position,from.position);
      assert.equal(table.glide.view.fov,from.fov);
      assert.equal(table.animate(start+210),0);
      assert.ok(table.glide.view.position.distanceTo(from.position.clone().lerp(target.position,.875)) < 1e-8);
      table.cardLayoutKey = null; // Force a fresh ray/plane intersection halfway through the glide.
      table.resize();
      assert.deepEqual(seat?.target,anchor);
      assert.deepEqual(table.camera.matrixWorld,target.matrixWorld);
      assert.deepEqual(table.astrolabeScreenRect(),dial);
      assert.deepEqual(table.feltScreenBounds(),felt);
      assert.deepEqual(table.telemetry.channels[0].mount.position,channel);
      assert.equal(table.animate(start+420),null);
      assert.equal(table.glide,null);
      assert.equal(table.renderCamera(start+500),table.camera);
      start+=500;
    }
  }
});
