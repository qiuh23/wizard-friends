const LIGHT_PANELS = [
  [[3.5, 9.5, -6.5], [8, 6], '#5f8bb0', 1.4],
  [[-9, 2.8, -1.5], [7, 5], '#ffae52', 2.4],
  [[9, 2.4, -2], [6.5, 4.8], '#f29a42', 1.9],
  [[-2.8, 8.5, 2.2], [4.5, 4.5], '#ffdfa3', 1.35],
];

// Three uses scene.environmentIntensity for implicit scene maps. Bind the
// same baked texture explicitly where a material needs its own intensity.
export function setMaterialEnvironment(material, texture) {
  if (material.envMap === texture) return;
  material.envMap = texture;
  material.needsUpdate = true;
}

export function createWizardEnvironment({ THREE, scene, renderer }) {
  const original = scene.environment;
  let target, attempted = false, disposed = false;

  function setLow(low) {
    if (!disposed) scene.environment = low ? null : target?.texture ?? original;
  }

  function ensure({ lowPower = false, paused = false, lost = false } = {}) {
    if (disposed || lowPower || paused || lost || attempted ||
        typeof renderer.getContext !== 'function' || typeof THREE.PMREMGenerator !== 'function') return;
    const context = renderer.getContext();
    if (!context || context.isContextLost?.()) return;
    attempted = true;

    const previousTarget = renderer.getRenderTarget?.();
    const previousFace = renderer.getActiveCubeFace?.();
    const previousMipmap = renderer.getActiveMipmapLevel?.();
    const { autoClear, toneMapping } = renderer;
    const xrEnabled = renderer.xr?.enabled;
    const room = new THREE.Scene();
    room.background = new THREE.Color('#0b1418');
    const plane = (position, size, color, intensity = 1) => {
      // Unlit radiance is captured in linear HDR, including values above one.
      const material = new THREE.MeshBasicMaterial({ color, toneMapped: false });
      material.color.multiplyScalar(intensity);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...size), material);
      mesh.position.set(...position);
      room.add(mesh);
      return mesh;
    };
    let generator;
    try {
      for (const panel of LIGHT_PANELS) plane(...panel).lookAt(0, 0, 0);
      plane([0, -6, 0], [20, 20], '#18100b').rotation.x = -Math.PI / 2;
      generator = new THREE.PMREMGenerator(renderer);
      target = generator.fromScene(room, 0, .1, 30, { size: 128 });
      scene.environment = target.texture;
    } catch (error) {
      // A failed bake must leave the normal scene render on its original target.
      renderer.autoClear = autoClear;
      renderer.toneMapping = toneMapping;
      if (renderer.xr) renderer.xr.enabled = xrEnabled;
      renderer.setRenderTarget?.(previousTarget ?? null, previousFace, previousMipmap);
      throw error;
    } finally {
      generator?.dispose();
      for (const mesh of room.children) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      room.clear();
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    scene.environment = original;
    target?.dispose();
    target = undefined;
  }

  return { ensure, setLow, dispose, get texture() { return target?.texture; } };
}

const MAP_SIZE = 256;
const TAU = Math.PI * 2;

function normalTexture(THREE, heightAt, repeat, name) {
  const size = MAP_SIZE, height = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) height[y * size + x] = heightAt(x, y);
  const sample = (x, y) => height[((y + size) % size) * size + (x + size) % size];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = sample(x - 1, y) - sample(x + 1, y);
    const dy = sample(x, y - 1) - sample(x, y + 1);
    const length = Math.hypot(dx, dy, 1);
    const i = (y * size + x) * 4;
    data[i] = Math.round(127.5 * (1 + dx / length));
    data[i + 1] = Math.round(127.5 * (1 + dy / length));
    data[i + 2] = Math.round(127.5 * (1 + 1 / length));
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.name = name;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function roughnessTexture(THREE) {
  const size = MAP_SIZE, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const edge = Math.max(Math.abs((x + .5) * 2 / size - 1), Math.abs((y + .5) * 2 / size - 1));
    const value = Math.round(255 * (.86 + .10 * THREE.MathUtils.smoothstep(edge, .43, .99)));
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = value;
    data[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.name = 'Felt roughness';
  texture.channel = 1;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const surfaceIntensity = {
  Antique_brass: 1.35, Brass_highlight: 1.35,
  Staff_crystal: 1.45, Wizard_robe: .58, Wizard_cloak_trim: .70,
  Jester_plum: .64, Jester_teal: .64, Jester_gold_cloth: .90, Ivory_resin: .72,
  Walnut: .65, Dark_wood: .65, Wood_recess: .65,
  Felt_emerald: .30, Oxblood_leather: .55,
  Emerald_enamel: 1.45, Thread_olive: .38, Ivory_pages: .52, Arcane_ink: .45,
  Orb_jade: 1.5, Warm_wax: .46, Flame_emissive: .35,
  Bottle_emerald: 1.6, Bottle_amethyst: 1.6, Bottle_amber: 1.6,
};
const woodSurfaces = new Set(['Walnut', 'Dark_wood', 'Wood_recess']);

export function enhanceTablePBRMaterials({ THREE, frame, felt, props = [], lowPower = false, sharedTextures = null }) {
  const textures = sharedTextures ?? {};
  const clones = new Map(), assignments = [], feltGeometries = new Map();
  let needsFeltNormal = false, needsFeltRoughness = false, needsWoodNormal = false;
  let low, disposed = false;
  for (const root of [frame, felt, ...props]) root?.traverse(mesh => {
    if (!mesh.isMesh) return;
    const original = mesh.material;
    const enhance = material => {
      const name = material.name.split('.')[0];
      if (!material.isMeshStandardMaterial || !Object.hasOwn(surfaceIntensity, name)) return material;
      if (!clones.has(material)) {
        const clone = material.clone();
        clone.envMapIntensity = surfaceIntensity[name];
        if (clone.envMapIntensity === 1.35) {
          clone.roughness = THREE.MathUtils.clamp(clone.roughness, .30, .38);
        }
        if (name.startsWith('Bottle_')) {
          clone.roughness = .14;
          clone.metalness = .08;
          clone.emissive.copy(clone.color);
          clone.emissiveIntensity = .12;
        }
        const proceduralNormal = !material.normalMap && (name === 'Felt_emerald' || woodSurfaces.has(name));
        const proceduralRoughness = !material.roughnessMap && name === 'Felt_emerald';
        if (proceduralNormal && name === 'Felt_emerald') needsFeltNormal = true;
        if (proceduralNormal && woodSurfaces.has(name)) needsWoodNormal = true;
        if (proceduralRoughness) needsFeltRoughness = true;
        clones.set(material, { clone, name, proceduralNormal, proceduralRoughness });
      }
      return clones.get(material).clone;
    };
    const material = Array.isArray(original) ? original.map(enhance) : enhance(original);
    const list = Array.isArray(material) ? material : [material];
    if (list.every((item, i) => item === (Array.isArray(original) ? original[i] : original))) return;
    const needsFeltUV = (Array.isArray(original) ? original : [original]).some(item => {
      const surface = clones.get(item);
      return surface?.name === 'Felt_emerald' && (surface.proceduralNormal || surface.proceduralRoughness);
    });
    assignments.push({ mesh, original, geometry: mesh.geometry, needsFeltUV });
    mesh.material = material;
  });

  function setLow(value) {
    if (disposed || low === Boolean(value)) return;
    low = Boolean(value);
    if (!low) {
      if (needsFeltNormal && !textures.feltNormal) {
        textures.feltNormal = normalTexture(THREE, (x, y) => {
          const u = x * TAU / MAP_SIZE, v = y * TAU / MAP_SIZE;
          const grain = Math.imul(x + 1, 0x45d9f3b) ^ Math.imul(y + 1, 0x119de1f3);
          const noise = Math.imul(grain ^ grain >>> 16, 0x45d9f3b);
          return .22 * Math.sin(39 * u + 47 * v) + .17 * Math.sin(71 * u - 25 * v)
            + .19 * (noise >>> 0) / 0xffffffff;
        }, [16, 10], 'Felt fibers');
        textures.feltNormal.channel = 1;
      }
      if (needsFeltRoughness && !textures.feltRoughness) textures.feltRoughness = roughnessTexture(THREE);
      if (needsWoodNormal && !textures.woodNormal) {
        textures.woodNormal = normalTexture(THREE, (x, y) => {
          const u = x * TAU / MAP_SIZE, v = y * TAU / MAP_SIZE;
          const grain = v + .04 * Math.sin(2 * u + v) + .027 * Math.sin(3 * v - u);
          return .47 * Math.sin(29 * grain) + .19 * Math.sin(63 * grain + .8 * Math.sin(u));
        }, [4, 4], 'Walnut grain');
      }
    }
    for (const [original, { clone, name, proceduralNormal, proceduralRoughness }] of clones) {
      const isFelt = name === 'Felt_emerald';
      if (proceduralNormal) {
        clone.normalMap = low ? original.normalMap : isFelt ? textures.feltNormal : textures.woodNormal;
        if (low) clone.normalScale.copy(original.normalScale);
        else clone.normalScale.setScalar(isFelt ? .28 : .22);
      }
      if (proceduralRoughness) {
        clone.roughness = low ? original.roughness : 1;
        clone.roughnessMap = low ? original.roughnessMap : textures.feltRoughness;
      }
      if (proceduralNormal || proceduralRoughness) clone.needsUpdate = true;
    }
    for (const { mesh, geometry, needsFeltUV } of assignments) {
      if (!needsFeltUV) continue;
      if (!low && !feltGeometries.has(geometry)) {
        const clone = geometry.clone();
        clone.computeBoundingBox();
        const { min, max } = clone.boundingBox, positions = clone.attributes.position;
        const uv = new Float32Array(positions.count * 2);
        for (let i = 0; i < positions.count; i++) {
          uv[i * 2] = (positions.getX(i) - min.x) / (max.x - min.x || 1);
          uv[i * 2 + 1] = (max.z - positions.getZ(i)) / (max.z - min.z || 1);
        }
        clone.setAttribute('uv1', new THREE.BufferAttribute(uv, 2));
        feltGeometries.set(geometry, clone);
      }
      mesh.geometry = low ? geometry : feltGeometries.get(geometry);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const { mesh, original, geometry } of assignments) {
      mesh.material = original;
      mesh.geometry = geometry;
    }
    for (const { clone } of clones.values()) clone.dispose();
    for (const geometry of feltGeometries.values()) geometry.dispose();
    if (!sharedTextures) for (const texture of Object.values(textures)) texture.dispose();
  }

  setLow(lowPower);
  function setEnvironment(texture) {
    if (disposed) return;
    for (const [original, { clone }] of clones) setMaterialEnvironment(clone, texture ?? original.envMap);
  }

  const materials = new Set([...clones.values()].map(({ clone }) => clone));
  return { textures, materials, setLow, setEnvironment, dispose };
}
