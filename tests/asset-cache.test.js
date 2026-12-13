import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { fingerprintAudio, fingerprintModels, cacheArtifacts, assetCachePlugin, IMMUTABLE_CACHE } from '../scripts/asset-cache.mjs';
import { checkAssetCache } from '../scripts/check-asset-cache.mjs';
import { wizardAssetURL } from '../src/rendering/wizard-asset-url.mjs';
import { immutableAssetSet, staticCacheHeaders, matchesETag } from '../server/static-cache.js';
import { createServer } from '../server/index.js';
import worker from '../worker/index.js';

async function directory(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'wizard-cache-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('one model byte invalidates the entire deterministic dual-LOD directory', async t => {
  const dir = await directory(t);
  for (const lod of ['low', 'high']) await mkdir(join(dir, lod));
  await writeFile(join(dir, 'high/a.glb'), 'first model'); await writeFile(join(dir, 'low/a.glb'), 'second model');
  const before = fingerprintModels(dir);
  await writeFile(join(dir, 'high/a.glb'), 'first model');
  assert.deepEqual(fingerprintModels(dir), before);
  await writeFile(join(dir, 'high/a.glb'), 'updated first model');
  const after = fingerprintModels(dir);
  assert.notEqual(after[0].fileName, before[0].fileName);
  assert.notEqual(after[1].fileName, before[1].fileName);
  assert.match(after[0].fileName, /wizard-v6-[a-f0-9]{16}\/high\/a\.glb$/);
});

test('audio fingerprints include sorted names and bytes, rejecting empty or unexpected inputs', async t => {
  const dir = await directory(t);
  assert.throws(() => fingerprintAudio(dir), /Empty audio/);
  await writeFile(join(dir, 'b.webm'), 'opus');
  await writeFile(join(dir, 'a.m4a'), 'aac');
  const first = fingerprintAudio(dir);
  assert.deepEqual(first.map(asset => asset.name), ['a.m4a', 'b.webm']);
  assert.deepEqual(fingerprintAudio(dir), first);
  await writeFile(join(dir, 'a.m4a'), 'changed');
  const second = fingerprintAudio(dir);
  for (const [i, asset] of second.entries()) {
    assert.match(asset.fileName, /^assets\/immutable\/audio-v1-[a-f0-9]{16}\//);
    assert.notEqual(asset.fileName, first[i].fileName);
  }
  await writeFile(join(dir, 'b 2.webm'), 'opus');
  assert.throws(() => fingerprintAudio(dir), /Unexpected audio/);
});

test('model loader uses versioned module-relative URLs, retaining explicit custom and dev paths', () => {
  const paths = { candle: './candle-abcdef12.glb' };
  for (const base of ['https://example.test/', 'https://example.test/game/']) {
    assert.equal(wizardAssetURL('candle', undefined, paths, `${base}assets/immutable/table-01234567.js`), `${base}assets/immutable/candle-abcdef12.glb`);
  }
  assert.equal(wizardAssetURL('candle', '/custom/', paths), '/custom/candle.glb');
  assert.equal(wizardAssetURL('candle'), '/assets/wizard-v6/high/candle.glb');
  const moduleURL = 'https://example.test/game/assets/immutable/table-01234567.js';
  const file = './wizard-v6-0123456789abcdef/low/candle.glb';
  const options = { lod: 'low', paths: { 'low/candle': file }, moduleURL };
  assert.equal(wizardAssetURL('candle', undefined, options), new URL(file, moduleURL).href);
  for (const base of ['/custom', '/custom/low/', '/custom/low']) assert.equal(wizardAssetURL('candle', base, options), '/custom/low/candle.glb');
  assert.equal(wizardAssetURL('candle', '/assets/wizard-v6/'), '/assets/wizard-v6/high/candle.glb');
  assert.throws(() => wizardAssetURL('candle', undefined, { lod: '../' }), /LOD/);
});

test('Cloudflare applies security headers globally and immutable caching to exact fingerprinted files', () => {
  const path = 'assets/immutable/main-abcdef12.js';
  const { headers, manifest } = cacheArtifacts([path, path, 'index.html', 'assets/wizard-v5/candle.glb']);
  assert.deepEqual(JSON.parse(manifest).immutable, [`/${path}`]);
  assert.ok(headers.includes(`/${path}\n  Cache-Control: ${IMMUTABLE_CACHE}`));
  assert.ok(headers.includes('/index.html\n  Cache-Control: no-cache'));
  for (const name of ['runtime-config', 'build-info', 'asset-cache-manifest']) assert.ok(headers.includes(`/${name}.json\n  Cache-Control: no-store`));
  const [security, ...cacheRules] = headers.trimEnd().split('\n\n');
  assert.equal(security, '/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY');
  assert.doesNotMatch(cacheRules.join('\n'), /\*|wizard-v5|api\//);
  for (const file of ['index-abcdef12.html', 'runtime-abcdef12.json', 'fixed.glb', 'wizard-v6-abc/high/a.glb', 'wizard-v5-0123456789abcdef/low/a.glb', 'wizard-v6-0123456789abcdef/low/a.js']) assert.throws(() => cacheArtifacts([`assets/immutable/${file}`]), /Only fingerprinted/);
  const model = 'assets/immutable/wizard-v6-0123456789abcdef/high/a.glb';
  assert.throws(() => cacheArtifacts([model, model.replace('0123', 'abcd')]), /one wizard bundle/);
  const audio = 'assets/immutable/audio-v1-0123456789abcdef/a.m4a';
  assert.throws(() => cacheArtifacts([audio, audio.replace('0123', 'abcd')]), /one audio bundle/);
  for (const path of ['audio-v1-0123456789abcdef.webm', 'audio-v1-123/a.webm', 'audio-v1-0123456789abcdef/a.js']) {
    assert.throws(() => cacheArtifacts(['assets/immutable/' + path]), /Only fingerprinted/);
  }
  const files = Array.from({ length: 95 }, (_, i) => `assets/immutable/${i}-abcdef12.js`);
  assert.equal(cacheArtifacts(files.slice(1)).headers.match(/^\/.*$/gm).length, 100);
  assert.throws(() => cacheArtifacts(files), /100/);
});

test('manifest cannot turn HTML, dynamic configuration or unversioned files into immutable assets', () => {
  const good = '/assets/immutable/wizard-v6-0123456789abcdef/low/candle.glb';
  const paths = [good, '/index.html', '/runtime-config.json', '/assets/wizard-v5/candle.glb', '/assets/immutable/index-abcdef12.html', '/assets/immutable/runtime-abcdef12.json', '/assets/immutable/../index-abcdef12.js'];
  assert.deepEqual([...immutableAssetSet({ version: 1, immutable: paths })], [good]);
  assert.equal(immutableAssetSet({ version: 2, immutable: [good] }).size, 0);
  assert.equal(staticCacheHeaders('/index.html', 'page', new Set()).ETag, staticCacheHeaders('/index.html', 'page', new Set()).ETag);
  assert.notEqual(staticCacheHeaders('/index.html', 'page', new Set()).ETag, staticCacheHeaders('/index.html', 'new page', new Set()).ETag);
});

test('conditional cache comparison handles weak validators, lists and wildcard', () => {
  for (const input of ['"abc"', 'W/"abc"', '"old", W/"abc"', '*']) assert.equal(matchesETag(input, '"abc"'), true);
  for (const input of [undefined, 'abc', '"old"', 'w/"abc"']) assert.equal(matchesETag(input, '"abc"'), false);
});

test('production Vite builds preserve unchanged URLs and invalidate both LODs after a model change', async t => {
  const dir = await directory(t);
  const models = join(dir, 'public/assets/wizard-v6');
  for (const lod of ['high','low']) await mkdir(join(models, lod), { recursive: true });
  await writeFile(join(models, 'high/candle.glb'), 'model a'); await writeFile(join(models, 'low/table.glb'), 'model b');
  await writeFile(join(dir, 'index.html'), '<script type="module" src="/main.js"></script>');
  const audio = join(dir, 'public/assets/audio');
  await mkdir(audio);
  for (const {name} of fingerprintAudio('public/assets/audio')) await writeFile(join(audio, name), name);
  await writeFile(join(dir, 'main.js'), 'window.assetPaths = [__WIZARD_ASSET_PATHS__, __WIZARD_AUDIO_PATHS__];');
  const compile = async () => {
    const result = await build({ root: dir, configFile: false, logLevel: 'silent', base: './', plugins: [assetCachePlugin()], build: { write: false } });
    return new Map(result.output.map(output => [output.fileName, output.type === 'asset' ? output.source : output.code]));
  };
  const first = await compile(), second = await compile();
  assert.deepEqual([...first.keys()], [...second.keys()]);
  const modelPaths = [...first.keys()].filter(path => path.endsWith('.glb'));
  assert.equal(modelPaths.length, 2);
  const js = [...first].find(([path]) => path.endsWith('.js'))[1];
  for (const path of modelPaths) assert.ok(js.includes(path.split('/').at(-1)));
  await writeFile(join(models, 'high/candle.glb'), 'changed model a');
  const third = await compile();
  for (const old of modelPaths) assert.equal(third.has(old), false);
  const table = [...third.keys()].find(path => path.endsWith('/low/table.glb'));
  assert.ok(table);
  const manifest = JSON.parse(third.get('asset-cache-manifest.json'));
  assert.ok(manifest.immutable.every(path => third.has(path.slice(1))));
  assert.ok(!third.get('_headers').includes(modelPaths[0].split('/')[2]));
  const dist = join(dir, 'checked-output');
  for (const [path, content] of third) {
    await mkdir(join(dist, path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''), { recursive: true });
    await writeFile(join(dist, path), content);
  }
  assert.deepEqual(checkAssetCache(dist, models), { immutable: 43, models: 2, audio: 40 });
  const sound = manifest.immutable.find(path => path.endsWith('.webm')).slice(1);
  assert.ok(first.has(sound));
  await writeFile(join(dist, sound), 'bad audio');
  assert.throws(() => checkAssetCache(dist, models), /bytes or cache identity/);
  await writeFile(join(dist, sound), third.get(sound));
  await writeFile(join(dist, table), 'corrupted model');
  assert.throws(() => checkAssetCache(dist, models), /bytes or cache identity/);
  await writeFile(join(dist, table), third.get(table));
  await writeFile(join(dist, '_headers'), '/*\n  Cache-Control: public, max-age=31536000, immutable\n');
  assert.throws(() => checkAssetCache(dist, models), /headers do not match/);
  await writeFile(join(dist, '_headers'), third.get('_headers'));
  await writeFile(join(dist, 'extra.m4a'), 'copy');
  assert.throws(() => checkAssetCache(dist, models), /duplicate unversioned audio/);
});

test('the real production bundle stays within the Cloudflare header rule budget with all v6 models', async () => {
  const edition = process.env.SITE_EDITION;
  process.env.SITE_EDITION = 'global';
  try {
    const { output } = await build({ logLevel: 'silent', build: { write: false } });
    const files = new Map(output.filter(item => item.type === 'asset').map(item => [item.fileName, item.source]));
    const rules = files.get('_headers').match(/^\/.*$/gm);
    const { immutable } = JSON.parse(files.get('asset-cache-manifest.json'));
    const glbs = immutable.filter(path => path.endsWith('.glb'));
    assert.equal(glbs.length, 32);
    const sounds = immutable.filter(path => /\.(webm|m4a)$/.test(path));
    assert.equal(sounds.length, 40);
    assert.deepEqual(sounds, fingerprintAudio('public/assets/audio').map(item => '/' + item.fileName));
    assert.equal(rules.length, immutable.length - glbs.length - sounds.length + 8);
    assert.ok(rules.length <= 100, `Cloudflare _headers has ${rules.length} rules`);
    const wildcards = rules.filter(path => path.includes('*') && path !== '/*');
    assert.equal(wildcards.length, 2);
    assert.match(wildcards[0], /^\/assets\/immutable\/audio-v1-[a-f0-9]{16}\/\*$/);
    assert.match(wildcards[1], /^\/assets\/immutable\/wizard-v6-[a-f0-9]{16}\/\*$/);
    for (const [i, group] of [sounds, glbs].entries()) {
      assert.ok(files.get('_headers').includes(`${wildcards[i]}\n  Cache-Control: ${IMMUTABLE_CACHE}`));
      assert.ok(group.every(path => path.startsWith(wildcards[i].slice(0, -1)) && !rules.includes(path)));
    }
    assert.ok(immutable.filter(path => !glbs.includes(path) && !sounds.includes(path)).every(path => rules.includes(path)));
    assert.equal(immutable.filter(path => path.endsWith('.webp')).length, 54);
    assert.equal(immutable.filter(path => path.endsWith('.svg')).length, 0);
    for (const kind of ['wizard', 'jester']) for (const lod of ['high', 'low']) {
      assert.ok(glbs.some(path => path.endsWith(`/${lod}/wizard_figurine_${kind}.glb`)));
    }
  } finally {
    if (edition === undefined) delete process.env.SITE_EDITION;
    else process.env.SITE_EDITION = edition;
  }
});

test('Node serves immutable assets and real 304s while HTML, legacy files and runtime remain fresh', async t => {
  const dir = await directory(t), model = '/assets/immutable/wizard-v6-0123456789abcdef/low/candle.glb';
  await mkdir(join(dir, 'assets/immutable/wizard-v6-0123456789abcdef/low'), { recursive: true });
  await writeFile(join(dir, model), 'cached model');
  await writeFile(join(dir, 'index.html'), '<p>first</p>');
  await writeFile(join(dir, 'legacy.js'), 'first code');
  await writeFile(join(dir, 'build-info.json'), '{}');
  await writeFile(join(dir, 'asset-cache-manifest.json'), JSON.stringify({ version: 1, immutable: [model] }));
  const app = await createServer({ staticDir: dir, databasePath: ':memory:', host: '127.0.0.1', port: 0, publicOrigin: 'https://wizard.test', env: { SITE_EDITION: 'cn' } });
  const address = await app.listen(); t.after(() => app.close());
  const get = (path, options) => fetch(`http://127.0.0.1:${address.port}${path}`, options);
  const first = await get(model); assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), IMMUTABLE_CACHE); assert.equal(first.headers.get('content-type'), 'model/gltf-binary');
  assert.equal(await first.text(), 'cached model');
  const second = await get(model, { headers: { 'If-None-Match': first.headers.get('etag') } });
  assert.equal(second.status, 304); assert.equal(await second.text(), ''); assert.equal(second.headers.get('cache-control'), IMMUTABLE_CACHE);
  const head = await get(model, { method: 'HEAD' }); assert.equal(await head.text(), ''); assert.equal(head.headers.get('etag'), first.headers.get('etag')); assert.equal(head.headers.get('content-length'), '12');
  for (const path of ['/', '/a/spa/path', '/legacy.js']) {
    const old = await get(path); assert.equal(old.headers.get('cache-control'), 'no-cache');
    assert.equal((await get(path, { headers: { 'If-None-Match': old.headers.get('etag') } })).status, 304);
    await writeFile(join(dir, path.endsWith('.js') ? 'legacy.js' : 'index.html'), `changed ${path}`);
    const fresh = await get(path, { headers: { 'If-None-Match': old.headers.get('etag') } });
    assert.equal(fresh.status, 200); assert.notEqual(fresh.headers.get('etag'), old.headers.get('etag'));
  }
  for (const path of ['/runtime-config.json', '/api/health', '/api/no-such-endpoint', '/build-info.json', '/asset-cache-manifest.json', '/assets/immutable/missing-abcdef12.glb']) {
    const result = await get(path); assert.equal(result.headers.get('cache-control'), 'no-store', path);
    assert.notEqual(result.status, 304);
  }
  const post = await get(model, { method: 'POST' }); assert.equal(post.status, 405); assert.equal(post.headers.get('cache-control'), 'no-store');
});

test('Cloudflare runtime config, health and API failures explicitly forbid browser caching', async () => {
  for (const edition of ['global', 'cn']) {
    const env = { SITE_EDITION: edition, ASSETS: { fetch: () => Response.json({ siteEdition: edition }) } };
    for (const path of ['/runtime-config.json', '/api/health', '/api/unknown']) {
      const response = await worker.fetch(new Request(`https://wizard.test${path}`), env);
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
  }
  assert.equal((await worker.fetch(new Request('https://wizard.test/api/health'), {})).headers.get('cache-control'), 'no-store');
});

test('Node request handler grants immutable caching only to an exact manifest member inside the wildcard', async t => {
  const dir = await directory(t);
  const prefix = 'assets/immutable/wizard-v6-0123456789abcdef/high/';
  const file = prefix + 'wizard_candle.glb';
  await mkdir(join(dir, prefix), { recursive: true });
  await writeFile(join(dir, file), 'model');
  await writeFile(join(dir, prefix, 'extra.glb'), 'extra');
  const audio = 'assets/immutable/audio-v1-0123456789abcdef/';
  const formats = { 'a.webm': 'audio/webm', 'a.m4a': 'audio/mp4' };
  await mkdir(join(dir, audio));
  for (const name of [...Object.keys(formats), 'extra.m4a']) await writeFile(join(dir, audio, name), 'sound');
  await writeFile(join(dir, 'asset-cache-manifest.json'), cacheArtifacts([file, ...Object.keys(formats).map(name => audio + name)]).manifest);
  const app = await createServer({ staticDir: dir, databasePath: ':memory:', publicOrigin: 'https://wizard.test', env: { SITE_EDITION: 'cn' } });
  t.after(() => app.close());
  const request = (path, headers = {}) => new Promise(resolve => {
    const response = {
      writeHead(status, headers) { Object.assign(this, { status, headers }); },
      end(data) { resolve({ status: this.status, headers: this.headers, data }); },
    };
    app.server.emit('request', { url: '/' + path, method: 'GET', headers }, response);
  });
  for (const [name, mime] of Object.entries(formats)) {
    const response = await request(audio + name);
    assert.equal(response.status, 200);
    assert.equal(response.headers['Cache-Control'], IMMUTABLE_CACHE);
    assert.equal(response.headers['Content-Type'], mime);
    assert.equal((await request(audio + name, { 'if-none-match': response.headers.ETag })).status, 304);
  }
  assert.equal((await request(audio + 'extra.m4a')).headers['Cache-Control'], 'no-cache');
  const first = await request(file);
  assert.equal(first.status, 200);
  assert.equal(first.data.toString(), 'model');
  assert.equal(first.headers['Cache-Control'], IMMUTABLE_CACHE);
  assert.equal(first.headers['Content-Type'], 'model/gltf-binary');
  const second = await request(file, { 'if-none-match': first.headers.ETag });
  assert.equal(second.status, 304);
  assert.equal(second.headers['Cache-Control'], IMMUTABLE_CACHE);
  assert.equal((await request(prefix + 'extra.glb')).headers['Cache-Control'], 'no-cache');
});
