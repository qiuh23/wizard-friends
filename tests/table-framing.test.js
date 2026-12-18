import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { frameTableCamera, projectedAstrolabeBounds, projectedFeltBounds, TABLE_FELT } from '../src/rendering/table-framing.mjs';
import { adaptiveTablePlaySlots, computeTableZones, tableLayoutFits, tablePlaySlots } from '../src/table-layout.js';

test('deeper felt accommodates clock rings on portrait and tablet, keeping tiny layouts readable', () => {
  const aspect = TABLE_FELT.halfWidth / TABLE_FELT.halfDepth;
  assert.ok(aspect > 1.29 && aspect < 1.32);
  for (const [width,height,mode] of [[390,844,'ring'],[768,1024,'ring'],[1024,768,'ring'],
    [1280,720,'ring'],[360,640,'portrait-grid'],[844,390,'strip']]) {
    const camera = new THREE.PerspectiveCamera();
    frameTableCamera(camera,width,height,{compact:mode==='strip'});
    const feltBounds = projectedFeltBounds(camera,width,height);
    const zones = computeTableZones({width,height,feltBounds});
    assert.equal(zones.mode,mode);
    const dial = projectedAstrolabeBounds(camera,width,height);
    for (const count of [3,4,5,6]) {
      const seats = Array.from({length:count},(_,id)=>({id}));
      const layout = mode==='ring' ? tablePlaySlots(zones.stageRect,seats,112,false,[],dial)
        : adaptiveTablePlaySlots(zones.stageRect,seats,[],112);
      assert.ok(layout?.width>=44);
      assert.ok(tableLayoutFits(layout,zones.stageRect,mode==='ring'?[dial]:[]));
      if (mode==='ring') assert.ok(layout.slots.get(0).rect.top>=dial.bottom+8);
    }
  }
});

test('physical table camera preserves angle, circular inlay and useful felt bounds across aspect ratios',()=>{
  for(const [width,height] of [[320,568],[360,640],[390,844],[430,932],[568,320],[667,275],[740,320],[844,390],[932,430],[1440,900]]) {
    const camera=new THREE.PerspectiveCamera(43,width/height,.1,80),compact=width>height&&height<500;
    frameTableCamera(camera,width,height,{compact});
    const forward=camera.getWorldDirection(new THREE.Vector3());
    assert.ok(Math.abs(Math.asin(-forward.y)*180/Math.PI-58)<1e-8);
    const bounds=projectedFeltBounds(camera,width,height);
    assert.ok(bounds.right-bounds.left>width*.48);
    assert.ok(bounds.bottom-bounds.top>Math.min(width*.7,height*.5));
    for(let i=0;i<64;i++) {
      const a=i*Math.PI/32,p=new THREE.Vector3(2.8*Math.cos(a),.36,2.8*Math.sin(a)).project(camera);
      assert.ok(Math.abs(p.x)<1&&Math.abs(p.y)<1,`${width}×${height} inlay clipped`);
    }
    const ray=new THREE.Raycaster(),plane=new THREE.Plane(new THREE.Vector3(0,1,0),-TABLE_FELT.y);
    for(const x of [bounds.left+.01,bounds.right-.01])for(const y of [bounds.top+.01,bounds.bottom-.01]) {
      ray.setFromCamera(new THREE.Vector2(x/width*2-1,1-y/height*2),camera);
      const p=ray.ray.intersectPlane(plane,new THREE.Vector3());
      assert.ok(Math.abs(p.x)<=TABLE_FELT.halfWidth+.001&&Math.abs(p.z)<=TABLE_FELT.halfDepth+.001);
    }
  }
});
