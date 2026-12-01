import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const wizardAssetDirectory = new URL('../../public/assets/wizard-v5/', import.meta.url);

// Parse the real meshes and material bindings without a browser image decoder.
const loader = new GLTFLoader();
loader.register(() => ({ name: 'CPU_ONLY_TEXTURES', loadTexture: async () => new THREE.Texture() }));

export async function readWizardGLB(name) {
  const bytes = await readFile(new URL(`${name}.glb`, wizardAssetDirectory));
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { ...(await loader.parseAsync(data, '')), bytes };
}
