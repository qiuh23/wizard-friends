import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { immutableAssetSet } from '../server/static-cache.js';

export const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';
export const ASSET_PREFIX = 'assets/immutable/';

// A single changed path or byte invalidates the whole LOD pair. Metadata,
// timestamps and unrelated application releases never affect this directory.
export function fingerprintModels(directory) {
  const digest = createHash('sha256');
  const models = readdirSync(directory, { recursive: true }).filter(path => path.endsWith('.glb')).sort().map(path => {
    if (!/^(?:high|low)\/[\w.-]+\.glb$/.test(path)) throw Error(`Unexpected wizard model path: ${path}`);
    const source = readFileSync(resolve(directory, path));
    digest.update(path).update(createHash('sha256').update(source).digest('hex'));
    return { name: path.slice(0, -4), source };
  });
  const bundle = 'wizard-v6-' + digest.digest('hex').slice(0, 16);
  return models.map(({ name, source }) => ({ name, source, fileName: `${ASSET_PREFIX}${bundle}/${name}.glb` }));
}

export function fingerprintAudio(directory) {
  const digest = createHash('sha256');
  const audio = readdirSync(directory).sort().map(name => {
    if (!/^[\w.-]+\.(?:webm|m4a)$/.test(name) || !statSync(resolve(directory, name)).isFile()) {
      throw Error('Unexpected audio path: ' + name);
    }
    const source = readFileSync(resolve(directory, name));
    digest.update(name).update(createHash('sha256').update(source).digest('hex'));
    return { name, source };
  });
  if (!audio.length) throw Error('Empty audio directory.');
  const bundle = 'audio-v1-' + digest.digest('hex').slice(0, 16);
  return audio.map(({ name, source }) => ({ name, source, fileName: ASSET_PREFIX + bundle + '/' + name }));
}

export function cacheArtifacts(fileNames) {
  const immutable = [...new Set(fileNames.filter(name => name.startsWith(ASSET_PREFIX)))].sort().map(name => `/${name}`);
  if (immutableAssetSet({ version: 1, immutable }).size !== immutable.length) throw Error('Only fingerprinted static files belong in immutable asset output.');
  const fixed = [['/', 'no-cache'], ['/index.html', 'no-cache'], ['/runtime-config.json', 'no-store'], ['/build-info.json', 'no-store'], ['/asset-cache-manifest.json', 'no-store']];
  // Only validated bundle directories collapse on Cloudflare. Node keeps exact paths.
  const rules = new Set();
  const bundles = new Map();
  for (const path of immutable) {
    const match = path.match(/^\/assets\/immutable\/(wizard|audio)-v\d+-[a-f0-9]+\//);
    if (!match) { rules.add(path); continue; }
    const [prefix, kind] = match;
    if (bundles.has(kind) && bundles.get(kind) !== prefix) throw Error('Only one ' + kind + ' bundle may be emitted.');
    bundles.set(kind, prefix);
    rules.add(prefix + '*');
  }
  const securityHeaders = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8').trimEnd();
  const securityRuleCount = (securityHeaders.match(/^(?:\/|https:\/\/)/gm) ?? []).length;
  if (rules.size + fixed.length + securityRuleCount > 100) throw Error('Asset cache headers exceed Cloudflare\'s 100 static-rule limit.');
  const cacheHeaders = [...fixed, ...Array.from(rules, path => [path, IMMUTABLE_CACHE])]
    .map(([path, policy]) => `${path}\n  Cache-Control: ${policy}`);
  const headers = [securityHeaders, ...cacheHeaders].join('\n\n') + '\n';
  return { headers, manifest: JSON.stringify({ version: 1, immutable }, null, 2) + '\n' };
}

export function assetCachePlugin() {
  let models, audio, publicDir;
  return {
    name: 'wizard-content-addressed-assets', apply: 'build',
    config(config) {
      publicDir = resolve(config.root || process.cwd(), 'public');
      models = fingerprintModels(resolve(publicDir, 'assets/wizard-v6'));
      audio = fingerprintAudio(resolve(publicDir, 'assets/audio'));
      // All emitted JS lives beside these files. Relative URLs resolved from
      // import.meta.url work on a subpath as well as the two production roots.
      const paths = Object.fromEntries(models.map(model => [model.name, `./${model.fileName.slice(ASSET_PREFIX.length)}`]));
      const audioPaths = Object.fromEntries(audio.map(item => [item.name, './' + item.fileName.slice(ASSET_PREFIX.length)]));
      return { define: { __WIZARD_ASSET_PATHS__: JSON.stringify(paths), __WIZARD_AUDIO_PATHS__: JSON.stringify(audioPaths) }, build: { copyPublicDir: false, rollupOptions: { output: {
        entryFileNames: `${ASSET_PREFIX}[name]-[hash].js`, chunkFileNames: `${ASSET_PREFIX}[name]-[hash].js`, assetFileNames: `${ASSET_PREFIX}[name]-[hash][extname]`,
      } } } };
    },
    buildStart() {
      // Keep public files available in dev without shipping unversioned copies.
      for (const fileName of readdirSync(publicDir, { recursive: true })) {
        if (fileName === '_headers' || fileName.startsWith('assets/wizard-v6/') || fileName.startsWith('assets/audio/')) continue;
        const path = resolve(publicDir, fileName);
        if (statSync(path).isFile()) this.emitFile({ type: 'asset', fileName, source: readFileSync(path) });
      }
      for (const { fileName, source } of [...models, ...audio]) this.emitFile({ type: 'asset', fileName, source });
    },
    generateBundle(_options, bundle) {
      const { headers, manifest } = cacheArtifacts(Object.keys(bundle));
      this.emitFile({ type: 'asset', fileName: '_headers', source: headers });
      this.emitFile({ type: 'asset', fileName: 'asset-cache-manifest.json', source: manifest });
    },
  };
}
