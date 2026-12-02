import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { selectRelease } from '../scripts/deploy/gate.mjs';
import { pruneReleases, validateCurrent, validateRequest } from '../scripts/deploy/install.mjs';

const commit = 'a'.repeat(40);
const hash = 'b'.repeat(64);
const run = { id: 10, head_sha: commit, head_branch: 'main', path: '.github/workflows/verify.yml', event: 'push', conclusion: 'success', repository: { full_name: 'qiuh23/wizard-friends' }, head_repository: { full_name: 'qiuh23/wizard-friends' } };
const artifact = { id: 20, name: `aliyun-${commit}`, digest: `sha256:${hash}`, expired: false, workflow_run: { id: 10 } };
const branch = { commit: { sha: commit } };
const request = { action: 'install', commit, runId: 10, artifactId: 20, artifactSha256: hash, artifactUrl: 'https://productionresultssa0.blob.core.windows.net/actions/artifact?sig=temporary' };
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64');

test('Aliyun gate selects only the successful exact current main artifact', () => {
  assert.deepEqual(selectRelease(run, branch, [artifact]), { commit, runId: 10, artifactId: 20, artifactSha256: hash });
  for (const change of [{ conclusion: 'failure' }, { head_sha: 'c'.repeat(40) }, { head_branch: 'feature' }, { event: 'pull_request' }, { path: '.github/workflows/other.yml' }, { head_repository: { full_name: 'fork/wizard-friends' } }]) {
    assert.equal(selectRelease({ ...run, ...change }, branch, [artifact]), null);
  }
  assert.throws(() => selectRelease(run, branch, [{ ...artifact, expired: true }]), /unexpired/);
  assert.throws(() => selectRelease(run, branch, [artifact, artifact]), /One unexpired/);
  assert.throws(() => selectRelease(run, branch, [{ ...artifact, digest: null }]), /SHA256/);
});

test('fixed Wizard installer cannot select athlete targets, users, arbitrary URLs or shell commands', () => {
  assert.deepEqual(validateRequest(encode(request), 'wizard-deploy'), request);
  for (const user of ['athlete-deploy', 'athlete-preview-deploy', 'root']) assert.throws(() => validateRequest(encode(request), user), /authorization/);
  for (const change of [{ target: 'production' }, { commit: 'main' }, { runId: -1 }, { artifactUrl: 'http://productionresultssa0.blob.core.windows.net/file' }, { artifactUrl: 'https://evil.example/file' }, { artifactUrl: 'https://productionresultssa0.blob.core.windows.net:8443/file' }, { artifactUrl: 'https://user@productionresultssa0.blob.core.windows.net/file' }, { artifactSha256: 'bad' }]) assert.throws(() => validateRequest(encode({ ...request, ...change }), 'wizard-deploy'));
  const rollback = { action: 'rollback', commit, runId: 10 };
  assert.deepEqual(validateRequest(encode(rollback), 'wizard-deploy'), rollback);
  assert.throws(() => validateRequest(encode({ ...rollback, artifactUrl: request.artifactUrl }), 'wizard-deploy'), /Unexpected rollback/);
});

test('host rechecks current main, completed verification and artifact identity before switching', async () => {
  const metadata = { 'branches/main': branch, 'actions/runs/10': run, 'actions/artifacts/20': artifact };
  await validateCurrent(request, async path => metadata[path]);
  for (const [path, replacement] of [
    ['branches/main', { commit: { sha: 'c'.repeat(40) } }],
    ['actions/runs/10', { ...run, conclusion: 'failure' }],
    ['actions/artifacts/20', { ...artifact, digest: `sha256:${'c'.repeat(64)}` }],
    ['actions/artifacts/20', { ...artifact, workflow_run: { id: 9 } }],
  ]) await assert.rejects(validateCurrent(request, async key => key === path ? replacement : metadata[key]), /stale|mismatched/);
});

test('release cleanup protects both release pointers and keeps only the newest other directory by mtime', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wizard-releases-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const releases = join(root, 'releases');
  await mkdir(releases);
  const [destination, previous, newest, old, oldest] = [10, 9, 2, 8, 7].map(id => `${commit}-${id}`);
  for (const [name, mtime] of [[destination, 1], [previous, 2], [newest, 5], [old, 4], [oldest, 3]]) {
    const path = join(releases, name);
    await mkdir(path);
    await utimes(path, mtime, mtime);
  }
  const unmatched = ['notes', `${commit}-0`, `${commit}-01`, `${commit.toUpperCase()}-4`, `${commit}-3\n`];
  for (const name of unmatched) await mkdir(join(releases, name));
  const file = `${commit}-6`, link = `${commit}-5`;
  const data = join(root, 'data');
  await mkdir(data);
  await writeFile(join(data, 'rooms.sqlite'), 'room data');
  await writeFile(join(releases, file), 'release notes');
  await symlink(data, join(releases, link));
  await symlink(data, join(releases, old, 'data-link'));
  await utimes(join(releases, old), 4, 4);

  await pruneReleases(releases, join(releases, destination), join(releases, previous));

  assert.deepEqual((await readdir(releases)).sort(), [destination, previous, newest, ...unmatched, file, link].sort());
  assert.equal(await readFile(join(data, 'rooms.sqlite'), 'utf8'), 'room data');
});

test('release cleanup warns and leaves a symlinked releases directory alone', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'wizard-releases-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const data = join(root, 'data'), releases = join(root, 'releases');
  await mkdir(data);
  const names = [1, 2].map(id => `${commit}-${id}`);
  for (const name of names) await mkdir(join(data, name));
  await symlink(data, releases);
  const warning = t.mock.method(console, 'warn', () => {});

  await pruneReleases(releases, join(releases, `${commit}-3`), null);

  assert.equal(warning.mock.callCount(), 1);
  assert.match(warning.mock.calls[0].arguments[0], /Warning: Wizard release cleanup failed/);
  assert.deepEqual((await readdir(data)).sort(), names);
});

test('Wizard systemd unit sets soft and hard memory limits', async () => {
  const bootstrap = await readFile(new URL('../scripts/deploy/bootstrap.sh', import.meta.url), 'utf8');
  const service = bootstrap.match(/^\[Service\]\n([^]*?)^\[Install\]$/m)?.[1] ?? '';
  assert.match(service, /^MemoryHigh=384M$/m);
  assert.match(service, /^MemoryMax=512M$/m);
});
