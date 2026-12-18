import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { wizardAssetURL } from './wizard-asset-url.mjs';

export async function createWizardGLTFLoader() {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Node provides fetch but lacks the DOM ProgressEvent used by Three's
  // FileLoader. v6 models are self-contained and need no external dependency URL.
  if (typeof ProgressEvent === 'undefined') {
    loader.loadAsync = async url => {
      const response = await fetch(url);
      if (!response.ok) throw Error(`Wizard GLB request failed: ${response.status}`);
      return loader.parseAsync(await response.arrayBuffer(), '');
    };
  }
  return loader;
}

// Snapshot decoded resources before a caller replaces any materials. Several
// primitives, scenes, or even different textures can share the same storage.
function resourcesOf(roots, extras = []) {
  const resources = new Set(extras);
  for (const root of roots) root?.traverse(object => {
    if (object.isInstancedMesh) resources.add(object);
    if (object.geometry && !object.isSprite) resources.add(object.geometry);
    for (const material of [object.material].flat()) {
      if (!material) continue;
      resources.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value);
      for (const uniform of Object.values(material.uniforms ?? {})) {
        if (uniform.value?.isTexture) resources.add(uniform.value);
      }
    }
  });
  for (const resource of resources) {
    const image = resource?.isTexture && resource.source?.data;
    if (image?.close) resources.add(image);
  }
  return resources;
}

function release(resources, disposed, retained) {
  for (const item of resources) {
    if (!item || disposed.has(item) || retained?.has(item)) continue;
    disposed.add(item);
    if (item.dispose) item.dispose();
    else item.close();
  }
  return disposed;
}

export function disposeObjectResources(roots, extras = [], disposed = new WeakSet()) {
  return release(resourcesOf(roots, extras), disposed);
}

export class WizardAssetLibrary {
  constructor(loader, baseUrl) {
    this.loader = loader;
    this.baseUrl = baseUrl;
    this.entries = new Map();
    this.released = new WeakSet();
  }
  load(name, options = {}) {
    if (this.disposed) return Promise.reject(new Error('Wizard asset library disposed'));
    const { lod = 'high', validate, canRequest } = typeof options === 'function' ? { validate: options } : options;
    const url = wizardAssetURL(name, this.baseUrl, { lod });
    const key = lod + ':' + url;
    const cached = this.entries.get(key);
    if (cached) return cached.promise;
    const entry = { name, lod };
    this.entries.set(key, entry);
    this.loader ??= createWizardGLTFLoader();
    entry.promise = Promise.resolve(this.loader).then(loader => {
      // Meshopt initialization can outlive the room that asked for this URL.
      if (canRequest && !canRequest()) throw Error('Wizard asset load suspended');
      return loader.loadAsync(url);
    }).then(gltf => {
      const scenes = new Set([gltf.scene, ...(gltf.scenes ?? [])]);
      entry.resources = resourcesOf(scenes);
      if (this.entries.get(key) !== entry) throw Error('Wizard asset disposed during load');
      if (!gltf.scene) throw Error(`Missing GLTF scene: ${name}`);
      if (validate) for (const scene of scenes) validate(scene);
      return gltf.scene;
    }).catch(error => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
      if (entry.resources) this.release(entry);
      throw error;
    });
    return entry.promise;
  }
  release(entry) {
    const retained = new Set();
    for (const other of this.entries.values()) {
      for (const resource of other.resources ?? []) retained.add(resource);
    }
    release(entry.resources, this.released, retained);
  }
  evict(lod, name) {
    for (const [key, entry] of this.entries) {
      if (entry.lod !== lod || (name && entry.name !== name)) continue;
      this.entries.delete(key);
      if (entry.resources) this.release(entry);
    }
  }
  dispose(roots = [], textures = []) {
    this.disposed = true;
    for (const entry of this.entries.values()) if (entry.resources) release(entry.resources, this.released);
    this.entries.clear();
    disposeObjectResources(roots, textures, this.released);
  }
}
