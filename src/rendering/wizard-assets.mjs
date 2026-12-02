import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createWizardLighting } from './wizard-lighting.mjs';
import { enhanceTablePBRMaterials, setMaterialEnvironment } from './wizard-environment.mjs';
import { createPropContactShadows, createRuneInlay } from './wizard-effects.mjs';
import { createWizardFlames } from './wizard-flame.mjs';
import { wizardAssetURL } from './wizard-asset-url.mjs';

const CANDLES = [
  ['wizard_candle', 'Flame'],
  ['wizard_candle_085', 'wizard_candle_085_Flame'],
  ['wizard_candle_070', 'wizard_candle_070_Flame'],
  ['wizard_candle_135', 'wizard_candle_135_Flame'],
];
const ACCENTS = [
  { asset: 'wizard_potion_tray', position: [5.35, .36, -.15], rotation: -.35, game: .60, hero: .74, width: 1.62, depth: 1.62 },
  { asset: 'wizard_ink_quill', position: [-5.35, .36, .05], rotation: .45, game: .65, hero: .78, width: .84, depth: .84 },
  { asset: 'wizard_scroll', position: [-3.25, .36, -3.45], rotation: .18, game: .64, hero: .76, width: 1.38, depth: 1.74 },
];

const frameYield = () => globalThis.scheduler?.yield?.() ?? new Promise(resolve => setTimeout(resolve, 0));

function prepareTableModel(name, source) {
  const count = name === 'wizard_table_corner_plate' ? 4 : name === 'wizard_candle_070' ? 3 : 1;
  const roots = Array.from({ length: count }, () => {
    const root = source.clone(true);
    root.traverse(object => {
      if (object.isLight || object.isCamera) throw new Error(`Unexpected camera/light in ${name}`);
      if (object.isMesh) { object.castShadow = false; object.receiveShadow = true; }
    });
    return root;
  });
  const model = { roots };
  const [root] = roots;
  const candle = CANDLES.find(([asset]) => asset === name);
  if (candle) model.flames = roots.map(visual => {
    const flame = visual.getObjectByName(candle[1]);
    if (!flame?.isMesh) throw new Error(`Missing flame mesh: ${candle[1]}`);
    return flame;
  });
  if (name === 'wizard_orb_stand') {
    model.orb = root.getObjectByName('Orb');
    if (!model.orb?.isMesh) throw new Error('Missing Orb mesh in wizard_orb_stand');
  }
  if (name === 'wizard_rune_lantern') {
    model.lanternGlass = [];
    root.traverse(object => {
      if (object.isMesh && object.material.name.startsWith('Orb_jade')) model.lanternGlass.push(object);
    });
    if (!model.lanternGlass.length) throw new Error('Missing lantern glass material');
  }
  if (name === 'wizard_card_casket') {
    root.scale.setScalar(.78);
    model.bounds = new THREE.Box3().setFromObject(root);
    if (model.bounds.isEmpty()) throw new Error('Missing geometry in wizard_card_casket');
  }
  return model;
}

export const TABLE_ASSETS = Object.freeze([
  'wizard_table_carved_frame', 'wizard_table_felt', 'wizard_table_rune_inlay',
  'wizard_open_tome', 'wizard_orb_stand', 'wizard_table_corner_plate',
  'wizard_rune_lantern', 'wizard_card_casket', ...ACCENTS.map(({ asset }) => asset),
  ...CANDLES.map(([name]) => name),
]);

export const FIGURINE_ASSETS = Object.freeze({
  wizard: 'wizard_figurine_wizard',
  jester: 'wizard_figurine_jester',
});

/** Dispose shared resources once, including GLTF textures beyond material.map. */
export function disposeObjectResources(roots, extraTextures = [], disposed = new WeakSet()) {
  const resources = new Set(extraTextures);
  for (const root of roots) root?.traverse(object => {
    if (object.geometry) resources.add(object.geometry);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials.filter(Boolean)) {
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
    }
  });
  for (const resource of resources) {
    if (!resource || disposed.has(resource)) continue;
    disposed.add(resource);
    resource.dispose();
    // GLTFLoader uses ImageBitmap when available; texture.dispose alone does
    // not release its CPU pixels. Several textures may share one bitmap.
    const image = resource.isTexture && resource.source?.data;
    if (image?.close && !disposed.has(image)) { disposed.add(image); image.close(); }
  }
  return disposed;
}

/** Cache per table owner, never let a destroyed table poison another instance. */
export class WizardAssetLibrary {
  constructor(loader = new GLTFLoader(), baseUrl) {
    this.loader = loader; this.baseUrl = baseUrl;
    this.promises = new Map(); this.roots = new Set(); this.released = new WeakSet();
    this.disposed = false;
  }
  load(name, validate) {
    if (this.disposed) return Promise.reject(new Error('Wizard asset library disposed'));
    const url = wizardAssetURL(name, this.baseUrl);
    if (!this.promises.has(url)) {
      const promise = Promise.resolve().then(() => this.loader.loadAsync(url)).then(gltf => {
        const scenes = new Set([gltf.scene, ...(gltf.scenes ?? [])]);
        try {
          if (this.disposed) throw new Error('Wizard asset library disposed during load');
          if (!gltf.scene) throw new Error(`Missing GLTF scene: ${name}`);
          if (validate) for (const scene of scenes) validate(scene);
        } catch (error) {
          disposeObjectResources(scenes, [], this.released);
          throw error;
        }
        for (const scene of scenes) this.roots.add(scene);
        return gltf.scene;
      }).catch(error => {
        this.promises.delete(url); // A later explicit retry may recover a 404.
        throw error;
      });
      this.promises.set(url, promise);
    }
    return this.promises.get(url);
  }
  dispose(roots = [], textures = []) {
    this.disposed = true;
    disposeObjectResources([...roots, ...this.roots], textures, this.released);
    this.roots.clear(); this.promises.clear();
  }
  invalidate() {
    // Only called after all loads finished but validation/installation failed.
    // No cached resource is then attached to the table. A corrected GLB must
    // be fetched again, rather than retrying a permanently cached bad scene.
    disposeObjectResources(this.roots, [], this.released);
    this.roots.clear(); this.promises.clear();
  }
}

export class WizardTableAssets {
  constructor(table, options = {}) {
    this.table = table;
    this.library = new WizardAssetLibrary(options.loader, options.baseUrl);
    this.sharedTextures = options.sharedTextures ?? null;
    this.yieldStep = options.yieldStep ?? (typeof requestAnimationFrame === 'function' ? frameYield : null);
    this.retired = [];
    this.status = 'idle'; this.error = null; this.disposed = false;
  }
  load() {
    if (this.disposed || this.status === 'ready') return Promise.resolve(false);
    if (this.pending) return this.pending;
    this.status = 'loading'; this.error = null;
    let invalidModel = false;
    this.pending = Promise.allSettled(TABLE_ASSETS.map(async name => {
      const source = await this.library.load(name);
      if (this.disposed) return null;
      try { return [name, prepareTableModel(name, source)]; }
      catch (error) { invalidModel = true; throw error; }
    }))
      .then(async results => {
        if (this.disposed) return false;
        const failed = results.find(result => result.status === 'rejected');
        if (failed) {
          if (invalidModel) this.library.invalidate();
          throw failed.reason;
        }
        if (this.yieldStep) await this.yieldStep();
        if (this.disposed) return false;
        try { if (!await this.install(new Map(results.map(result => result.value)))) return false; }
        catch (error) { this.library.invalidate(); throw error; }
        if (this.disposed) return false;
        this.status = 'ready';
        // Invalidate layout even when dimensions have not changed: the newly
        // installed wrappers must receive the current responsive scale.
        this.table.layoutKey = null;
        this.table.resize();
        this.table.requestDraw();
        return true;
      }).catch(error => {
        if (!this.disposed) {
          this.status = 'fallback'; this.error = error;
          console.warn('Wizard table assets unavailable; keeping the procedural table and lights.', error);
        }
        return false;
      }).finally(() => { this.pending = null; });
    return this.pending;
  }
  async install(models) {
    const table = this.table;
    const root = name => models.get(name).roots[0];
    const frame = new THREE.Group(), felt = new THREE.Group();
    frame.name = 'WizardTableFrame'; felt.name = 'WizardTableFelt';
    frame.position.y = -.395; felt.position.y = .3225;
    frame.add(root('wizard_table_carved_frame')); felt.add(root('wizard_table_felt'));
    const corners = new THREE.Group(); corners.name = 'WizardCornerPlates';
    const plates = models.get('wizard_table_corner_plate').roots.values();
    for (const x of [-5.7, 5.7]) for (const z of [-3.53, 3.53]) {
      const plate = plates.next().value;
      plate.position.set(x, .321 - frame.position.y, z); corners.add(plate);
    }
    frame.add(corners);
    const inlay = root('wizard_table_rune_inlay'); inlay.position.y = .352;
    const book = root('wizard_open_tome'); book.position.y = -.1625;
    const casket = root('wizard_card_casket');
    casket.name = 'WizardCardCasket';
    const casketBounds = models.get('wizard_card_casket').bounds;
    const casketCenter = casketBounds.getCenter(new THREE.Vector3());
    casket.position.set(-casketCenter.x, 0, -casketCenter.z);
    const accentProps = new THREE.Group();
    accentProps.name = 'WizardAccentProps';
    accentProps.visible = false;
    const accents = ACCENTS.map(config => {
      const wrapper = root(config.asset);
      wrapper.name = config.asset;
      wrapper.position.set(...config.position);
      wrapper.rotation.y = config.rotation;
      wrapper.scale.setScalar(config.hero);
      wrapper.visible = false;
      accentProps.add(wrapper);
      return { ...config, wrapper };
    });
    const orbStand = root('wizard_orb_stand'); orbStand.position.y = .405;
    const { orb } = models.get('wizard_orb_stand');
    const candles = CANDLES.map(([name], i) => {
      const visualRoot = root(name), [flame] = models.get(name).flames;
      // A small companion votive makes each lower cluster visibly richer without
      // another download or light. It shares the nearby candle's warm pool.
      const companions = [];
      if (i >= 2) {
        const companionsModel = models.get('wizard_candle_070');
        const votive = companionsModel.roots[i - 1];
        votive.name = `WizardCompanionCandle_${i}`;
        votive.scale.setScalar(.6);
        votive.position.set(i === 2 ? .62 : -.62, 0, .26);
        visualRoot.add(votive);
        const companionFlame = companionsModel.flames[i - 1];
        companions.push({ wrapper: votive, flame: companionFlame });
      }
      return { wrapper: table.candles[i], visualRoot, flame, companions };
    });
    const lantern = root('wizard_rune_lantern');
    lantern.name = 'WizardLantern';
    const { lanternGlass } = models.get('wizard_rune_lantern');
    // Validate everything before detaching a single fallback object. Wrapper
    // identity is retained for layoutDecorations, tableProps and deck picking.
    const swaps = [[table.tableInlay, inlay], [table.book, book], [table.orbStand, orbStand], [table.deck, casket],
      ...candles.map(({ wrapper, visualRoot }) => [wrapper, visualRoot])];
    let priorChildren;
    let lighting, materials, rune, flames, contactShadows;
    try {
      materials = enhanceTablePBRMaterials({ THREE, frame, felt, lowPower: table.low, sharedTextures: this.sharedTextures,
        props: [book, orbStand, lantern, casket, accentProps, ...candles.map(({ visualRoot }) => visualRoot)] });
      this.pendingMaterials = materials;
      if (this.yieldStep) await this.yieldStep();
      if (this.disposed) return false;
      materials.setLow(table.low);
      priorChildren = swaps.map(([wrapper]) => [...wrapper.children]);
      swaps.forEach(([wrapper, root]) => { wrapper.clear(); wrapper.add(root); });
      // Reuse the left secondary candle wrapper, balancing the right-hand crystal.
      lantern.position.set(.85, 0, -.30); table.candles[2].add(lantern);
      rune = createRuneInlay({ THREE, inlay, state: table.trumpRingMaterial });
      rune.update({ lowPower: table.low });
      flames = createWizardFlames({ THREE, candles, lowPower: table.low });
      lighting = createWizardLighting({ THREE, scene: table.scene, renderer: table.renderer, camera: table.camera,
        candles, orb, lantern: { root: lantern, glass: lanternGlass },
        legacyLights: table.legacyLights, shadows: false });
      const entries = [
        ...candles.flatMap(({ visualRoot, companions }) => [visualRoot, ...companions.map(({ wrapper }) => wrapper)]
          .map(wrapper => ({ wrapper, width: 1.22 }))),
        { wrapper: book, width: 1.65, depth: 2.12 },
        { wrapper: orbStand, width: 1.55, depth: 1.55 },
        { wrapper: lantern, width: .83, depth: .91 },
        { wrapper: casket, width: 1.46, depth: 1.88 },
        { wrapper: table.coins, width: 1.14, depth: .78, x: .28, z: .10 },
        ...accents,
      ].filter(({ wrapper }) => wrapper);
      contactShadows = createPropContactShadows({ THREE, scene: table.scene, entries });
    } catch (error) {
      lighting?.dispose();
      materials?.dispose();
      rune?.dispose();
      flames?.dispose();
      contactShadows?.dispose();
      if (priorChildren) swaps.forEach(([wrapper], i) => { wrapper.clear(); wrapper.add(...priorChildren[i]); });
      throw error;
    } finally { this.pendingMaterials = null; }
    this.retired.push(...table.tableSurface, ...priorChildren.flat());
    for (const surface of table.tableSurface) table.scene.remove(surface);
    table.scene.add(frame, felt, accentProps);
    table.tableSurface = [frame, felt]; table.orb = orb;
    table.assetLighting = lighting;
    this.candles = candles; this.corners = corners;
    this.materials = materials; this.rune = rune; this.flames = flames;
    this.contactShadows = contactShadows;
    this.casket = casket; this.casketBottom = casketBounds.min.y;
    this.accentProps = accentProps; this.accents = accents;
    this.groundCasket();
    return true;
  }
  groundCasket() {
    const wrapper = this.casket?.parent;
    if (!wrapper) return;
    wrapper.updateWorldMatrix(true, false);
    const matrix = wrapper.matrixWorld.elements;
    // Layout owns the wrapper's scale and position. Correct the child so a
    // responsive scale about world Y=0 cannot bury the casket in the felt.
    if (matrix[5]) this.casket.position.y = (.36 - matrix[13]) / matrix[5] - this.casketBottom;
  }
  update(options = {}) {
    if (this.disposed) return;
    if (this.corners) this.corners.visible = !options.lowPower;
    if (this.accentProps) {
      this.accentProps.visible = options.width > 850 && !options.compact && !options.lowPower && !options.homePortrait;
      for (const { wrapper, hero, game } of this.accents) {
        wrapper.visible = this.accentProps.visible;
        if (wrapper.visible) wrapper.scale.setScalar(options.mode === 'game' ? game : hero);
      }
    }
    this.groundCasket();
    this.materials?.setLow(options.lowPower);
    this.rune?.update(options);
    this.flames?.update(options);
    const summary = this.table.assetLighting?.update(options);
    this.contactShadows?.update();
    return summary;
  }
  setEnvironment(texture) {
    if (!this.materials || this.disposed || this.environmentTexture === texture) return;
    this.environmentTexture = texture;
    this.materials.setEnvironment(texture);
    this.rune.setEnvironment(texture);
    const shell = this.table.assetLighting?.crystal?.shell;
    if (shell) setMaterialEnvironment(shell, texture);
  }
  dispose(textures = []) {
    if (this.disposed) return;
    this.disposed = true; this.status = 'disposed';
    this.table.assetLighting?.dispose();
    this.table.assetLighting = null;
    this.contactShadows?.dispose();
    this.flames?.dispose();
    this.rune?.dispose();
    this.pendingMaterials?.dispose();
    this.materials?.dispose();
    this.accentProps?.removeFromParent();
    this.library.dispose([this.table.scene, this.accentProps, ...this.retired], textures);
    this.casket?.removeFromParent();
    this.accentProps?.clear();
    this.retired = [];
  }
}
