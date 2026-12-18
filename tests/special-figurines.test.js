import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FIGURINE_AURA_Y, FIGURINE_AURA_DURATION_MS, SpecialFigurines, SPECIAL_FIGURINE_SCALE, figurineShade } from '../src/rendering/special-figurines.mjs';
import { specialCardPose } from '../src/special-card-motion.js';
import { TableMotion } from '../src/table-motion.js';
import { FIGURINE_ASSETS } from '../src/rendering/wizard-assets.mjs';
import { createRuneInlay } from '../src/rendering/wizard-effects.mjs';
import { CARD_FACE_Y } from '../src/rendering/card-geometry.mjs';
import { readWizardGLB } from './fixtures/wizard-glb.mjs';

function setup() {
  let now = 1000;
  const motion = new TableMotion(() => now);
  const state = { phase:'play', round:2, completedTricks:0, trick:[], events:[] };
  motion.sync(state, {initial:true, serverNow:now});
  const sync = (options = {}) => motion.sync(state, {serverNow:now, ...options});
  const play = (id, kind = 'wizard') => {
    const card = {id, kind}; state.trick.push({card, player:state.trick.length});
    state.events.push({type:'play', round:state.round, card, time:now}); sync();
  };
  return {motion,state,sync,play,advance:ms => {now += ms;}};
}

test('special characters use one real mesh, shared geometry and no textures or lights', () => {
  const library = new SpecialFigurines();
  for (const kind of ['wizard','jester']) {
    const a=library.create(kind), b=library.create(kind);
    assert.equal(a.geometry, b.geometry); assert.notEqual(a.material, b.material);
    assert.equal(a.isMesh, true); assert.equal(a.children.length, 0);
    assert.ok(a.geometry.attributes.position.count / 3 <= 1200);
    assert.equal(a.geometry.attributes.position.count, a.geometry.attributes.color.count);
    assert.ok(a.geometry.boundingBox.min.y >= 0);
    assert.ok(a.geometry.boundingBox.max.y < 1.2);
    assert.equal(a.material.map, null); assert.equal(a.castShadow, false);
    assert.equal(a.material.fog, false);
    assert.equal(a.material.isMeshBasicMaterial, true);
    assert.equal(a.material.toneMapped, false);
    assert.equal(a.material.depthTest, true);
    library.release(a); library.release(b);
  }
  assert.equal(library.create('number'), null); library.dispose();
});

test('instance removal never disposes geometry another card still uses; owner disposal is idempotent', () => {
  const library=new SpecialFigurines(), a=library.create('wizard'), b=library.create('wizard');
  let geometries=0, materials=0;
  a.geometry.addEventListener('dispose', () => geometries++);
  a.material.addEventListener('dispose', () => materials++);
  library.release(a); assert.equal(geometries,0); assert.equal(materials,1);
  assert.equal(b.geometry.attributes.position.count > 0,true);
  library.release(b); library.dispose(); library.dispose(); assert.equal(geometries,1);
  assert.equal(library.create('wizard'),null);
});

test('high-quality wizard instances reuse the prewarmed walnut normal until its owner disposes it', async t => {
  const owner = new SpecialFigurines({ loader: packagedLoader });
  t.after(() => owner.dispose());
  await owner.load();
  const texture = owner.sharedTextures.woodNormal;
  assert.ok(texture?.isDataTexture);
  const disposed = disposalCount(texture);
  for (let i = 0; i < 4; i++) {
    const instance = owner.create('wizard');
    assert.ok([...materialsOf(instance).values()].some(material => material.normalMap === texture));
    owner.release(instance);
    assert.equal(disposed(), 0);
  }
  owner.dispose();
  owner.dispose();
  assert.equal(disposed(), 1);

  const sharedTextures = { woodNormal: new THREE.DataTexture() };
  const borrower = new SpecialFigurines({ loader: packagedLoader, sharedTextures });
  const sharedDisposed = disposalCount(sharedTextures.woodNormal);
  await borrower.load();
  const wizard = borrower.create('wizard');
  assert.ok([...materialsOf(wizard).values()].some(material => material.normalMap === sharedTextures.woodNormal));
  borrower.dispose();
  assert.equal(sharedDisposed(), 0);
  sharedTextures.woodNormal.dispose();
  assert.equal(sharedDisposed(), 1);
});

test('new special play emerges after landing and settles back on its own card face', () => {
  const s=setup(); s.play('w1');
  assert.equal(s.motion.specialPose('w1').visible,false);
  s.advance(630); const jump=s.motion.specialPose('w1');
  assert.ok(jump.y > .5); assert.ok(jump.z > 0 && jump.z < .10);
  assert.equal(s.motion.isAnimating(),true);
  s.advance(490); const landed=s.motion.specialPose('w1');
  assert.equal(landed.y,0); assert.equal(landed.z,.10); assert.equal(landed.scale,1);
  assert.equal(s.motion.isAnimating(),false);
  s.play('n1','number'); assert.equal(s.motion.specialPose('n1'),null);
});

test('chat, sorting, resize, pause and a second special card do not restart the first jump', () => {
  const s=setup(); s.play('j1','jester'); s.advance(500);
  const pose=s.motion.specialPose('j1'); s.sync(); assert.deepEqual(s.motion.specialPose('j1'),pose);
  s.motion.setEmphasisScale(1.015); assert.deepEqual(s.motion.specialPose('j1'),pose);
  s.play('w1'); assert.deepEqual(s.motion.specialPose('j1'),pose);
  s.state.lifecycle={paused:true}; s.sync(); s.advance(15000); s.sync();
  assert.deepEqual(s.motion.specialPose('j1'),pose);
  s.state.lifecycle.paused=false; s.sync(); s.advance(620);
  assert.equal(s.motion.specialPose('j1').active,false);
  assert.ok(s.motion.specialPose('w1').active);
});

test('initial load, reconnect, stale events and missing events show a settled figure without replay', () => {
  for (const scenario of ['initial','late','missing']) {
    const s=setup(); s.play('w1'); s.advance(scenario==='late'?3000:500);
    const replacement=new TableMotion(() => 5000);
    if(scenario==='missing')s.state.events=[];
    replacement.sync(s.state,{initial:scenario==='initial',serverNow:scenario==='late'?5000:1500});
    assert.equal(replacement.specialPose('w1').active,false,scenario);
    assert.equal(replacement.specialPose('w1').y,0,scenario);
    assert.equal(replacement.specialPose('w1').z,.10,scenario);
  }
});

test('late but still current events continue the shared jump age rather than replay from zero', () => {
  const s=setup(); s.state.trick=[{player:0,card:{id:'w1',kind:'wizard'}}];
  s.state.events=[{type:'play',round:2,card:{id:'w1'},time:1000}]; s.advance(630); s.sync();
  assert.deepEqual(s.motion.specialPose('w1'),specialCardPose('wizard',630));
});

test('reduced motion settles immediately; duplicate snapshots cannot turn it into a new jump', () => {
  const s=setup(); s.play('w1'); s.advance(400); s.sync({reducedMotion:true});
  assert.equal(s.motion.specialPose('w1').y,0); assert.equal(s.motion.specialPose('w1').active,false);
  s.sync({reducedMotion:false}); assert.equal(s.motion.specialPose('w1').active,false);
});

test('collection retracts figures before cards reach the winner and a new trick clears them', () => {
  const s=setup(); s.play('w1'); s.advance(1200);
  s.state.phase='trickEnd'; s.state.completedTricks=1;
  s.state.lifecycle={nextTrickAt:5200}; s.sync(); s.advance(2400);
  assert.equal(s.motion.specialPose('w1').visible,false);
  s.state.phase='play';s.state.trick=[];s.sync();
  assert.equal(s.motion.specialEntries.size,0);assert.equal(s.motion.specialPose('w1'),null);
});

test('HTML and WebGL share one immutable special-character sample per display frame', () => {
  const s=setup();s.play('j1','jester');s.advance(600);
  const sample=s.motion.snapshot(7);s.advance(10);
  assert.equal(s.motion.snapshot(7),sample);
  assert.deepEqual(sample.specialPoses.get('j1'),specialCardPose('jester',600));
  assert.notEqual(s.motion.snapshot(8),sample);
});


test('system reduced-motion toggle retires a paused entrance without needing a new state snapshot', () => {
  const s=setup();s.play('w1');s.advance(500);s.state.lifecycle={paused:true};s.sync();
  s.motion.setReducedMotion(true);const settled=s.motion.specialPose('w1');
  s.motion.setReducedMotion(false);assert.deepEqual(s.motion.specialPose('w1'),settled);
});


test('brighter local shading has a bounded fill floor and larger figures still fit the card footprint', () => {
  assert.ok(SPECIAL_FIGURINE_SCALE/.55>1.4);
  for(const n of [[0,1,0],[0,-1,0],[0,0,1],[0,0,-1],[1,0,0],[-1,0,0]]){
    assert.ok(figurineShade(...n)>=.64 && figurineShade(...n)<=1);
  }
  const library=new SpecialFigurines();
  for(const kind of ['wizard','jester']){
    const figure=library.create(kind),box=figure.geometry.boundingBox;
    assert.ok(Math.abs(box.min.x)*SPECIAL_FIGURINE_SCALE<.55);
    assert.ok(box.max.x*SPECIAL_FIGURINE_SCALE<.55);
    assert.ok(box.min.z*SPECIAL_FIGURINE_SCALE+.10>-.83);
    assert.ok(box.max.z*SPECIAL_FIGURINE_SCALE+.10<.83);
    library.release(figure);
  }
  library.dispose();
});


test('wizard eyes remain visible below the brim at the game camera angle', () => {
  const library=new SpecialFigurines(),figure=library.create('wizard');figure.updateMatrixWorld(true);
  const camera=new THREE.Vector3(0,8.48,5.3),colors=figure.geometry.attributes.color;
  for(const x of [-.05,.05]){
    const target=new THREE.Vector3(x,.695,.185);
    const hit=new THREE.Raycaster(camera,target.sub(camera).normalize()).intersectObject(figure)[0];
    assert.ok(hit);
    assert.ok(Math.max(colors.getX(hit.face.a),colors.getY(hit.face.a),colors.getZ(hit.face.a))<.08,
      'the ray reaches the dark eye rather than blue hat or pale face');
  }
  library.release(figure);library.dispose();
});

const close = (value, expected, tolerance = 1e-7) =>
  assert.ok(Math.abs(value - expected) < tolerance, `${value} ≠ ${expected}`);

function materialsOf(root) {
  const materials = new Map();
  root.traverse(object => {
    if (!object.isMesh) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.set(material.name, material);
    }
  });
  return materials;
}

function disposalCount(resource) {
  let count = 0;
  resource.addEventListener('dispose', () => count++);
  return () => count;
}

const packagedLoader = {
  loadAsync: url => readWizardGLB(url.split('/').at(-1).slice(0, -4), url.split('/').at(-2)),
};

test('explicit low LOD uses Meshopt figures with independent JesterBells handles', async t => {
  const calls = t.mock.fn(packagedLoader.loadAsync);
  const owner = new SpecialFigurines({ lod: 'low', loader: { loadAsync: calls } });
  t.after(() => owner.dispose());
  assert.equal(await owner.load(), true);
  assert.ok(calls.mock.calls.every(call => call.arguments[0].includes('/wizard-v6/low/')));
  const a = owner.create('jester'), b = owner.create('jester');
  assert.ok(a.userData.jesterBells?.isMesh);
  assert.equal(a.userData.jesterBells, a.getObjectByName('JesterBells'));
  assert.notEqual(a.userData.jesterBells, b.userData.jesterBells);
  assert.equal(owner.create('wizard').userData.crystalMaterials.size, 1);
  assert.ok(owner.create('jester', { lowPower: true }).isMesh);
});

test('real v6 figures retain their ground pivot, fit their card and use isolated PBR materials', async t => {
  const loaded = new Map();
  const onReady = t.mock.fn();
  const owner = new SpecialFigurines({ baseUrl: '/miniatures/', onReady, loader: {
    async loadAsync(url) {
      assert.ok(url.startsWith('/miniatures/'));
      const gltf = await packagedLoader.loadAsync(url);
      loaded.set(url.split('/').at(-1).slice(0, -4), gltf.scene);
      return gltf;
    },
  } });
  t.after(() => owner.dispose());
  const first = owner.load();
  assert.equal(owner.load(), first);
  assert.equal(owner.create('wizard').userData.isGLBFigurine, false);
  assert.equal(await first, true);
  assert.equal(onReady.mock.callCount(), 2);

  const environment = new THREE.Texture();
  const laterEnvironment = new THREE.Texture();
  owner.setEnvironment(environment);
  const figures = Object.entries(FIGURINE_ASSETS).map(([kind, name]) => {
    const figure = owner.create(kind);
    const source = loaded.get(name), sourceMaterials = materialsOf(source), materials = materialsOf(figure);
    assert.equal(figure.name, `SpecialFigurine_${kind}`);
    assert.equal(figure.userData.specialKind, kind);
    assert.equal(figure.userData.isGLBFigurine, true);
    assert.equal(figure.isGroup, true);
    assert.notEqual(figure.children[0], source);
    assert.deepEqual(figure.children[0].position.toArray(), source.position.toArray());
    assert.deepEqual(figure.children[0].quaternion.toArray(), source.quaternion.toArray());
    assert.equal(owner.create(kind, { lowPower: true }).isMesh, true);
    figure.traverse(mesh => {
      if (mesh.isMesh) assert.deepEqual([mesh.castShadow, mesh.receiveShadow], [false, false]);
    });

    const footprint = new THREE.Box3().setFromObject(figure);
    close(footprint.min.y, 0);
    figure.scale.setScalar(SPECIAL_FIGURINE_SCALE);
    figure.position.set(0, CARD_FACE_Y + .003, .10);
    const placed = new THREE.Box3().setFromObject(figure);
    close(placed.min.y, .027);
    assert.ok(placed.min.x > -.56 && placed.max.x < .56);
    assert.ok(placed.min.z > -.84 && placed.max.z < .84);
    // Corner marks are in the outer rows/columns of the card artwork.
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      const corner = new THREE.Box3().setFromPoints([
        new THREE.Vector3(x * .30, 0, z * .40), new THREE.Vector3(x * .56, 2, z * .84),
      ]);
      assert.equal(placed.intersectsBox(corner), false);
    }
    const intensities = { Antique_brass: 1.35, Brass_highlight: 1.35, Ivory_resin: .72,
      ...(kind === 'wizard'
        ? { Staff_crystal: 1.45, Wizard_robe: .58, Wizard_cloak_trim: .70 }
        : { Jester_plum: .64, Jester_teal: .64, Jester_gold_cloth: .90 }) };
    for (const [name, intensity] of Object.entries(intensities)) {
      const material = materials.get(name);
      assert.notEqual(material, sourceMaterials.get(name));
      assert.equal(material.envMapIntensity, intensity);
      assert.equal(material.envMap, environment);
      assert.equal(sourceMaterials.get(name).envMap, null);
      if (intensity === 1.35) assert.ok(material.roughness >= .30 && material.roughness <= .38);
    }
    return figure;
  });
  owner.setEnvironment(laterEnvironment);
  for (const figure of figures) {
    assert.ok([...materialsOf(figure).values()].every(material => material.envMap === laterEnvironment));
  }
  owner.setEnvironment(null);
  for (const figure of figures) {
    assert.ok([...materialsOf(figure).values()].every(material => material.envMap === null));
  }
  environment.dispose();
  laterEnvironment.dispose();
});

test('the StaffCrystal pulse is ice blue, bounded, frozen when paused and independent between cards', async t => {
  const owner = new SpecialFigurines({ loader: packagedLoader });
  t.after(() => owner.dispose());
  await owner.load();
  const a = owner.create('wizard'), b = owner.create('wizard');
  const crystal = a.getObjectByName('StaffCrystal').material;
  const crystalB = b.getObjectByName('StaffCrystal').material;
  assert.deepEqual([...a.userData.crystalMaterials], [crystal]);
  assert.notEqual(crystal, crystalB);
  assert.equal(crystal.emissive.getHexString(), '4bc8f5');
  assert.equal(crystal.emissiveIntensity, .78);
  owner.update({ time: 0 });
  close(crystal.emissiveIntensity, .85);
  assert.notEqual(crystal.emissiveIntensity, crystalB.emissiveIntensity);
  owner.update({ time: Math.PI / (2 * .0028) });
  close(crystal.emissiveIntensity, 1.02);
  owner.update({ time: 9999, paused: true });
  close(crystal.emissiveIntensity, 1.02);
  owner.update({ time: 3 * Math.PI / (2 * .0028) });
  close(crystal.emissiveIntensity, .68);
  for (const flags of [{ lowPower: true }, { reducedMotion: true }]) {
    owner.update({ time: 214, ...flags });
    assert.equal(crystal.emissiveIntensity, .78);
    assert.equal(crystalB.emissiveIntensity, .78);
  }
});

test('a warm staff flare and damped bell swing freeze, resume and fully retire after 720 active ms', async t => {
  const owner = new SpecialFigurines({ loader: packagedLoader });
  t.after(() => owner.dispose());
  await owner.load();
  const wizard = owner.create('wizard'), jester = owner.create('jester');
  const other = owner.create('wizard').getObjectByName('StaffCrystal').material;
  const crystal = wizard.getObjectByName('StaffCrystal').material, bells = jester.userData.jesterBells;
  wizard.rotation.y = .23;
  owner.update({ time: 0 });
  for (const group of [wizard, jester]) owner.triggerReaction(group, 0);
  close(crystal.emissiveIntensity, 1.75);
  assert.ok(crystal.emissive.r > other.emissive.r);
  assert.ok(owner.hasActiveEffects && owner.hasActiveAuras);
  owner.update({ time: 72 });
  close(bells.rotation.z, Math.sin(2.6) * .81 * .16);
  assert.ok(Math.abs(bells.rotation.x) > 0);
  assert.ok(wizard.rotation.z > 0 && wizard.rotation.z <= .05);
  assert.ok(jester.rotation.x > 0 && jester.rotation.x <= .04);
  const flare = crystal.emissiveIntensity, swing = bells.rotation.z;
  assert.ok(flare > 1.02 && flare < 1.75 && other.emissiveIntensity <= 1.02);
  owner.update({ time: 5000, paused: true });
  assert.equal(crystal.emissiveIntensity, flare);
  assert.equal(bells.rotation.z, swing);
  owner.update({ time: 6000 });
  assert.equal(bells.rotation.z, swing);
  owner.update({ time: 6647 });
  assert.ok(owner.hasActiveEffects && Math.abs(bells.rotation.z) < .001);
  owner.update({ time: 6648 });
  assert.equal(owner.hasActiveEffects, false);
  assert.equal(owner.hasActiveAuras, false);
  assert.deepEqual(bells.rotation.toArray(), [0, 0, 0, 'XYZ']);
  assert.equal(wizard.rotation.z, 0);
  assert.equal(wizard.rotation.y, .23);
  assert.equal(jester.rotation.x, 0);
  assert.equal(crystal.emissive.getHexString(), '4bc8f5');
  close(crystal.emissiveIntensity, .85 + .17 * Math.sin(6648 * .0028));
});

test('reduced motion, low power, release and disposal clear reactions without disturbing card yaw', async () => {
  const owner = new SpecialFigurines({ loader: packagedLoader });
  await owner.load();
  const wizard = owner.create('wizard'), jester = owner.create('jester');
  const crystal = wizard.getObjectByName('StaffCrystal').material, bells = jester.userData.jesterBells;
  function start() {
    owner.update({ time: 0 });
    for (const group of [wizard, jester]) owner.triggerReaction(group, 0);
    owner.update({ time: 90 });
    assert.notEqual(bells.rotation.z, 0);
  }
  for (const flags of [{ lowPower: true }, { reducedMotion: true }]) {
    start();
    owner.update({ time: 100, ...flags });
    owner.triggerReaction(wizard, 100);
    assert.equal(owner.hasActiveEffects, false);
    assert.equal(crystal.emissiveIntensity, .78);
    assert.equal(bells.rotation.z, 0);
    assert.equal(jester.rotation.x, 0);
    assert.equal(wizard.rotation.z, 0);
  }
  start();
  owner.release(jester);
  assert.equal(bells.rotation.z, 0);
  assert.equal(owner.activeReactions.size, 1);
  owner.dispose();
  owner.triggerReaction(wizard, 200);
  assert.equal(owner.hasActiveEffects, false);
  assert.equal(crystal.emissiveIntensity, .78);
  assert.equal(wizard.rotation.z, 0);
});

test('the ritual aura stays over the card face, preserves corner marks and retires in 550ms of active time', () => {
  const owner = new SpecialFigurines(), wizard = owner.createAura('wizard'), jester = owner.createAura('jester');
  assert.equal(wizard.geometry, jester.geometry);
  const geometryDisposals = disposalCount(jester.geometry);
  const materialDisposals = [wizard, jester].map(aura => disposalCount(aura.material));
  for (const [aura, accent] of [[wizard, '6ad8ff'], [jester, 'df74c2']]) {
    assert.equal(aura.position.y, FIGURINE_AURA_Y);
    assert.equal(FIGURINE_AURA_Y, .026);
    assert.ok(CARD_FACE_Y < FIGURINE_AURA_Y && FIGURINE_AURA_Y < .027);
    assert.equal(aura.material.uniforms.accent.value.getHexString(), accent);
    assert.equal(aura.material.uniforms.gold.value.getHexString(), 'f2d27e');
    assert.deepEqual([aura.material.transparent, aura.material.depthWrite, aura.material.toneMapped], [true, false, false]);
    assert.equal(aura.visible, false);
  }
  owner.triggerAura(wizard, 100);
  assert.equal(wizard.visible, true);
  assert.equal(wizard.scale.x, .48);
  assert.equal(owner.hasActiveAuras, true);
  const opacity = () => wizard.material.uniforms.opacity.value;
  owner.update({ time: 166 });
  assert.ok(opacity() > .7);
  const beforePause = [wizard.scale.x, wizard.rotation.y, opacity()];
  owner.update({ time: 220, paused: true });
  owner.update({ time: 1620, paused: true });
  assert.deepEqual([wizard.scale.x, wizard.rotation.y, opacity()], beforePause);
  owner.triggerAura(jester, 1620);
  assert.equal(jester.visible, false);
  owner.update({ time: 1620 });
  assert.deepEqual([wizard.scale.x, wizard.rotation.y, opacity()], beforePause);
  owner.update({ time: 1620 + FIGURINE_AURA_DURATION_MS - 67 });
  assert.ok(opacity() < .001);
  close(wizard.scale.x, .84, .00001);
  close(wizard.rotation.y, .45, .001);
  for (const x of [-.30, .30]) for (const z of [-.40, .40]) {
    assert.ok(Math.hypot(x - wizard.position.x, z - wizard.position.z) > .84 / 2);
  }
  assert.ok(Math.abs(wizard.position.x) + .42 < .56 && Math.abs(wizard.position.z) + .42 < .84);
  owner.update({ time: 1620 + FIGURINE_AURA_DURATION_MS - 66 });
  assert.equal(wizard.visible, false);
  assert.equal(opacity(), 0);
  assert.equal(owner.hasActiveAuras, false);
  for (const flags of [{ lowPower: true }, { reducedMotion: true }]) {
    owner.update();
    owner.triggerAura(jester, 0);
    owner.update({ time: 70, ...flags });
    assert.equal(jester.visible, false);
    owner.triggerAura(jester, 70);
    assert.equal(jester.visible, false);
  }
  const card = new THREE.Group();
  card.add(wizard, jester);
  owner.releaseAura(wizard);
  owner.releaseAura(wizard);
  assert.equal(wizard.parent, null);
  assert.equal(geometryDisposals(), 0);
  owner.dispose();
  owner.dispose();
  assert.equal(jester.parent, null);
  assert.equal(geometryDisposals(), 1);
  assert.ok(materialDisposals.every(count => count() === 1));
});

test('an invalid or missing role is released, can retry independently and does not block the other role', async t => {
  const warnings = t.mock.method(console, 'warn', () => {});
  const attempts = [];
  let rejectedDisposals = [];
  const onReady = t.mock.fn();
  const owner = new SpecialFigurines({ onReady, loader: {
    async loadAsync(url) {
      const kind = url.endsWith('wizard_figurine_wizard.glb') ? 'wizard' : 'jester';
      attempts.push(kind);
      if (kind === 'jester') return packagedLoader.loadAsync(url);
      const count = attempts.filter(value => value === 'wizard').length;
      if (count === 1) throw new Error('404');
      if (count <= 4) {
        const scene = new THREE.Group();
        const geometry = count === 4 ? new THREE.BufferGeometry() : new THREE.BoxGeometry();
        if (count === 4) geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 1], 3));
        const material = new THREE.MeshStandardMaterial();
        rejectedDisposals.push(disposalCount(geometry), disposalCount(material));
        scene.add(new THREE.Mesh(geometry, material));
        if (count === 2) scene.add(new THREE.DirectionalLight());
        if (count === 3) {
          const alternate = new THREE.Group();
          alternate.add(new THREE.PerspectiveCamera());
          return { scene, scenes: [scene, alternate] };
        }
        return { scene };
      }
      return packagedLoader.loadAsync(url);
    },
  } });
  t.after(() => owner.dispose());
  assert.equal(await owner.load(), true);
  assert.equal(owner.create('jester').userData.isGLBFigurine, true);
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(owner.create('wizard').userData.isGLBFigurine, false);
    assert.equal(await owner.load(), false);
  }
  assert.equal(owner.create('wizard').isMesh, true);
  assert.ok(rejectedDisposals.every(count => count() === 1));
  assert.equal(await owner.load(), true);
  assert.equal(owner.create('wizard').userData.isGLBFigurine, true);
  assert.equal(await owner.load(), false);
  assert.equal(attempts.filter(kind => kind === 'jester').length, 1);
  assert.equal(warnings.mock.callCount(), 4);
  assert.equal(onReady.mock.callCount(), 2);
});

test('GLB release only disposes private PBR resources and owner disposal closes shared bitmaps once', async () => {
  let closed = 0;
  const bitmap = { close() { closed++; } };
  const texture = new THREE.Texture(bitmap), anotherTexture = new THREE.Texture(bitmap);
  const geometry = new THREE.BoxGeometry(), source = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ name: 'Antique_brass', map: texture, normalMap: anotherTexture });
  source.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  const shared = [geometry, material, texture, anotherTexture].map(disposalCount);
  const owner = new SpecialFigurines({ loader: { loadAsync: async () => ({ scene: source }) } });
  await owner.load();
  const a = owner.create('wizard'), b = owner.create('wizard');
  const aMaterial = materialsOf(a).get('Antique_brass'), bMaterial = materialsOf(b).get('Antique_brass');
  const releasedFirst = disposalCount(aMaterial), releasedLast = disposalCount(bMaterial);
  assert.notEqual(aMaterial, bMaterial);
  assert.equal(aMaterial.map, texture);
  assert.equal(aMaterial.normalMap, anotherTexture);
  assert.equal(a.children[0].children[0].geometry, geometry);
  const parent = new THREE.Group();
  parent.add(a, b);
  owner.release(a);
  owner.release(a);
  assert.equal(a.parent, null);
  assert.equal(releasedFirst(), 1);
  assert.equal(releasedLast(), 0);
  assert.equal(closed, 0);
  assert.ok(shared.every(count => count() === 0));
  owner.dispose();
  owner.dispose();
  assert.equal(b.parent, null);
  assert.equal(releasedFirst(), 1);
  assert.equal(releasedLast(), 1);
  assert.equal(closed, 1);
  assert.ok(shared.every(count => count() === 1));
});

test('disposing during concurrent model loads suppresses installation and releases late GPU resources once', async () => {
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const released = [disposalCount(root.geometry), disposalCount(root.material)];
  let finish;
  const response = new Promise(resolve => { finish = resolve; });
  const owner = new SpecialFigurines({
    loader: { loadAsync: () => response }, onReady: () => assert.fail('late readiness after disposal'),
  });
  const loading = owner.load();
  owner.dispose();
  finish({ scene: root });
  assert.equal(await loading, false);
  assert.ok(released.every(count => count() === 1));
});

const motionPreference = { matches: false };

async function makeScene(t, options = {}) {
  const globals = {
    matchMedia: () => motionPreference, document: { hidden: false, removeEventListener() {} },
    removeEventListener() {},
  };
  const descriptors = Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]);
  Object.assign(globalThis, globals);
  const { TableScene } = await import('../src/table-scene.js?stage-three');
  const noop = () => {};
  const table = Object.assign(Object.create(TableScene.prototype), {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(43, 1, .1, 80), cards: new Map(),
    width: 1440, height: 900, mode: 'game', low: false, textures: new Map(), face: () => null,
    host: { isConnected: true, closest: () => null }, observer: { disconnect: noop }, drawFrame: { dispose: noop },
    dust: new THREE.Group(), orb: new THREE.Group(), trump: new THREE.Group(), trumpCard: new THREE.Group(),
    assetLighting: {}, coinMaterial: new THREE.MeshStandardMaterial(),
    environment: { ensure: noop, setLow: noop, dispose: noop }, ripples: { update: noop, dispose: noop },
    backdrop: { group: { visible: false }, update: noop, dispose: noop }, surround: new THREE.Group(),
    renderer: { render: noop, dispose: noop, shadowMap: {}, domElement: { remove: noop, removeEventListener: noop } },
    assets: { dispose: noop, setEnvironment: noop, update: noop }, requestDraw: noop, resize: noop,
    ...options,
  });
  t.after(() => {
    try { table.dispose(); }
    finally {
      motionPreference.matches = false;
      for (const [key, descriptor] of descriptors) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
    }
  });
  return table;
}

const playedWizard = [{ player: 0, card: { id: 'played-wizard', kind: 'wizard' } }];
const playState = { phase: 'play', trick: playedWizard, options: { deckMode: 'standard' } };
const transform = figure => [
  figure.position.toArray(), figure.quaternion.toArray(), figure.scale.toArray(), figure.visible,
];

test('shader warmup sends hidden effects and reusable card materials through a detached proxy', async t => {
  const table = await makeScene(t, { figurines: new SpecialFigurines({ loader: packagedLoader }) });
  table.buildTrump();
  await table.figurines.load();
  const hidden = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial());
  hidden.visible = false;
  table.scene.add(hidden);
  table.ripples.meshes = [hidden];
  t.after(() => { hidden.geometry.dispose(); hidden.material.dispose(); });
  table.renderer.compileAsync = t.mock.fn(async () => {});
  await table.warmShaders();
  const [scene, effects] = table.renderer.compileAsync.mock.calls.map(call => call.arguments);
  assert.equal(scene[0], table.scene);
  assert.equal(effects[2], table.scene);
  assert.equal(effects[0].parent, null);
  const materials = new Set(effects[0].children.map(mesh => mesh.material));
  assert.ok(materials.has(hidden.material) && materials.has(table.warmAura.material));
  assert.ok(materials.has(table.warmCardRim.material) && materials.has(table.trumpEdge.material));
  assert.equal(hidden.visible, false);
  assert.equal(table.warmAura.visible, false);
});

test('TableScene hot-swaps by role and quality while preserving the exact live card placement', async t => {
  const table = await makeScene(t, { low: true, phoneQuality: true });
  const loads = t.mock.fn(packagedLoader.loadAsync);
  table.figurines = new SpecialFigurines({ lod: 'low', loader: { loadAsync: loads }, onReady: () => {
    table.syncFigurines();
    table.requestDraw();
  } });
  table.requestDraw = t.mock.fn();
  table.updateCards(playedWizard, playState);
  const card = table.cards.get(playedWizard[0].card.id), data = card.userData;
  const fallback = data.figurine, aura = data.figurineAura;
  fallback.position.set(0, .205, .079);
  fallback.rotation.y = -.11;
  fallback.scale.set(.83, .72, .83);
  fallback.visible = false;
  const before = transform(fallback);
  const materialReleased = disposalCount(fallback.material);
  const pmrem = table.scene.environment = new THREE.Texture();
  table.updateAssetLighting();
  assert.equal(loads.mock.callCount(), 0);
  table.setLow(false);
  assert.equal(await table.figurineLoad, true);
  assert.ok(loads.mock.calls.every(call => call.arguments[0].includes('/high/')));
  assert.equal(loads.mock.callCount(), 2);
  assert.equal(table.requestDraw.mock.callCount(), 2);
  assert.equal(data.figurine.userData.isGLBFigurine, true);
  assert.deepEqual(transform(data.figurine), before);
  assert.equal(fallback.parent, null);
  assert.equal(materialReleased(), 1);
  assert.equal(data.figurineAura, aura);
  assert.equal(aura.parent, card);
  assert.equal(materialsOf(data.figurine).get('Antique_brass').envMap, pmrem);
  const glbReleased = disposalCount(materialsOf(data.figurine).get('Antique_brass'));
  table.setLow(true);
  assert.equal(data.figurine.isMesh, true);
  assert.deepEqual(transform(data.figurine), before);
  assert.equal(glbReleased(), 1);
  table.setLow(false);
  assert.equal(data.figurine.userData.isGLBFigurine, true);
  assert.deepEqual(transform(data.figurine), before);
  assert.equal(await table.figurineLoad, false);
  assert.equal(loads.mock.callCount(), 2);
  const auraReleased = disposalCount(aura.material), sharedGeometryReleased = disposalCount(aura.geometry);
  table.updateCards([], playState);
  assert.equal(auraReleased(), 1);
  assert.equal(sharedGeometryReleased(), 0);
  assert.equal(aura.parent, null);
  table.dispose();
  assert.equal(sharedGeometryReleased(), 1);
  assert.equal(auraReleased(), 1);
  pmrem.dispose();
});

test('TableScene triggers a single landing and keeps full-rate frames through the reaction tail', async t => {
  const table = await makeScene(t, { figurines: new SpecialFigurines() });
  table.assets.hasActiveTransition = false;
  table.updateCards(playedWizard, playState);
  const id = playedWizard[0].card.id;
  const { userData: data } = table.cards.get(id), aura = data.figurineAura;
  data.from = data.target.clone();
  data.baseScale = new THREE.Vector3(1, 1, 1);
  data.collectTo = new THREE.Vector3();
  data.liftPerPixel = .01;
  let elapsed = Infinity, collect = 0, animating = false;
  table.motion = {
    snapshot: time => ({ time, animating,
      poses: new Map([[id, { enter: 1, collect, lift: 0, opacity: 1, scale: 1 }]]),
      specialPoses: new Map([[id, specialCardPose('wizard', elapsed, collect, motionPreference.matches)]]),
    }),
    emphasisAt: () => 1,
  };
  table.cardsDirty = true;
  assert.equal(table.animate(1000), null, 'settled replay sleeps on its first frame');
  assert.equal(aura.visible, false, 'a settled replay or reconnect cannot trigger a pulse');
  animating = true;
  elapsed = 650;
  table.animate(1050);
  assert.equal(data.figurineAirborne, true);
  assert.equal(aura.visible, false);
  elapsed = 1050;
  table.paused = true;
  assert.equal(table.animate(1090), null);
  assert.equal(aura.visible, false);
  table.paused = false;
  assert.equal(table.animate(1100), 0);
  assert.equal(data.figurine.position.y, .027);
  assert.ok(data.figurine.scale.y < .8);
  assert.equal(data.figurineAirborne, false);
  assert.equal(aura.visible, true);
  animating = false;
  assert.equal(table.animate(1166), 0);
  assert.ok(aura.material.uniforms.opacity.value > .7);
  assert.equal(table.animate(1649), 0);
  assert.equal(table.animate(1650), 0);
  assert.equal(aura.visible, false);
  assert.notEqual(data.figurine.rotation.z, 0);
  assert.equal(table.animate(1819), 0);
  assert.equal(table.animate(1820), null);
  assert.equal(data.figurine.rotation.z, 0);

  animating = true;
  elapsed = 650;
  table.animate(1850);
  assert.equal(data.figurineAirborne, true);
  collect = .08;
  elapsed = 1050;
  table.animate(1900);
  assert.equal(data.figurineAirborne, false);
  assert.equal(aura.visible, false);
});

test('desktop hero parallax maintains radius and restores the exact centered matrix behind every gate', async t => {
  const table = await makeScene(t, {
    mode: 'hero', trumpMotion: true, heroPointer: new THREE.Vector2(), heroParallax: new THREE.Vector2(),
  });
  table.buildTrump();
  table.figurines = new SpecialFigurines({ loader: packagedLoader });
  await table.figurines.load();
  table.trump.userData.baseHeight = 1.9;
  const base = new THREE.Vector3(0, 7.3, 10.2);
  const expected = table.camera.clone();
  expected.position.copy(base); expected.lookAt(0, 0, 0); expected.updateMatrixWorld();
  table.camera.copy(expected);
  const positionParallax = () => {
    table.heroPointer.set(1, -1);
    table.animate(100);
    assert.deepEqual(table.heroParallax.toArray(), [.08, -.08]);
    for (let i = 0; i < 180; i++) table.animate(101 + i);
    const position = table.camera.position;
    close(position.length(), base.length());
    close(Math.atan2(position.x, position.z), THREE.MathUtils.degToRad(1.10));
    close(Math.atan2(position.y, Math.hypot(position.x, position.z)) - Math.atan2(base.y, base.z),
      THREE.MathUtils.degToRad(-.75));
    assert.ok(THREE.MathUtils.radToDeg(position.angleTo(base)) <= 1.5);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(table.camera.quaternion);
    close(forward.distanceTo(position.clone().normalize().negate()), 0);
    assert.ok(table.trumpCard.rotation.x > 0 && table.trumpCard.rotation.x <= .020);
    assert.ok(table.trumpCard.rotation.z < 0 && Math.abs(table.trumpCard.rotation.z) <= .016);
  };
  const centered = () => {
    assert.deepEqual(table.camera.position.toArray(), [0, 7.3, 10.2]);
    assert.deepEqual(table.camera.matrixWorld.toArray(), expected.matrixWorld.toArray());
    assert.deepEqual(table.camera.projectionMatrix.toArray(), expected.projectionMatrix.toArray());
    assert.deepEqual([table.trumpCard.rotation.x, table.trumpCard.rotation.z], [0, 0]);
    assert.deepEqual(table.heroPointer.toArray(), [0, 0]);
  };
  for (const [disable, restore] of [
    [() => { table.homePortrait = true; }, () => { table.homePortrait = false; }],
    [() => table.setLow(true), () => table.setLow(false)],
    [() => { motionPreference.matches = true; }, () => { motionPreference.matches = false; }],
    [() => { table.paused = true; }, () => { table.paused = false; }],
    [() => table.setHomeOverlayOpen(true), () => table.setHomeOverlayOpen(false)],
    [() => { table.width = 850; }, () => { table.width = 1440; }],
    [() => { table.mode = 'game'; }, () => { table.mode = 'hero'; }],
  ]) {
    positionParallax();
    disable();
    table.animate(300);
    centered();
    restore();
  }
  table.mode = 'game';
  table.camera.position.set(0, 8.48, 5.3);
  table.animate(500);
  assert.deepEqual(table.camera.position.toArray(), [0, 8.48, 5.3]);
});

test('hero rune emission tracks the floating wizard and the floor glow freezes, hides and disposes cleanly', async t => {
  const table = await makeScene(t, { mode: 'hero', trumpMotion: true, figurines: new SpecialFigurines() });
  table.buildTrump();
  table.trump.userData.baseHeight = 1.9;
  const original = new THREE.MeshStandardMaterial();
  const runeMesh = new THREE.Mesh(new THREE.PlaneGeometry(), original);
  const rune = createRuneInlay({ THREE, inlay: runeMesh, state: new THREE.MeshBasicMaterial({ opacity: .35 }) });
  table.assets.update = options => rune.update(options);
  t.after(() => { rune.dispose(); original.dispose(); runeMesh.geometry.dispose(); });
  const glow = table.heroRuneGlow;
  const releases = [glow.geometry, glow.material, glow.material.map].map(disposalCount);
  assert.deepEqual(glow.position.toArray(), [0, .3545, 0]);
  assert.equal(glow.geometry.parameters.width, 3.2);
  assert.equal(glow.geometry.parameters.height, 3.2);
  assert.deepEqual(Array.from(glow.material.map.image.data.slice(0, 3)), [186, 224, 245]);
  assert.deepEqual([glow.material.map.image.width, glow.material.map.image.height], [64, 64]);
  assert.deepEqual([glow.material.blending, glow.material.depthWrite, glow.material.toneMapped, glow.userData.isContactShadow],
    [THREE.AdditiveBlending, false, false, true]);
  for (const [time, expectedHeight, extra, opacity] of [[1200, 1.97, 0, .08], [3600, 1.83, .09, .15]]) {
    table.frame = table.animationTime = time;
    table.animate(time);
    close(table.trump.position.y, expectedHeight);
    close(runeMesh.material.emissiveIntensity, .32 + .08 * Math.sin(time * .0016) + extra);
    close(glow.material.opacity, opacity);
    assert.equal(glow.visible, true);
  }
  const intensity = runeMesh.material.emissiveIntensity;
  table.paused = true;
  table.animate(8000);
  assert.equal(runeMesh.material.emissiveIntensity, intensity);
  close(glow.material.opacity, .15);
  table.paused = false;
  motionPreference.matches = true;
  table.animate(8016);
  assert.equal(glow.material.opacity, .09);
  assert.equal(runeMesh.material.emissiveIntensity, .28);
  motionPreference.matches = false;
  for (const [field, active, baseline] of [
    ['mode', 'game', 'hero'], ['mode', 'lobby', 'hero'], ['homePortrait', true, false], ['low', true, false],
  ]) {
    table[field] = active;
    table.updateAssetLighting();
    assert.equal(glow.visible, false);
    table[field] = baseline;
  }
  table.dispose();
  table.dispose();
  assert.equal(glow.parent, null);
  assert.ok(releases.every(count => count() === 1));
});
