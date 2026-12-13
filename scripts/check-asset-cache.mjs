import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ASSET_PREFIX, fingerprintModels, cacheArtifacts } from './asset-cache.mjs';
import { immutableAssetSet } from '../server/static-cache.js';

export function checkAssetCache(dist = 'dist', models = 'public/assets/wizard-v6') {
  const manifest = JSON.parse(readFileSync(resolve(dist, 'asset-cache-manifest.json')));
  const emitted = readdirSync(resolve(dist, 'assets/immutable'), { recursive: true })
    .map(name => `assets/immutable/${name}`).filter(path => statSync(resolve(dist, path)).isFile());
  const expected = cacheArtifacts(emitted);
  if (JSON.stringify(manifest) !== JSON.stringify(JSON.parse(expected.manifest))) throw Error('Asset cache manifest does not match emitted files.');
  if (readFileSync(resolve(dist, '_headers'), 'utf8') !== expected.headers) throw Error('Cloudflare cache headers do not match the asset manifest.');
  if (immutableAssetSet(manifest).size !== emitted.length) throw Error('Unversioned or unsupported file in immutable asset output.');
  const scripts = emitted.filter(path => path.endsWith('.js')).map(path => readFileSync(resolve(dist, path), 'utf8')).join('\n');
  const fingerprints = fingerprintModels(resolve(models));
  const wildcard = expected.headers.match(/^\/assets\/immutable\/wizard-v6-[a-f0-9]{16}\/\*$/gm);
  if (wildcard?.length !== 1 || expected.headers.includes('/assets/*') || expected.headers.includes('wizard-v5')) throw Error('Expected one versioned wizard wildcard.');
  const glbs = readdirSync(dist, { recursive: true }).filter(path => path.endsWith('.glb'));
  if (!fingerprints.length || glbs.length !== fingerprints.length) throw Error('Unexpected model count or duplicate unversioned models.');
  for (const model of fingerprints) {
    if (!manifest.immutable.includes(`/${model.fileName}`) || !readFileSync(resolve(dist, model.fileName)).equals(model.source)) throw Error(`Model bytes or cache identity mismatch: ${model.name}`);
    if (!scripts.includes('./' + model.fileName.slice(ASSET_PREFIX.length))) throw Error(`Built loader does not reference the versioned model: ${model.name}`);
  }
  return { immutable: emitted.length, models: fingerprints.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  console.log('Verified content-addressed model URLs, static cache manifest and Cloudflare headers:', checkAssetCache());
}
