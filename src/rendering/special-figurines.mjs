import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIGURINE_ASSETS, WizardAssetLibrary } from './wizard-assets.mjs';
import { enhanceTablePBRMaterials, setMaterialEnvironment } from './wizard-environment.mjs';

export const SPECIAL_FIGURINE_SCALE = .8;
export const FIGURINE_AURA_Y = .026;
export const FIGURINE_AURA_DURATION_MS = 550;
export const FIGURINE_REACTION_DURATION_MS = 720;
const crystalIntensity = .78;
const ice = new THREE.Color('#4bc8f5'), warm = new THREE.Color('#ffe3ad');
function react(group, age) {
  const { specialKind, crystalMaterials, jesterBells } = group.userData;
  const decay = (1 - age) ** 2;
  if (specialKind === 'wizard') {
    group.rotation.z = age === 1 ? 0 : .05 * Math.sin(age * Math.PI * 2) * (1 - age);
    const flare = Math.exp(-4 * age) * (1 - age);
    if (crystalMaterials) for (const material of crystalMaterials) {
      material.emissive.copy(ice).lerp(warm, flare);
      material.emissiveIntensity = THREE.MathUtils.lerp(material.emissiveIntensity, 1.75, flare);
    }
  } else {
    group.rotation.x = age === 1 ? 0 : .04 * Math.sin(age * 12) * decay;
    const swing = Math.sin(age * 26) * decay * .16;
    if (jesterBells) jesterBells.rotation.set(swing ? -.55 * swing : 0, 0, swing);
  }
}

function advanceEffect(effect, time, paused) {
  if (paused) { effect.lastTime = null; return; }
  if (effect.lastTime !== null) effect.elapsed += Math.max(0, time - effect.lastTime);
  effect.lastTime = time;
}
const auraZ = .10;
const auraColors = { wizard: '#6ad8ff', jester: '#df74c2' };
const key = new THREE.Vector3(-.35, .85, 1).normalize();
export function figurineShade(x, y, z) {
  return .64 + .36 * Math.max(0, x * key.x + y * key.y + z * key.z);
}
function sculpt(kind) {
  const parts = [];
  const add = (geometry, color, position, scale = [1, 1, 1], rotation = [0, 0, 0]) => {
    const source = geometry.index ? geometry.toNonIndexed() : geometry;
    if (source !== geometry) geometry.dispose();
    source.deleteAttribute('uv');
    source.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...scale)));
    const c = new THREE.Color(color), colors = new Float32Array(source.attributes.position.count * 3);
    const normals = source.attributes.normal;
    for (let i = 0; i < colors.length; i += 3) {
      const vertex = i / 3, shade = figurineShade(normals.getX(vertex), normals.getY(vertex), normals.getZ(vertex));
      colors[i] = c.r * shade; colors[i + 1] = c.g * shade; colors[i + 2] = c.b * shade;
    }
    source.setAttribute('color', new THREE.BufferAttribute(colors, 3)); parts.push(source);
  };
  const sphere = (r, color, position, scale) => add(new THREE.SphereGeometry(r, 8, 5), color, position, scale);
  const cone = (r, h, color, position, rotation) => add(new THREE.ConeGeometry(r, h, 8), color, position, undefined, rotation);
  const cylinder = (a, b, h, color, position, rotation) => add(new THREE.CylinderGeometry(a, b, h, 8), color, position, undefined, rotation);
  const skin = '#f4d4ae', gold = '#efd193', dark = '#24243d';
  sphere(.09, dark, [-.10, .07, .045], [1, .7, 1.45]);
  sphere(.09, dark, [.10, .07, .045], [1, .7, 1.45]);
  if (kind === 'wizard') {
    cylinder(.13, .25, .49, '#7c91dc', [0, .31, 0]);
    cylinder(.15, .16, .055, gold, [0, .40, 0]);
    cone(.16, .30, '#596eb4', [-.19, .40, 0], [0, 0, -.60]);
    cone(.16, .30, '#596eb4', [.19, .40, 0], [0, 0, .60]);
    sphere(.145, skin, [0, .65, .055]);
    cone(.12, .26, '#fff3da', [0, .51, .16], [0, 0, Math.PI]);
    cylinder(.22, .22, .035, '#596eb4', [0, .775, 0]);
    cone(.19, .39, '#7c91dc', [-.015, .965, 0], [0, 0, .13]);
    cylinder(.19, .20, .035, gold, [0, .79, 0]);
    cylinder(.022, .027, .81, '#92693f', [.29, .47, .05]);
    add(new THREE.OctahedronGeometry(.085), '#b9f1ff', [.29, .91, .05]);
    sphere(.045, skin, [.275, .42, .055]);
  } else {
    cylinder(.14, .17, .30, '#c17eaf', [0, .34, 0]);
    for (const sign of [-1, 1]) {
      cylinder(.065, .07, .25, sign < 0 ? '#66c3b3' : '#f1c97a', [sign * .10, .19, 0]);
      cylinder(.06, .075, .26, sign < 0 ? '#f1c97a' : '#66c3b3', [sign * .20, .43, 0], [0, 0, sign * 1.0]);
      sphere(.055, skin, [sign * .30, .49, .01]);
    }
    cylinder(.18, .09, .07, '#efe2bf', [0, .52, 0]);
    sphere(.145, skin, [0, .67, .015]);
    cylinder(.155, .16, .05, '#c17eaf', [0, .78, 0]);
    for (const sign of [-1, 1]) {
      cone(.12, .30, sign < 0 ? '#66c3b3' : '#c17eaf', [sign * .12, .87, 0], [0, 0, -sign * .62]);
      sphere(.045, gold, [sign * .21, .99, 0]);
    }
    cone(.09, .26, gold, [0, .88, -.055], [-.40, 0, 0]);
    sphere(.04, gold, [0, 1.01, -.11]);
    sphere(.038, '#c77878', [0, .66, .155]);
    for (const y of [.29, .39]) sphere(.025, gold, [0, y, .16]);
  }
  for (const x of [-.05, .05]) sphere(.022, dark, [x, .695, kind === 'wizard' ? .185 : .143], [1, 1.3, .65]);
  const geometry = mergeGeometries(parts); parts.forEach(part => part.dispose());
  geometry.computeBoundingBox(); geometry.computeBoundingSphere(); return geometry;
}

function validateFigurine(scene) {
  const bounds = new THREE.Box3(), meshBounds = new THREE.Box3();
  scene.updateWorldMatrix(true, true);
  scene.traverse(object => {
    if (object.isLight || object.isCamera) throw new Error('Unexpected camera/light in figurine');
    if (!object.isMesh) return;
    const geometry = object.geometry;
    const positions = geometry?.attributes.position;
    if (!positions?.count || (geometry.index?.count ?? positions.count) < 3) return;
    geometry.computeBoundingBox();
    bounds.union(meshBounds.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld));
  });
  if (bounds.isEmpty() || ![...bounds.min, ...bounds.max].every(Number.isFinite)) {
    throw new Error('Figurine has no mesh with finite bounds');
  }
}

const auraVertexShader = `
  varying vec2 ritualUV;
  void main() {
    ritualUV = uv * 2.0 - 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const auraFragmentShader = `
  varying vec2 ritualUV;
  uniform vec3 accent;
  uniform vec3 gold;
  uniform float opacity;
  float ring(float radius, float center, float width) {
    return 1.0 - smoothstep(width * 0.45, width, abs(radius - center));
  }
  void main() {
    float radius = length(ritualUV);
    float outer = ring(radius, 0.90, 0.04);
    float inner = ring(radius, 0.655, 0.035);
    float segment = 0.78539816;
    float angle = atan(ritualUV.y, ritualUV.x + 0.00001);
    float offset = mod(angle + segment * 0.5, segment) - segment * 0.5;
    float diamond = abs(radius - 0.78) / 0.055 + abs(offset) / 0.052;
    float runes = 1.0 - smoothstep(0.55, 1.0, diamond);
    float core = 0.24 * pow(1.0 - smoothstep(0.0, 0.78, radius), 2.0);
    float goldWeight = max(outer, runes * 0.8);
    gl_FragColor = vec4(mix(accent, gold, goldWeight),
      opacity * max(goldWeight, max(inner * 0.74, core)));
    #include <colorspace_fragment>
  }
`;

export class SpecialFigurines {
  constructor({ loader, baseUrl, onReady, sharedTextures, canRequest, lod = 'high' } = {}) {
    this.lod = lod;
    this.loader = loader;
    this.baseUrl = baseUrl;
    this.onReady = onReady;
    this.canRequest = canRequest;
    this.ownedTextures = sharedTextures == null ? {} : null;
    this.sharedTextures = sharedTextures ?? this.ownedTextures;
    this.geometries = new Map();
    this.sources = new Map();
    this.templates = new Map();
    this.instances = new Map();
    this.auras = new Set();
    this.activeAuras = new Map();
    this.activeReactions = new Map();
    this.disposed = false;
  }
  load({ lowPower = false } = {}) {
    if (this.disposed || this.sources.size === Object.keys(FIGURINE_ASSETS).length) return Promise.resolve(false);
    if (this.pending) return this.pending;
    this.library ??= new WizardAssetLibrary(this.loader, this.baseUrl);
    const missing = Object.entries(FIGURINE_ASSETS).filter(([kind]) => !this.sources.has(kind));
    this.pending = Promise.allSettled(missing.map(async ([kind, name]) => {
      let source;
      try {
        source = await this.library.load(name, { lod: lowPower ? 'low' : this.lod, validate: validateFigurine, canRequest: this.canRequest });
      } catch (error) {
        if (!this.disposed && this.canRequest?.() !== false) console.warn(`Wizard figurine ${kind} unavailable; keeping the procedural miniature.`, error);
        return false;
      }
      if (this.disposed) return false;
      this.sources.set(kind, source);
      if (!lowPower && kind === 'wizard') this.prepareTemplate(kind, source);
      this.onReady?.();
      return true;
    })).then(results => results.some(result => result.value === true))
      .finally(() => { this.pending = null; });
    return this.pending;
  }
  create(kind, { lowPower = false } = {}) {
    if (this.disposed || !Object.hasOwn(FIGURINE_ASSETS, kind)) return null;
    const source = !lowPower && this.sources.get(kind);
    const instance = source ? this.createGLB(kind, source) : this.createProcedural(kind);
    instance.name = `SpecialFigurine_${kind}`;
    instance.userData.specialKind = kind;
    instance.userData.isGLBFigurine = Boolean(source);
    return instance;
  }
  hasModel(kind) { return this.sources.has(kind); }
  createProcedural(kind) {
    if (!this.geometries.has(kind)) this.geometries.set(kind, sculpt(kind));
    // Local vertex shading keeps the lightweight fallback readable in dim light.
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: false });
    const mesh = new THREE.Mesh(this.geometries.get(kind), material);
    mesh.castShadow = mesh.receiveShadow = false;
    this.instances.set(mesh, null);
    return mesh;
  }
  prepareTemplate(kind, source) {
    if (this.templates.has(kind)) return this.templates.get(kind);
    const root = source.clone(true);
    root.traverse(object => {
      if (object.isMesh) object.castShadow = object.receiveShadow = false;
    });
    const pbr = enhanceTablePBRMaterials({ THREE, props: [root], sharedTextures: this.sharedTextures });
    pbr.setEnvironment(this.environmentTexture);
    const template = { root, pbr };
    this.templates.set(kind, template);
    return template;
  }
  createGLB(kind, source) {
    const { root, pbr } = this.prepareTemplate(kind, source);
    const group = new THREE.Group(), clones = new Map();
    group.add(root.clone(true));
    const cloneMaterial = material => {
      if (!pbr.materials.has(material)) return material;
      if (!clones.has(material)) clones.set(material, material.clone());
      return clones.get(material);
    };
    group.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMaterial) : cloneMaterial(mesh.material);
    });
    const setEnvironment = texture => {
      for (const [template, material] of clones) setMaterialEnvironment(material, texture ?? template.envMap);
    };
    setEnvironment(this.environmentTexture);
    if (kind === 'jester') {
      Object.defineProperty(group.userData, 'jesterBells', { value: group.getObjectByName('JesterBells') });
    }
    const crystalMaterials = new Set();
    if (kind === 'wizard') group.getObjectByName('StaffCrystal')?.traverse(mesh => {
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (material.name.split('.')[0] !== 'Staff_crystal' || !material.emissive) continue;
        material.emissive.set('#4bc8f5');
        material.emissiveIntensity = crystalIntensity;
        crystalMaterials.add(material);
      }
    });
    if (crystalMaterials.size) {
      group.userData.crystalPhase = this.instances.size * 1.7;
      // Three serializes enumerable userData when cloning Object3D.
      Object.defineProperty(group.userData, 'crystalMaterials', { value: crystalMaterials });
    }
    this.instances.set(group, { setEnvironment, dispose() {
      for (const material of clones.values()) material.dispose();
    } });
    return group;
  }
  setEnvironment(texture) {
    if (this.disposed || this.environmentTexture === texture) return;
    this.environmentTexture = texture;
    for (const { pbr } of this.templates.values()) pbr.setEnvironment(texture);
    for (const pbr of this.instances.values()) pbr?.setEnvironment(texture);
  }
  createAura(kind) {
    if (this.disposed || !Object.hasOwn(auraColors, kind)) return null;
    this.auraGeometry ??= new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false,
      uniforms: {
        accent: { value: new THREE.Color(auraColors[kind]) },
        gold: { value: new THREE.Color('#f2d27e') },
        opacity: { value: 0 },
      },
      vertexShader: auraVertexShader, fragmentShader: auraFragmentShader,
    });
    const aura = new THREE.Mesh(this.auraGeometry, material);
    aura.name = `SpecialFigurineAura_${kind}`;
    aura.position.set(0, FIGURINE_AURA_Y, auraZ);
    aura.renderOrder = 1;
    aura.visible = false;
    this.auras.add(aura);
    return aura;
  }
  triggerAura(aura, time) {
    if (!this.auras.has(aura) || this.auraDisabled || this.paused) return;
    aura.scale.setScalar(.48);
    aura.rotation.y = 0;
    aura.material.uniforms.opacity.value = 0;
    aura.visible = true;
    this.activeAuras.set(aura, { lastTime: time, elapsed: 0 });
  }
  triggerReaction(group, time) {
    if (!this.instances.has(group) || this.auraDisabled || this.paused) return;
    this.activeReactions.set(group, { lastTime: time, elapsed: 0 });
    react(group, 0);
  }
  get hasActiveEffects() { return this.activeAuras.size > 0 || this.activeReactions.size > 0; }
  get hasActiveAuras() { return this.hasActiveEffects; }
  update({ time = 0, lowPower = false, reducedMotion = false, paused = false } = {}) {
    this.auraDisabled = lowPower || reducedMotion;
    this.paused = paused;
    if (this.auraDisabled || !paused) {
      for (const group of this.instances.keys()) {
        const { crystalMaterials, crystalPhase } = group.userData;
        if (!crystalMaterials) continue;
        const intensity = this.auraDisabled ? crystalIntensity
          : .68 + .34 * (.5 + .5 * Math.sin(time * .0028 + crystalPhase));
        for (const material of crystalMaterials) material.emissiveIntensity = intensity;
      }
    }
    for (const [group, reaction] of this.activeReactions) {
      advanceEffect(reaction, time, paused);
      if (this.auraDisabled || reaction.elapsed >= FIGURINE_REACTION_DURATION_MS) {
        react(group, 1);
        this.activeReactions.delete(group);
      } else if (!paused) react(group, reaction.elapsed / FIGURINE_REACTION_DURATION_MS);
    }
    for (const [aura, pulse] of this.activeAuras) {
      advanceEffect(pulse, time, paused);
      if (!this.auraDisabled && paused) continue;
      if (this.auraDisabled || pulse.elapsed >= FIGURINE_AURA_DURATION_MS) {
        aura.material.uniforms.opacity.value = 0;
        aura.visible = false;
        this.activeAuras.delete(aura);
        continue;
      }
      const age = pulse.elapsed / FIGURINE_AURA_DURATION_MS;
      aura.scale.setScalar(.48 + .36 * (1 - (1 - age) ** 2));
      aura.rotation.y = .45 * age;
      aura.material.uniforms.opacity.value = THREE.MathUtils.smoothstep(age, 0, .12) * (1 - age) ** 1.8;
    }
  }
  release(instance) {
    if (!this.instances.has(instance)) return;
    if (this.activeReactions.delete(instance)) {
      react(instance, 1);
      for (const material of instance.userData.crystalMaterials ?? []) material.emissiveIntensity = crystalIntensity;
    }
    instance.removeFromParent();
    const pbr = this.instances.get(instance);
    if (pbr) pbr.dispose();
    else instance.material.dispose();
    this.instances.delete(instance);
  }
  releaseAura(aura) {
    if (!this.auras.delete(aura)) return;
    aura.removeFromParent();
    this.activeAuras.delete(aura);
    aura.material.dispose();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const instance of this.instances.keys()) this.release(instance);
    for (const aura of this.auras) this.releaseAura(aura);
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.geometries.clear();
    this.auraGeometry?.dispose();
    for (const { pbr } of this.templates.values()) pbr.dispose();
    this.templates.clear();
    for (const texture of new Set(Object.values(this.ownedTextures ?? {}))) texture.dispose();
    this.library?.dispose();
    this.sources.clear();
    this.environmentTexture = null;
  }
}
