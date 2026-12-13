import { readFile } from 'node:fs/promises';
import { createWizardGLTFLoader } from '../../src/rendering/wizard-asset-library.mjs';

export const wizardAssetDirectory = new URL('../../public/assets/wizard-v6/', import.meta.url);
const loader = await createWizardGLTFLoader();

export async function readWizardGLB(name, lod = 'high') {
  const bytes = await readFile(new URL(`${lod}/${name}.glb`, wizardAssetDirectory));
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return { ...(await loader.parseAsync(data, '')), bytes };
}
