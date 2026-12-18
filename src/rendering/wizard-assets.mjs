import { TABLE_DEPTH_SCALE } from './table-framing.mjs';
import * as THREE from 'three';
import { finishJoinery } from './table-architecture.mjs';
import { WizardAssetLibrary } from './wizard-asset-library.mjs';
import { createWizardLighting } from './wizard-lighting.mjs';
import { createCrystalOrb } from './wizard-orb.mjs';
import { enhanceTablePBRMaterials, setMaterialEnvironment } from './wizard-environment.mjs';
import { createPropContactShadows, createRuneInlay } from './wizard-effects.mjs';
import { createWizardFlames } from './wizard-flame.mjs';

export { WizardAssetLibrary, createWizardGLTFLoader, disposeObjectResources } from './wizard-asset-library.mjs';

export const TIER1_ASSETS = Object.freeze([
  'wizard_table_carved_frame', 'wizard_table_felt', 'wizard_table_rune_inlay', 'wizard_orb_stand', 'wizard_card_casket',
]);
export const TIER2_ASSETS = Object.freeze([
  'wizard_candle', 'wizard_table_corner_plate', 'wizard_open_tome', 'wizard_astrolabe',
  'wizard_rune_lantern', 'wizard_potion_tray', 'wizard_ink_quill', 'wizard_scroll', 'wizard_trick_token',
]);
export const TIER2_CONCURRENCY = 4;
export const TABLE_ASSETS = Object.freeze([...TIER1_ASSETS, ...TIER2_ASSETS]);
export const FIGURINE_ASSETS = Object.freeze({ wizard: 'wizard_figurine_wizard', jester: 'wizard_figurine_jester' });

const ESSENTIAL = ['wizard_candle', 'wizard_open_tome'];
export const HOME_SHOWCASE_ASSETS = Object.freeze([...TIER1_ASSETS, ...ESSENTIAL]);
const ACCENTS = [
  { asset: 'wizard_potion_tray', position: [5.35, .36, -.15 * TABLE_DEPTH_SCALE], rotation: -.35, game: .60, hero: .74, width: 1.62, depth: 1.62,
    portrait: [.65, .755, 28], flank: [.83, .59, 28] },
  { asset: 'wizard_ink_quill', position: [-5.35, .36, .05 * TABLE_DEPTH_SCALE], rotation: .45, game: .65, hero: .78, width: .84, depth: .84,
    portrait: [.37, .755, 24], flank: [.16, .46, 26] },
  { asset: 'wizard_scroll', position: [-3.25, .36, -3.45 * TABLE_DEPTH_SCALE], rotation: .18, game: .64, hero: .76, width: 1.38, depth: 1.74,
    portrait: [.38, .195, 28], flank: [.16, .29, 30], home: [.20, .72, 24, 24] },
  { asset: 'wizard_astrolabe', position: [3.35, .36, -3.42 * TABLE_DEPTH_SCALE], rotation: -.22, game: .62, hero: .78, width: 1.18,
    portrait: [.62, .19, 30], flank: [.84, .29, 32], home: [.85, .72, 24, 28] },
];
const lightingAssets = new Set(['wizard_candle', 'wizard_orb_stand', 'wizard_rune_lantern']);
const frameYield = () => typeof requestAnimationFrame === 'function'
  ? new Promise(resolve => requestAnimationFrame(resolve)) : Promise.resolve();

// Same clockwise order as tablePlaySlots, starting at the viewer. Leave the
// casket and book on the left, coin scatter on the right and votives behind.
const pocket = (x, z) => [x, z * TABLE_DEPTH_SCALE];
const bottom = [pocket(0, 3.055), pocket(-3.05, 3.05), pocket(-3.45, 3.05)];
const top = [pocket(0, -3.055), pocket(3.93, -3.04), pocket(4.74, -3.04)];
const farLeft = pocket(-3.72, -2.61), farRight = pocket(3.8, -2.61);
const left = [pocket(-3.9, 2.85)], right = [pocket(3.26, 2.75), pocket(3.55, 2.95)];
const upperLeft = [pocket(-2.25, -3.04), farLeft], upperRight = [pocket(2.25, -3.04), farRight];
const tokenPockets = {
  3: [bottom, upperLeft, upperRight],
  4: [bottom, [pocket(-4.46, -.46), farLeft], top, [pocket(4.46, -.46), farRight]],
  5: [bottom, left, upperLeft, upperRight, right],
  6: [bottom, left, [pocket(-3.64, -1.85), farLeft, pocket(-4.72, -1.05)], top, [pocket(3.64, -1.85), farRight, pocket(4.72, -1.05)], right],
};

// A tall stack can project across a card even outside the play circle. Check
// all reserved slots, including unplayed seats, only on a new layout snapshot.
function visiblePockets(pockets, camera, slots, canvasRect) {
  if (!slots || !canvasRect?.width) return pockets.map(([primary]) => primary);
  const { left, top, width, height } = canvasRect;
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const box = new THREE.Box3();
  return pockets.map(choices => choices.find(([x, z]) => {
    box.min.set(x - .16, .352, z - .16);
    box.max.set(x + .16, .78, z + .16);
    box.applyMatrix4(projection);
    const x0 = left + (1 + box.min.x) * width / 2, x1 = left + (1 + box.max.x) * width / 2;
    const y0 = top + (1 - box.max.y) * height / 2, y1 = top + (1 - box.min.y) * height / 2;
    for (const { rect } of slots.values()) {
      if (rect.left < x1 && rect.right > x0 && rect.top < y1 && rect.bottom > y0) return false;
    }
    return true;
  }));
}

const stackSize = won => THREE.MathUtils.clamp(Math.floor(won) || 0, 0, 8);
function updateTokens(pool, counts, table) {
  const pockets = tokenPockets[counts?.length];
  // Retain only geometry, never the snapshot's DOM nodes.
  const slots = pockets && table.layoutSnapshot?.layout?.slots;
  const rect = pockets && table.layoutSnapshot?.canvasRect;
  const cache = pool.tokenLayout ??= {};
  if (cache.pockets !== pockets || cache.slots !== slots || cache.rect !== rect) {
    const next = pockets && visiblePockets(pockets, table.camera, slots, rect);
    if (next?.some((point, i) => stackSize(counts[i]) && point !== cache.positions?.[i])) cache.key = null;
    Object.assign(cache, { pockets, slots, rect, positions: next });
  }
  // Base nine encodes seat count and all six capped counts without allocating
  // a key string or retaining the caller's potentially mutable array.
  let key = pockets ? 1 : 0;
  if (pockets) for (const won of counts) key = key * 9 + stackSize(won);
  if (cache.key === key) return;
  cache.key = key;
  let count = 0;
  if (pockets) {
    const matrix = cache.matrix ??= new THREE.Matrix4();
    for (let seat = 0; seat < pockets.length; seat++) {
      if (!cache.positions[seat]) continue;
      const [x, z] = cache.positions[seat], levels = stackSize(counts[seat]);
      for (let level = 0; level < levels; level++) {
        const yaw = seat * 1.73 + level * 2.4;
        matrix.makeRotationY(yaw).setPosition(x + .012 * Math.sin(yaw), .352 + level * .052, z + .012 * Math.cos(yaw));
        for (const batch of pool.children) batch.setMatrixAt(count, matrix);
        count++;
      }
    }
  }
  pool.visible = count > 0;
  for (const batch of pool.children) {
    batch.count = count;
    if (count) batch.instanceMatrix.needsUpdate = true;
  }
}

function instances(source, plates) {
  const group = new THREE.Group();
  group.visible = plates;
  group.name = plates ? 'WizardCornerPlates' : 'WizardTrickTokenPool';
  // table_stage.py's L is at Blender (-X,-Y), i.e. glTF (-X,+Z).
  const corners = [[-5.7, 3.53, 0], [5.7, 3.53, Math.PI / 2], [5.7, -3.53, Math.PI], [-5.7, -3.53, -Math.PI / 2]];
  source.updateMatrixWorld(true);
  source.traverse(mesh => {
    if (!mesh.isMesh) return;
    const batch = new THREE.InstancedMesh(mesh.geometry, mesh.material, plates ? 4 : 48);
    batch.name = mesh.name;
    batch.receiveShadow = true;
    batch.count = plates ? 4 : 0;
    if (plates) corners.forEach(([x, z, yaw], i) => {
      const transform = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, .321, z * TABLE_DEPTH_SCALE);
      batch.setMatrixAt(i, transform.multiply(mesh.matrixWorld));
    });
    else batch.frustumCulled = false; // The empty pool has no permanent bounding sphere.
    group.add(batch);
  });
  return group;
}

function candleClusters(source, wrappers) {
  if (!source.getObjectByName('Flame')?.isMesh) throw Error('Missing flame mesh: Flame');
  return wrappers.map((wrapper, i) => {
    const visualRoot = new THREE.Group(), candle = source.clone(true);
    candle.scale.y = [1, .86, .78, 1.10][i];
    candle.rotation.y = [.15, 2.05, 4.1, 5.2][i];
    visualRoot.add(candle);
    const companions = [];
    if (i >= 2) {
      // Keep the votive independent of the main candle's height and yaw.
      const votive = source.clone(true);
      votive.name = `WizardCompanionCandle_${i}`;
      votive.scale.setScalar(.56);
      votive.rotation.y = i;
      votive.position.set(i === 2 ? .62 : -.62, 0, .26);
      visualRoot.add(votive);
      companions.push({ wrapper: votive, flame: votive.getObjectByName('Flame') });
    }
    return { wrapper, visualRoot, flame: candle.getObjectByName('Flame'), companions };
  });
}

function prepare(name, source, table) {
  let meshes = 0;
  source.traverse(object => {
    if (object.isLight || object.isCamera) throw Error(`Unexpected camera/light in ${name}`);
    if (object.isMesh) meshes++;
  });
  if (!meshes) throw Error(`Missing geometry in ${name}`);
  if (name === 'wizard_candle') {
    const candles = candleClusters(source, table.candles);
    return { candles, roots: candles.map(c => c.visualRoot) };
  }
  const plates = name === 'wizard_table_corner_plate';
  const root = plates || name === 'wizard_trick_token' ? instances(source, plates) : source.clone(true);
  const model = { root, roots: [root], accent: ACCENTS.find(item => item.asset === name) };
  if (name === 'wizard_orb_stand') {
    model.orb = root.getObjectByName('Orb');
    if (!model.orb?.isMesh) throw Error('Missing Orb mesh in wizard_orb_stand');
  }
  if (name === 'wizard_rune_lantern') {
    const glass = [];
    root.traverse(mesh => { if (mesh.isMesh && mesh.material.name.startsWith('Orb_jade')) glass.push(mesh); });
    if (!glass.length) throw Error('Missing lantern glass material');
    model.lantern = { root, glass };
  }
  if (name === 'wizard_card_casket') {
    root.scale.setScalar(.78);
    model.bounds = new THREE.Box3().setFromObject(root);
    if (model.bounds.isEmpty()) throw Error('Missing geometry in wizard_card_casket');
  }
  return model;
}

// Effects such as the rune and crystal animate their own opacity. Restore the
// unfaded values before each effect update, then composite the entrance once.
function fadeMaterials(roots) {
  const originals = new Map();
  for (const root of roots) root.traverse(mesh => {
    if (!mesh.material) return;
    for (const material of [mesh.material].flat()) {
      if (originals.has(material)) continue;
      const { opacity, transparent, depthWrite } = material;
      originals.set(material, { opacity, transparent, depthWrite });
      material.transparent = true;
      material.depthWrite = false;
      if (!transparent) material.needsUpdate = true;
    }
  });
  return {
    restoreOpacity() {
      for (const [material, original] of originals) material.opacity = original.opacity;
    },
    apply(fraction) {
      for (const [material, original] of originals) {
        original.opacity = material.opacity;
        material.opacity *= fraction;
        if (material.uniforms?.fade) material.uniforms.fade.value = fraction;
      }
    },
    finish(restoreOpacity = true) {
      for (const [material, original] of originals) {
        if (restoreOpacity) material.opacity = original.opacity;
        material.transparent = original.transparent;
        material.depthWrite = original.depthWrite;
        if (!original.transparent) material.needsUpdate = true;
        if (material.uniforms?.fade) material.uniforms.fade.value = 1;
      }
    },
  };
}

export class WizardTableAssets {
  constructor(table, options = {}) {
    this.table = table;
    this.scope = options.scope ?? 'full';
    this.library = new WizardAssetLibrary(options.loader, options.baseUrl);
    this.sharedTextures = options.sharedTextures ?? {};
    this.ownsTextures = !options.sharedTextures;
    this.yieldStep = options.yieldStep ?? frameYield;
    this.yieldCore = options.yieldCore ?? false;
    this.fadeDuration = options.fadeDuration ?? 210;
    this.models = new Map();
    this.fades = new Map();
    this.upload = Promise.resolve();
    this.workers = Array.from({ length: TIER2_CONCURRENCY }, () => Promise.resolve());
    this.disposed = false;
    this.status = 'idle';
    this.error = null;
    this.accents = [];
    this.lowPower = Boolean(table.low);
    this.originalOrb = table.orb;
    this.trim = table.architecture?.trim;
    this.surfaces = [table.tableSurface.slice(0, -1).filter(item => item !== this.trim), table.tableSurface.slice(-1)];
    this.fallbacks = new Map([table.tableInlay, table.book, table.orbStand, table.deck, ...table.candles]
      .map(wrapper => [wrapper, [...wrapper.children]]));
  }
  get hasActiveTransition() { return this.fades.size > 0 || Boolean(this.crystal?.hasActiveTransition); }
  get lod() { return this.lowPower ? 'low' : 'high'; }

  // In-flight decodes stay cached. A detached table cannot claim more work
  // or install a late model into the retained scene.
  suspend() {
    this.suspended = true;
    this.run = this.pending = null;
  }
  resume() {
    this.suspended = false;
    return this.load();
  }
  setScope(scope) {
    if (scope !== 'home' && scope !== 'full') throw new RangeError('Unknown table asset scope');
    if (this.disposed || this.scope === scope) return this.pending ?? Promise.resolve(false);
    this.scope = scope;
    // Retain installed meshes and in-flight decodes. Only the new queue may install them.
    this.run = this.pending = null;
    return this.load();
  }
  setLow(value) {
    if (this.disposed) return Promise.resolve(false);
    const low = Boolean(value);
    if (this.lowPower === low) return this.pending ?? this.load();
    this.lowPower = low;
    this.table.low = low;
    this.finishFades();
    // Invalidate queued work before starting the new generation. Keep live
    // essentials on screen until their individual replacements are decoded.
    this.run = null;
    this.pending = null;
    for (const name of TABLE_ASSETS) {
      const model = this.models.get(name);
      if (low && TIER2_ASSETS.includes(name) && !ESSENTIAL.includes(name)) this.remove(name);
      for (const lod of ['high', 'low']) if (model?.lod !== lod) this.library.evict(lod, name);
    }
    this.refreshEffects();
    return this.load();
  }
  load() {
    if (this.disposed || this.suspended) return Promise.resolve(false);
    if (this.pending) return this.pending;
    const lod = this.lod;
    const missing = name => this.models.get(name)?.lod !== lod;
    const core = TIER1_ASSETS.filter(missing);
    const queue = TIER2_ASSETS.filter(name =>
      (!(this.lowPower || this.scope === 'home') || HOME_SHOWCASE_ASSETS.includes(name)) && missing(name));
    if (!core.length && !queue.length) { this.status = 'ready'; return Promise.resolve(false); }
    const run = this.run = { lod };
    this.status = core.length ? 'loading' : 'tier1';
    this.error = null;
    const first = Promise.all(core.map(name => this.fetchModel(name, run, false))).then(() => {
      if (this.run !== run) return;
      this.status = TIER1_ASSETS.some(name => this.models.has(name)) ? 'tier1' : 'fallback';
    });
    // The four lanes also bound the number of in-flight requests across rapid
    // quality changes. Only the current generation may claim a new job.
    const work = async () => {
      while (this.run === run && queue.length) await this.fetchModel(queue.shift(), run, true);
    };
    this.workers = this.workers.map(worker => worker.then(work));
    this.pending = Promise.all([first, ...this.workers]).then(() => {
      if (this.run !== run) return false;
      if (this.status === 'fallback') {
        for (const name of TIER2_ASSETS) this.remove(name);
        this.refreshEffects();
        this.requestLayout();
        return false;
      }
      if (TIER1_ASSETS.some(missing)) return false;
      this.status = 'ready';
      return true;
    }).finally(() => { if (this.run === run) this.pending = null; });
    return this.pending;
  }
  async fetchModel(name, run, background) {
    const { lod } = run;
    try {
      const source = await this.library.load(name, { lod, canRequest: () => !this.suspended && (this.scope === 'full' || HOME_SHOWCASE_ASSETS.includes(name)) });
      if (this.run !== run) return;
      if (background || this.yieldCore) {
        // Serialize the yields so decoded models never install in a single burst.
        const step = this.upload.then(() => this.run === run && this.yieldStep());
        this.upload = step.catch(() => {});
        await step;
      }
      if (this.run !== run) return;
      const model = prepare(name, source, this.table);
      this.install(name, { ...model, lod });
    } catch (error) {
      if (this.run !== run) return;
      // A failed preparation has no installed record. An interrupted install
      // must also unwind its wrappers and effects before releasing the source.
      if (this.models.get(name)?.lod === lod) {
        this.remove(name);
        this.refreshEffects();
      } else this.library.evict(lod, name);
      this.error = error;
      console.warn(`Wizard asset ${name} unavailable, retaining the available stage.`, error);
    }
  }
  requestLayout() {
    const table = this.table;
    table.layoutKey = null;
    if (table.requestResize) table.requestResize();
    else { table.resize(); table.requestDraw(); }
  }
  install(name, model) {
    const { table, lowPower, sharedTextures } = this;
    const { root, roots, accent, candles, orb, lantern, bounds } = model;
    for (const visual of roots) visual.traverse(mesh => {
      if (mesh.isMesh) { mesh.castShadow = false; mesh.receiveShadow = true; }
    });
    model.pbr = enhanceTablePBRMaterials({ THREE, props: roots, lowPower, sharedTextures });
    if (name === 'wizard_table_carved_frame' || name === 'wizard_table_felt' || name === 'wizard_table_corner_plate') {
      finishJoinery(model.pbr.materials);
    }
    model.pbr.setEnvironment(this.environmentTexture);
    this.restoreFades();
    this.remove(name);
    if (lightingAssets.has(name)) this.releaseLighting();
    this.models.set(name, model);
    model.shadows = [];
    model.wrappers = [];
    const swap = (wrapper, visual) => {
      for (const child of this.fallbacks.get(wrapper)) child.removeFromParent();
      wrapper.add(visual);
      model.wrappers.push(wrapper);
    };
    const shadow = (wrapper, width, depth) => model.shadows.push({ wrapper, width, depth });
    if (name === 'wizard_table_carved_frame' || name === 'wizard_table_felt') {
      const felt = name === 'wizard_table_felt';
      root.name = felt ? 'WizardTableFelt' : 'WizardTableFrame';
      root.position.y = felt ? .3225 : -.395;
      root.scale.z = TABLE_DEPTH_SCALE;
      model.surface = this.surfaces[Number(felt)];
      // Keep a solid procedural underlay until the new surface is opaque.
      table.scene.add(root);
      this.syncSurfaces();
    } else if (name === 'wizard_table_rune_inlay') {
      root.position.y = .352;
      swap(table.tableInlay, root);
      this.rune = createRuneInlay({ THREE, inlay: root, state: table.trumpRingMaterial });
      this.rune.setEnvironment(this.environmentTexture);
    } else if (orb) {
      root.position.y = .405;
      swap(table.orbStand, root);
      table.orb = orb;
      this.crystal = createCrystalOrb({ THREE, orb, scene: table.scene, camera: table.camera });
      setMaterialEnvironment(this.crystal.shell, this.environmentTexture ?? null);
      shadow(root, 1.55);
    } else if (bounds) {
      root.name = 'WizardCardCasket';
      const center = bounds.getCenter(new THREE.Vector3());
      root.position.set(-center.x, 0, -center.z);
      swap(table.deck, root);
      this.casket = root;
      this.casketBottom = bounds.min.y;
      this.groundCasket();
      shadow(root, 1.46, 1.88);
    } else if (candles) {
      this.candles = candles;
      for (const { wrapper, visualRoot, companions } of candles) {
        swap(wrapper, visualRoot);
        shadow(visualRoot, 1.22);
        for (const companion of companions) shadow(companion.wrapper, 1.22);
      }
      this.flames = createWizardFlames({ THREE, candles, lowPower });
    } else if (lantern) {
      root.name = 'WizardLantern';
      root.position.set(.85, .36, -.30);
      table.candles[2].add(root);
      this.lantern = lantern;
      shadow(root, .83, .91);
    } else if (name === 'wizard_open_tome') {
      root.position.y = -.1625;
      swap(table.book, root);
      shadow(root, 1.65, 2.12);
    } else if (accent) {
      if (!this.accentProps) {
        this.accentProps = new THREE.Group();
        this.accentProps.name = 'WizardAccentProps';
        this.accentProps.visible = false;
        table.scene.add(this.accentProps);
      }
      root.name = name;
      root.position.set(...accent.position);
      root.rotation.y = accent.rotation;
      root.scale.setScalar(accent.hero);
      this.accentProps.add(root);
      this.accents.push({ ...accent, order: ACCENTS.indexOf(accent), wrapper: root });
      // Preserve fitting priority regardless of the order downloads finish.
      this.accents.sort((a, b) => a.order - b.order);
      if (name === 'wizard_astrolabe') this.astrolabe = {
        root, rings: root.getObjectByName('AstrolabeRings'), core: root.getObjectByName('AstrolabeCore'),
      };
      shadow(root, accent.width, accent.depth);
    } else {
      if (name === 'wizard_table_corner_plate') this.corners = root;
      else this.trickTokenPool = root;
      table.scene.add(root);
    }
    this.refreshEffects();
    if (!lowPower && !this.snap && this.fadeDuration) {
      this.fades.set(name, { model, start: table.animationTime ?? this.time ?? 0 });
    } else this.removeUnderlay(model);
    this.applyFades(table.animationTime ?? this.time ?? 0);
    this.requestLayout();
  }
  syncSurfaces() {
    this.table.tableSurface = ['wizard_table_carved_frame', 'wizard_table_felt']
      .flatMap((name, i) => this.models.get(name)?.root ?? this.surfaces[i]);
    if (this.trim) this.table.tableSurface.splice(-1, 0, this.trim);
  }
  releaseLighting() {
    // The rig replaces the lantern glass and glow sprite. Rebind an in-progress
    // fade to the new materials at its original time, including out-of-order loads.
    const fade = this.fades.get('wizard_rune_lantern');
    if (fade?.materials) {
      fade.materials.finish();
      fade.materials = null;
    }
    this.table.assetLighting?.dispose();
    this.table.assetLighting = null;
  }
  refreshEffects() {
    const { table, candles, lantern } = this;
    if (candles && !table.assetLighting) {
      table.assetLighting = createWizardLighting({ THREE, scene: table.scene, renderer: table.renderer,
        camera: table.camera, candles, orb: this.crystal ? table.orb : null, crystalEffect: this.crystal,
        lantern, legacyLights: table.legacyLights, shadows: false });
    }
    const entries = [...this.models.values()].flatMap(model => model.shadows);
    if (table.coins) entries.push({ wrapper: table.coins, width: 1.14, depth: .78, x: .28, z: .10 });
    if (this.contactShadows) this.contactShadows.setEntries(entries);
    else if (entries.length) this.contactShadows = createPropContactShadows({ THREE, scene: table.scene, entries });
  }
  remove(name) {
    const model = this.models.get(name);
    if (!model) return;
    this.models.delete(name);
    this.fades.get(name)?.materials?.finish();
    this.fades.delete(name);
    if (lightingAssets.has(name)) this.releaseLighting();
    if (model.candles) {
      this.flames?.dispose();
      this.flames = this.candles = null;
    }
    if (model.orb) {
      this.crystal?.dispose();
      this.crystal = null;
      this.table.orb = this.originalOrb;
    }
    if (model.lantern) this.lantern = null;
    if (model.bounds) this.casket = null;
    if (name === 'wizard_table_rune_inlay') { this.rune?.dispose(); this.rune = null; }
    if (name === 'wizard_table_corner_plate') this.corners = null;
    if (name === 'wizard_trick_token') {
      updateTokens(this.trickTokenPool, null);
      this.trickTokenPool = null;
    }
    if (name === 'wizard_astrolabe') this.astrolabe = null;
    if (model.accent) {
      this.accents = this.accents.filter(item => item.wrapper !== model.root);
      if (!this.accents.length) { this.accentProps?.removeFromParent(); this.accentProps = null; }
    }
    model.pbr.dispose();
    for (const root of model.roots) {
      root.removeFromParent();
      root.traverse(mesh => { if (mesh.isInstancedMesh) mesh.dispose(); });
    }
    for (const wrapper of model.wrappers) for (const child of this.fallbacks.get(wrapper)) wrapper.add(child);
    if (model.surface) {
      for (const child of model.surface) this.table.scene.add(child);
      this.syncSurfaces();
    }
    this.library.evict(model.lod, name);
  }
  removeUnderlay(model) {
    for (const child of model.surface ?? []) child.removeFromParent();
  }
  restoreFades() {
    for (const fade of this.fades.values()) fade.materials?.restoreOpacity();
  }
  finishFades() {
    for (const { model, materials } of this.fades.values()) {
      materials?.finish();
      this.removeUnderlay(model);
    }
    this.fades.clear();
  }
  applyFades(time) {
    for (const [name, fade] of this.fades) {
      const t = THREE.MathUtils.clamp((time - fade.start) / this.fadeDuration, 0, 1);
      if (t >= 1) {
        fade.materials?.finish(false);
        this.removeUnderlay(fade.model);
        this.fades.delete(name);
      } else {
        fade.materials ??= fadeMaterials(fade.model.orb ? [...fade.model.roots, this.crystal.pool] : fade.model.roots);
        fade.materials.apply(t * t * (3 - 2 * t));
      }
    }
  }
  groundCasket() {
    const wrapper = this.casket?.parent;
    if (!wrapper) return;
    wrapper.updateWorldMatrix(true, false);
    const matrix = wrapper.matrixWorld.elements;
    const height = .84 + .16 * (wrapper.userData.remainingRatio ?? 1);
    this.casket.scale.y = .78 * height;
    if (matrix[5]) this.casket.position.y = (.36 - matrix[13]) / matrix[5] - this.casketBottom * height;
  }
  update(options = {}) {
    if (this.disposed) return;
    const { lowPower = this.lowPower, reducedMotion = false, time = this.time ?? 0 } = options;
    this.snap = reducedMotion || options.paused;
    this.time = time;
    if (lowPower || this.snap) this.finishFades();
    else this.restoreFades();
    const showcase = this.scope === 'home';
    if (this.corners) this.corners.visible = !showcase && !lowPower;
    for (const candle of this.candles ?? []) {
      for (const companion of candle.companions) companion.wrapper.visible = !showcase;
    }
    const spacious = options.width > 850 && !options.compact && !lowPower && !options.homePortrait;
    if (this.trickTokenPool) {
      const show = !this.table.telemetry?.root.visible && spacious && options.mode === 'game' && !(options.height > options.width) && !this.table.phoneQuality;
      updateTokens(this.trickTokenPool, show ? options.trickCounts : null, this.table);
    }
    if (this.accentProps) {
      const gameView = (options.mode ?? this.table.mode ?? 'game') === 'game';
      const mobileGame = gameView && (options.height > options.width || options.width >= 640);
      this.accentProps.visible = !showcase && !lowPower && (spacious || mobileGame || !!options.homePortrait);
      for (const { wrapper, position, rotation, hero, game, home, fits } of this.accents) {
        wrapper.visible = this.accentProps.visible && (options.homePortrait ? !!home : spacious || fits !== false);
        // Mobile placement belongs to layoutDecorations. Leave it intact between frames.
        if (spacious) {
          wrapper.position.set(...position);
          wrapper.rotation.y = rotation;
          wrapper.scale.setScalar(gameView ? game : hero);
        }
      }
    }
    if (this.astrolabe?.root.visible && !options.paused) {
      const { rings, core } = this.astrolabe;
      const roundPhase = (options.round ?? 0) * Math.PI / 6 + (options.completedTricks ?? 0) * Math.PI / 30;
      const turn = roundPhase + (reducedMotion ? 0 : time * .00022);
      if (rings) rings.rotation.set(reducedMotion ? 0 : Math.sin(time * .00035) * .14, turn, 0);
      if (core) core.rotation.y = -turn * .65;
    }
    this.groundCasket();
    for (const model of this.models.values()) model.pbr.setLow(lowPower);
    const state = options.lowPower === lowPower ? options : { ...options, lowPower };
    this.rune?.update(state);
    this.flames?.update(state);
    if (this.crystal && !this.table.assetLighting) {
      const crystal = this.crystalOptions ??= {};
      Object.assign(crystal, state);
      crystal.visible = this.table.orbStand.visible;
      crystal.small = lowPower;
      this.crystal.update(crystal);
    }
    const summary = this.table.assetLighting?.update(state, showcase);
    this.contactShadows?.update();
    this.applyFades(time);
    return summary;
  }
  setEnvironment(texture) {
    if (this.disposed || this.environmentTexture === texture) return;
    this.environmentTexture = texture;
    for (const model of this.models.values()) model.pbr.setEnvironment(texture);
    this.rune?.setEnvironment(texture);
    if (this.crystal) setMaterialEnvironment(this.crystal.shell, texture);
  }
  dispose(textures = []) {
    if (this.disposed) return;
    this.disposed = true;
    this.status = 'disposed';
    this.run = this.pending = null;
    this.finishFades();
    this.contactShadows?.dispose();
    this.contactShadows = null;
    for (const name of this.models.keys()) this.remove(name);
    if (this.ownsTextures) textures = [...textures, ...Object.values(this.sharedTextures)];
    this.library.dispose([this.table.scene, ...this.fallbacks.keys()], textures);
    this.fallbacks.clear();
    this.environmentTexture = null;
  }
}
