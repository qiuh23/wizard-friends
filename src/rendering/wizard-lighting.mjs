import { createCrystalOrb } from './wizard-orb.mjs';
import { createTableWarmth } from './wizard-warmth.mjs';

/** V4 lighting adapter. No global RAF. Call update AFTER existing layoutDecorations().
 * Inject the same THREE namespace as the application; no bundled Three dependency.
 * Pass candles in original source order: left115, right085, left070, right135.
 */
export const LIGHT_PROFILES = Object.freeze({
  hero:    { hemisphere:.36, fill:.24, rim:.18, candle:18, range:7, count:4, exposure:1.20 },
  desktop: { hemisphere:.25, fill:.20, rim:.10, candle:12, range:6.5, count:4, exposure:1.25 },
  portrait:{ hemisphere:.40, fill:.28, rim:.14, candle:10.5, range:5.8, count:4, exposure:1.25 },
  compact: { hemisphere:.44, fill:.32, rim:.14, candle:11, range:5.8, count:4, exposure:1.25 },
});
export function chooseProfile({mode='game',width=1000,height=700,compact=false}={}) {
  return mode==='hero' ? 'hero' : compact ? 'compact' : height>width ? 'portrait' : 'desktop';
}
export function createWizardLighting({THREE,scene,renderer,candles,orb=null,crystalEffect=null,lantern=null,camera=null,legacyLights=[],shadows=false}) {
  if(!Array.isArray(candles)||candles.length!==4) throw new Error('Expected four candle records in original source order');
  if(candles.some(c=>!c.wrapper||!c.visualRoot?.parent||!c.flame)) throw new Error('Attach all four visual roots and resolve flame nodes before creating lighting');
  if(scene.getObjectByName?.('WizardLightingV4')) throw new Error('Dispose the existing WizardLightingV4 before creating another');
  // Caller supplies exact legacy lights; never delete arbitrary application lights.
  const previousExposure=renderer.toneMappingExposure;
  const prior=legacyLights.map(light=>({light,visible:light.visible}));
  prior.forEach(({light})=>{light.visible=false;});
  const group=new THREE.Group();group.name='WizardLightingV4';scene.add(group);
  const hemisphere=new THREE.HemisphereLight('#acbfd5','#2c2017',0);group.add(hemisphere);
  // A bounded overhead lamp cone gives the left/centre felt readable texture
  // without raising global ambient light or bleaching the cool crystal accent.
  const fill=new THREE.SpotLight('#ffe0ae',0,24,Math.PI/3,.85,2);
  fill.name='TableReadingLight';fill.position.set(-3.4,5,1.4);
  fill.target.position.set(-.6,.36,0);fill.castShadow=false;
  group.add(fill,fill.target);
  const rim=new THREE.DirectionalLight('#90acc8',0);rim.position.set(3,4,-5);group.add(rim);
  const points=candles.map((c,i)=>{const p=new THREE.PointLight('#ffb665',0,7,2);p.name=`CandleSource_${i}`;p.castShadow=false;p.shadow.mapSize.set(256,256);p.shadow.bias=-.0003;p.shadow.normalBias=.025;group.add(p);return p;});
  const warmth=createTableWarmth({THREE,scene,candles,lantern});
  const crystal=crystalEffect ?? (orb?createCrystalOrb({THREE,orb,scene,camera}):null);
  const orbPoint=orb?new THREE.PointLight('#7bbdff',0,2.8,2):null;
  if(orbPoint){orbPoint.name='OrbSource';orbPoint.castShadow=false;group.add(orbPoint);}
  const lanternPoint=lantern?new THREE.PointLight('#ffc077',0,3.2,2):null;
  if(lanternPoint){lanternPoint.name='LanternSource';lanternPoint.castShadow=false;group.add(lanternPoint);}
  const lanternMaterials=lantern?.glass.map(mesh=>{
    const original=mesh.material,originalOrder=mesh.renderOrder,material=original.clone();
    material.color.set('#e5af68');material.emissive.set('#ffc077');material.emissiveIntensity=.65;
    material.metalness=0;material.roughness=.4;material.transparent=true;material.opacity=.58;material.depthWrite=false;mesh.material=material;mesh.renderOrder=1;
    return {mesh,original,originalOrder,material};
  })||[];
  const flameShadowState=new Map();
  candles.forEach(c=>{const remember=o=>{if(!flameShadowState.has(o))flameShadowState.set(o,o.castShadow);o.castShadow=false;};remember(c.flame);c.flame.traverse?.(o=>{if(o.isMesh)remember(o);});});
  const bases=candles.map(c=>c.flame.scale.clone());
  const p=new THREE.Vector3(), scale=new THREE.Vector3();
  const previousShadow=renderer.shadowMap.enabled;
  let disposed=false;const wobbleState=[0,0,0,0];
  const effectivelyVisible=o=>{for(let n=o;n;n=n.parent){if(n.visible===false)return false;if(n===scene)return true;}return false;};
  const warmthState={visible:effectivelyVisible}, crystalState={};
  let summary;
  function placeLight(source,node,active,intensity,range,offset){
    if(!source)return;
    node.getWorldScale(scale);
    p.set(0,offset,0);node.localToWorld(p);group.worldToLocal(p);source.position.copy(p);
    const s=Math.max(.08,Math.abs(scale.y));
    source.visible=active;source.intensity=active?intensity*s*s:0;source.distance=range*Math.max(.35,s);
  }
  function update(options={},showcase=false){
    const {lowPower=false,reducedMotion=false,paused=false,time=0,trumpColor=null,trumpSuit=null}=options;
    if(disposed)return;
    const profile=chooseProfile(options),config=LIGHT_PROFILES[profile];
    const small=lowPower;
    hemisphere.intensity=config.hemisphere;fill.intensity=config.fill*110;rim.intensity=small?0:config.rim;rim.visible=rim.intensity>0;
    hemisphere.visible=hemisphere.intensity>0;fill.visible=fill.intensity>0;
    renderer.toneMappingExposure=config.exposure;
    group.updateWorldMatrix(true,false);
    const count=small?2:config.count;
    // Every main candle now contributes a local pool. Accent lights no longer
    // consume candle slots; low-power still uses just the main left/right pair.
    const orbActive=Boolean(orb&&!small&&effectivelyVisible(orb));
    const lanternActive=Boolean(lantern&&!showcase&&!small&&effectivelyVisible(lantern.root.parent));
    if(lantern){
      lantern.root.visible=lanternActive;
      if(lantern.root.parent){
        lantern.root.getWorldPosition(p);p.y=.36;
        lantern.root.parent.worldToLocal(p);lantern.root.position.copy(p);
        lantern.root.updateWorldMatrix(true,true);
      }
    }
    const candleCount=count;
    for(let i=0;i<candles.length;i++){
      const c=candles[i];
      // Wrapper X/Z placement and responsive scale remain owned by the game.
      // visualRoot contains only the GLB, with a ground pivot. Keep its bottom Y=.36
      // even when its wrapper shrinks around a Y=0 origin in layoutDecorations().
      if(!c.visualRoot.parent){points[i].visible=false;points[i].intensity=0;points[i].castShadow=false;continue;}
      c.visualRoot.getWorldPosition(p);p.y=.36;
      c.visualRoot.parent.worldToLocal(p);c.visualRoot.position.copy(p);
      c.visualRoot.updateWorldMatrix(true,true);
      c.flame.scale.copy(bases[i]);
      const wobble=small||reducedMotion?0:paused?wobbleState[i]:Math.sin(time*.001*1.7+i*1.3)*.022;
      wobbleState[i]=wobble;
      c.flame.scale.y*=1+wobble;
      // World-space getters already refresh this node and its ancestors.
      c.flame.getWorldPosition(p);
      // Lights belong to a scene-level group: convert, do not copy flame.local position.
      group.worldToLocal(p);points[i].position.copy(p);
      c.visualRoot.getWorldScale(scale);
      const s=Math.max(.08,Math.abs(scale.y));
      const active=i<candleCount && effectivelyVisible(c.flame) && effectivelyVisible(c.wrapper);
      points[i].visible=active;
      // Inverse-square intensity compensation avoids hot spots when a prop shrinks.
      points[i].intensity=active?config.candle*s*s*(1+wobble*.7):0;
      points[i].distance=config.range*Math.max(.35,s);
      points[i].castShadow=Boolean(shadows&&!lowPower&&profile==='desktop'&&i===0&&active);
    }
    placeLight(orbPoint,orb,orbActive,1.6,2.8,0);
    placeLight(lanternPoint,lantern?.root,lanternActive,3.5,3.2,.39);
    warmthState.small=small;
    warmth.update(warmthState);
    if(crystal){
      crystalState.visible=effectivelyVisible(orb);
      crystalState.small=small;
      crystalState.reducedMotion=reducedMotion;
      crystalState.paused=paused;
      crystalState.time=time;
      crystalState.trumpColor=trumpColor;
      crystalState.trumpSuit=trumpSuit;
      crystal.update(crystalState);
    }
    if(orbPoint && crystal?.lightColor)orbPoint.color.copy(crystal.lightColor);
    let activeCount=Number(orbActive)+Number(lanternActive), shadowCount=0;
    for(const point of points){
      if(point.visible)activeCount++;
      if(point.castShadow)shadowCount++;
    }
    const shadowEnabled=previousShadow||shadowCount>0;
    if(renderer.shadowMap.enabled!==shadowEnabled){renderer.shadowMap.enabled=shadowEnabled;renderer.shadowMap.needsUpdate=true;}
    if(summary?.profile!==profile || summary.pointLights!==activeCount || summary.shadowPointLights!==shadowCount){
      summary={profile,pointLights:activeCount,shadowPointLights:shadowCount,exposure:config.exposure};
    }
    return summary;
  }
  function dispose(){if(disposed)return;disposed=true;scene.remove(group);if(!crystalEffect)crystal?.dispose();warmth.dispose();lanternMaterials.forEach(({mesh,original,originalOrder,material})=>{mesh.material=original;mesh.renderOrder=originalOrder;material.dispose();});points.forEach(p=>{p.shadow.map?.dispose();p.shadow.mapPass?.dispose();p.shadow.map=null;p.shadow.mapPass=null;});candles.forEach((c,i)=>{c.flame.scale.copy(bases[i]);});flameShadowState.forEach((castShadow,o)=>{o.castShadow=castShadow;});prior.forEach(({light,visible})=>{light.visible=visible;});renderer.toneMappingExposure=previousExposure;renderer.shadowMap.enabled=previousShadow;}
  return {update,dispose,group,points,orbPoint,lanternPoint,crystal,warmth,hemisphere,fill,rim};
}
