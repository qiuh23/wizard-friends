import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';
import { audioAssetUrl, pickAudioFormatOrder } from '../src/audio-asset-url.js';
import { createMusic, resolveInitialAudioPrefs, resolvePhaseShelfGainDb, pickVariantIndex, pickVariant,
  SFX_VARIANTS, AUDIO_MANIFEST_CUES } from '../src/music.js';
import { createGame, addPlayer, act, viewFor } from '../src/game.js';

const BGM = 'wizard-music-enabled', SFX = 'wizard-sfx-enabled', LEGACY = 'wizard-turn-sound';
const storageFor = values => ({
  getItem: key => values[key] ?? null,
  setItem: (key, value) => { values[key] = value; },
});

test('the audio library covers all 40 files, with no immediate variant repeats even for constant random input', () => {
  const files = AUDIO_MANIFEST_CUES.flatMap(cue => [cue + '.webm', cue + '.m4a']);
  assert.equal(files.length, 40);
  assert.deepEqual(files.sort(), readdirSync('public/assets/audio').sort());
  assert.equal(pickVariantIndex(1, 0), 0);
  for (const [name, count] of Object.entries(SFX_VARIANTS)) {
    for (let last = 0; last < count; last++) {
      const choices = new Set();
      for (const sample of [0, .25, .5, .999999]) {
        const index = pickVariant(name, last, () => sample);
        assert.ok(index >= 0 && index < count && index !== last);
        choices.add(index);
      }
      assert.equal(choices.size, count - 1);
    }
  }
});

test('codec probing retains both formats and module-relative URLs survive nested site roots', () => {
  assert.deepEqual(pickAudioFormatOrder({ canPlayType: type => type === 'audio/webm; codecs="opus"' ? 'maybe' : '' }), ['webm', 'm4a']);
  assert.deepEqual(pickAudioFormatOrder({ canPlayType: () => '' }), ['m4a', 'webm']);
  assert.deepEqual(pickAudioFormatOrder(null), ['m4a', 'webm']);
  const name = 'bgm-candlelit.webm', path = './audio-v1-0123456789abcdef/' + name;
  assert.equal(audioAssetUrl(name), '/assets/audio/' + name);
  for (const baseUrl of ['/game', '/game/']) assert.equal(audioAssetUrl(name, { baseUrl }), '/game/assets/audio/' + name);
  for (const base of ['https://example.org/', 'https://example.org/game/']) {
    const moduleUrl = base + 'assets/immutable/main-12345678.js';
    assert.equal(audioAssetUrl(name, { manifest: { [name]: path }, moduleUrl }), new URL(path, moduleUrl).href);
  }
});

function events() {
  const handlers = new Map();
  return {
    addEventListener: (event, fn) => handlers.set(event, fn),
    emit: (event, isTrusted = true, target) => handlers.get(event)({ isTrusted, target }),
  };
}
class Param {
  value = 1;
  events = [];
  cancelScheduledValues(time) { this.events.push(['cancel', time]); }
  setValueAtTime(value, time) { this.value = value; this.events.push(['set', value, time]); }
  linearRampToValueAtTime(value, time) { this.value = value; this.events.push(['ramp', value, time]); }
}
class Node {
  connect(output) { this.output = output; return output; }
  disconnect() { this.output = null; }
}

function fixture(t, prefs = {}, { rejectWebm = false, wait, reload = false } = {}) {
  if (!reload) t.mock.timers.enable({ apis: ['setTimeout'] });
  const requests = [], contexts = [], starts = [];
  class Context {
    destination = new Node();
    currentTime = 10;
    state = 'suspended';
    filters = [];
    constructor() { contexts.push(this); }
    async resume() { this.state = 'running'; }
    async suspend() { this.state = 'suspended'; }
    createGain() { return Object.assign(new Node(), { gain: new Param() }); }
    createBiquadFilter() {
      const filter = Object.assign(this.createGain(), { frequency: new Param() });
      this.filters.push(filter);
      return filter;
    }
    createBufferSource() {
      return Object.assign(new Node(), {
        start() { starts.push(this); },
        stop() { this.stopped = true; this.onended?.(); },
      });
    }
    async decodeAudioData(url) {
      if (rejectWebm && url.endsWith('.webm')) throw Error('Unsupported Opus');
      return { url, duration: url.includes('bgm-') ? 120 : url.includes('stinger-') ? 2.95 : .25 };
    }
  }
  const document = { ...events(), hidden: false, createElement: tag => tag === 'audio'
    ? { canPlayType: () => 'probably' }
    : { dataset: {}, setAttribute(key, value) { this[key] = value; } } };
  const window = { ...events(), AudioContext: Context, localStorage: storageFor(prefs) };
  const music = createMusic({ document, window, async fetch(url) {
    requests.push(url);
    await wait;
    return { ok: true, arrayBuffer: async () => url };
  } });
  const host = { append(button) { this.button = button; button.parentElement = this; } };
  music.mount(host);
  return { music, requests, contexts, starts, prefs, document, window, button: host.button,
    tick: ms => t.mock.timers.tick(ms) };
}

const toggleChild = id => ({ closest: selector => selector.split(', ').includes('#' + id) });

test('fresh preferences enable both channels and either stored SFX mute takes precedence', () => {
  for (const values of [{}, { [LEGACY]: 'true' }, { [BGM]: 'true', [SFX]: 'true' }]) {
    assert.deepEqual(resolveInitialAudioPrefs(storageFor(values)), { musicEnabled: true, sfxEnabled: true });
  }
  for (const values of [{ [LEGACY]: 'false' }, { [LEGACY]: 'false', [SFX]: 'true' }, { [SFX]: 'false' }]) {
    assert.deepEqual(resolveInitialAudioPrefs(storageFor(values)), { musicEnabled: true, sfxEnabled: false });
  }
});

for (const gesture of ['pointerdown', 'keydown']) test('fresh audio waits for a trusted ' + gesture, async t => {
  const f = fixture(t);
  assert.equal(f.button.dataset.status, 'playing');
  assert.equal(f.button.textContent, '暂停音乐');
  assert.equal(f.button['aria-pressed'], 'true');
  assert.equal(f.music.isSfxEnabled(), true);
  f.window.emit('pageshow');
  f.document.emit('visibilitychange');
  f.document.emit(gesture, false);
  f.button.onclick({ isTrusted: false });
  f.music.setPhase('bid', true);
  f.music.setPhase('bid', false);
  await f.music.playSfx('turn-cue');
  await f.music.playSettlementStinger();
  assert.deepEqual(f.contexts, []);
  assert.deepEqual(f.requests, []);
  f.document.emit(gesture);
  f.document.emit(gesture);
  assert.equal(f.contexts.length, 1);
  assert.equal(f.requests.length, 9);
  assert.equal(f.requests.filter(path => /\/(card-play|turn-cue|bid-confirm)-/.test(path)).length, 8);
  await setImmediate();
  assert.equal(f.starts.length, 1);
  const [loop] = f.starts;
  assert.equal(loop.loop, true);
  assert.match(loop.buffer.url, /bgm-candlelit/);
  assert.deepEqual(loop.output.output.output.gain.events.at(-1), ['ramp', 1, 10.35]);
  f.button.onclick({ isTrusted: true });
  f.music.setSfxEnabled(false, { isTrusted: true });
  f.tick(200);
  assert.equal(loop.stopped, true);
  assert.equal(f.contexts[0].state, 'suspended');
  assert.deepEqual(f.prefs, { [BGM]: 'false', [SFX]: 'false', [LEGACY]: 'false' });
  const next = fixture(t, f.prefs, { reload: true });
  next.document.emit('pointerdown');
  next.document.emit('keydown');
  await next.music.playSfx('card-play');
  assert.equal(next.button.dataset.status, 'muted');
  assert.equal(next.music.isSfxEnabled(), false);
  assert.deepEqual(next.contexts, []);
  assert.deepEqual(next.requests, []);
});

for (const otherEnabled of [true, false]) test('first music mute starts only enabled SFX: ' + otherEnabled, async t => {
  const f = fixture(t, otherEnabled ? {} : { [LEGACY]: 'false' });
  for (const event of ['pointerdown', 'keydown']) f.document.emit(event, true, toggleChild('music-toggle'));
  assert.equal(f.contexts.length, 0);
  f.button.onclick({ isTrusted: true });
  await setImmediate();
  assert.equal(f.prefs[BGM], 'false');
  assert.equal(f.contexts.length, Number(otherEnabled));
  assert.equal(f.requests.length, otherEnabled ? 8 : 0);
  assert.ok(f.requests.every(path => !path.includes('bgm-')));
  assert.deepEqual(f.starts, []);
  f.tick(200);
  if (otherEnabled) assert.equal(f.contexts[0].state, 'suspended');
});

test('restored settings wait for a trusted gesture, unlock once and stay independent', async t => {
  const f = fixture(t, { [BGM]: 'false', [SFX]: 'true' });
  f.window.emit('pageshow');
  f.document.emit('keydown', false);
  await f.music.playSfx('card-play');
  assert.equal(f.contexts.length, 0);
  assert.equal(f.requests.length, 0);
  f.document.emit('keydown');
  assert.equal(f.contexts.length, 1);
  assert.equal(f.requests.length, 8);
  assert.ok(f.requests.every(path => /\/(card-play|turn-cue|bid-confirm)-/.test(path)));
  assert.equal(f.starts.length, 0);
  await f.music.playSfx('bid-confirm');
  assert.equal(f.requests.length, 8);
  f.music.setSfxEnabled(false);
  assert.equal(f.starts[0].stopped, true);
  assert.deepEqual(f.prefs, { [BGM]: 'false', [SFX]: 'false', [LEGACY]: 'false' });
  f.music.setSfxEnabled(true);
  assert.deepEqual(f.prefs, { [BGM]: 'false', [SFX]: 'true', [LEGACY]: 'true' });
  await f.music.playSfx('card-wizard');
  assert.match(f.requests.at(-1), /card-wizard-[12]\.webm/);
  assert.equal(f.button['aria-pressed'], 'false');
});

test('one decoded loop, separate buses, shelf automation and both duck envelopes', async t => {
  const f = fixture(t, { [BGM]: 'true', [SFX]: 'false', 'wizard-music-volume': '0' });
  assert.equal(f.contexts.length, 0);
  f.document.emit('pointerdown');
  await setImmediate();
  const [ctx] = f.contexts, [loop] = f.starts;
  assert.deepEqual(f.requests, ['/assets/audio/bgm-candlelit.webm']);
  assert.deepEqual([loop.loop, loop.loopStart, loop.loopEnd], [true, 0, 120]);
  const filter = loop.output, duck = filter.output, bgm = duck.output, master = bgm.output;
  assert.equal(ctx.filters.length, 1);
  assert.equal(filter.type, 'highshelf');
  assert.equal(filter.frequency.value, 2800);
  assert.equal(master.output, ctx.destination);
  assert.equal(bgm.gain.value, 0);
  for (const phase of ['bid', 'trump', 'play', 'trickEnd', 'lobby']) {
    const db = ['bid', 'trump'].includes(phase) ? -3.8 : 0;
    assert.equal(resolvePhaseShelfGainDb(phase), db);
    f.music.setPhase(phase);
    assert.equal(filter.gain.value, db);
    assert.deepEqual(filter.gain.events.at(-1), ['ramp', db, 10.65]);
  }
  f.music.setSfxEnabled(true);
  await f.music.playSfx('turn-cue');
  const sfx = f.starts.at(-1).output;
  assert.notEqual(sfx, bgm);
  assert.equal(sfx.output, master);
  assert.ok(sfx.gain.value > 0);
  const low = 10 ** (-3.5 / 20);
  assert.deepEqual(duck.gain.events.slice(-3), [['ramp', low, 10.055], ['set', low, 10.055 + .24], ['ramp', 1, 10.055 + .24 + .48]]);
  await f.music.playSettlementStinger();
  assert.deepEqual(duck.gain.events.at(-3), ['ramp', 10 ** (-4.5 / 20), 10.055]);
  assert.ok(Math.abs(duck.gain.events.at(-1)[2] - 13.43) < 1e-6);
  f.button.onclick({ isTrusted: true });
  f.tick(200);
  assert.equal(f.prefs[BGM], 'false');
  assert.equal(ctx.state, 'running');
  for (const shot of f.starts.slice(1)) shot.stop();
  f.tick(200);
  assert.equal(ctx.state, 'suspended');
  assert.equal(f.contexts.length, 1);
});

test('visibility, page cache and game pause compose, cancel pending suspend and restore one loop', async t => {
  const f = fixture(t, { [BGM]: 'false' });
  f.button.onclick({ isTrusted: true });
  assert.equal(f.prefs[BGM], 'true');
  assert.equal(f.button.dataset.status, 'playing');
  await setImmediate();
  const [ctx] = f.contexts;
  const master = f.starts[0].output.output.output.output;
  f.document.hidden = true;
  f.document.emit('visibilitychange');
  assert.deepEqual(master.gain.events.at(-1), ['ramp', 0, 10.16]);
  f.tick(100);
  f.document.hidden = false;
  f.document.emit('visibilitychange');
  f.tick(200);
  assert.equal(ctx.state, 'running');
  f.music.setPhase('play', true);
  f.tick(200);
  assert.equal(ctx.state, 'suspended');
  f.window.emit('pagehide');
  f.music.setPhase('play', false);
  assert.equal(ctx.state, 'suspended');
  f.window.emit('pageshow');
  assert.equal(ctx.state, 'running');
  assert.deepEqual(master.gain.events.at(-1), ['ramp', 1, 10.35]);
  f.document.hidden = true;
  f.document.emit('visibilitychange');
  f.tick(200);
  assert.equal(ctx.state, 'suspended');
  f.document.hidden = false;
  f.document.emit('visibilitychange');
  assert.equal(ctx.state, 'running');
  assert.equal(f.starts.length, 1);
  f.button.onclick({ isTrusted: true });
  f.tick(200);
  assert.equal(ctx.state, 'suspended');
  assert.equal(f.button['aria-pressed'], 'false');
});

test('decode failure falls back to AAC, caches buffers, and interrupted fetches never play stale cues', async t => {
  const { promise, resolve } = Promise.withResolvers();
  const f = fixture(t, { [BGM]: 'false', [SFX]: 'false' }, { rejectWebm: true, wait: promise });
  f.button.onclick({ isTrusted: true });
  f.button.onclick({ isTrusted: true });
  f.button.onclick({ isTrusted: true });
  f.music.setSfxEnabled(true);
  const pending = f.music.playSfx('card-jester');
  f.music.resetSfx();
  resolve();
  await pending;
  await setImmediate();
  assert.equal(f.starts.length, 1);
  assert.equal(f.starts[0].buffer.url, '/assets/audio/bgm-candlelit.m4a');
  f.button.onclick({ isTrusted: true });
  f.tick(200);
  f.button.onclick({ isTrusted: true });
  await setImmediate();
  assert.equal(f.starts[1].buffer, f.starts[0].buffer);
  assert.deepEqual(f.requests.filter(url => url.includes('bgm-')), ['/assets/audio/bgm-candlelit.webm', '/assets/audio/bgm-candlelit.m4a']);
  await f.music.playSfx('turn-cue', () => false);
  assert.equal(f.starts.length, 2);
  await f.music.playSfx('turn-cue');
  assert.match(f.starts.at(-1).buffer.url, /turn-cue-[12]\.m4a/);
});

test('confirmed public projections sound once across hidden bids, the final card, settlement and rematch', () => {
  const source = readFileSync('src/main.js', 'utf8');
  const sounds = [];
  const context = {
    me: 'p0', predictionRound: null, settlementPlayed: false,
    music: { playSfx: name => sounds.push(name), playSettlementStinger: () => sounds.push('settlement') },
  };
  runInNewContext(source.slice(source.indexOf('function updateTableAudio('), source.indexOf('function broadcast(')), context);
  const game = createGame();
  game.options.predictionMode = 'hidden';
  for (let i = 0; i < 4; i++) addPlayer(game, 'p' + i, '玩家' + i);
  let prev = viewFor(game, context.me);
  function project() {
    const next = viewFor(game, context.me);
    const start = sounds.length;
    context.updateTableAudio(next, prev, true);
    context.updateTableAudio({ ...next, lifecycle: { paused: true } }, prev, false);
    assert.equal(sounds.length, start);
    context.updateTableAudio(next, prev, false);
    context.updateTableAudio(next, next, false);
    prev = next;
    return sounds.slice(start);
  }
  for (const exact of [true, false]) {
    Object.assign(game, { phase: 'trump', round: 1, maxRounds: 1, cardsPerRound: 1, completedTricks: 0 });
    const cards = [
      { kind: 'wizard', id: 'wizard-0' }, { kind: 'jester', id: 'jester-0' },
      { kind: 'number', suit: 'red', rank: 2, id: 'red-2' }, { kind: 'number', suit: 'red', rank: 3, id: 'red-3' },
    ];
    game.players.forEach((player, i) => { player.hand = [cards[i]]; });
    assert.deepEqual(project(), []);
    act(game, 'p0', { type: 'trump', suit: 'red' });
    assert.deepEqual(project(), ['bid-confirm']);
    for (const player of game.players) {
      act(game, player.id, { type: 'bid', value: exact && player.id === 'p0' ? 1 : 0 });
      assert.deepEqual(project(), ['bid-confirm']);
    }
    for (const i of [1, 2, 3, 0]) {
      act(game, 'p' + i, { type: 'play', card: cards[i].id });
      assert.deepEqual(project(), i ? [i === 1 ? 'card-jester' : 'card-play'] :
        ['card-wizard', 'trick-win', exact ? 'predict-exact' : 'predict-bust', 'settlement']);
    }
    act(game, 'p0', { type: 'rematch' });
    assert.deepEqual(project(), []);
  }
});

for (const otherEnabled of [true, false]) test('first table sound mute starts only enabled BGM: ' + otherEnabled, async t => {
  const { mountUI, homeModel } = await import('./ui-dom.js');
  const ui = mountUI(), f = fixture(t, otherEnabled ? {} : { [BGM]: 'false' });
  const source = readFileSync('src/main.js', 'utf8');
  const action = source.slice(source.indexOf('  toggleTurnSound('), source.indexOf('  changeSettings,'));
  const ctx = { music: f.music, turnSound: f.music.isSfxEnabled(), updateUIDraft: patch => ui.updateUIDraft(patch, { sync: true }) };
  const actions = runInNewContext('({' + action + '})', ctx);
  ui.renderUI({ ...homeModel, turnSound: ctx.turnSound, actions });
  const button = ui.find('#turn-sound');
  assert.equal(button.getAttribute('type'), 'button');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal(button.children.map(node => node.nodeValue).join(''), '牌桌音效：开');
  ui.dispatch('click', button, { isTrusted: false });
  f.document.emit('pointerdown', true, toggleChild('turn-sound'));
  f.document.emit('keydown', true, toggleChild('turn-sound'));
  assert.equal(f.contexts.length, 0);
  ui.dispatch('click', button, { isTrusted: true });
  await setImmediate();
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.equal(f.contexts.length, Number(otherEnabled));
  assert.equal(f.requests.length, Number(otherEnabled));
  assert.ok(f.requests.every(url => url.includes('bgm-candlelit')));
  assert.equal(f.prefs[SFX], 'false');
  assert.equal(f.prefs[LEGACY], 'false');
  ui.dispatch('click', button, { isTrusted: true });
  await setImmediate();
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.equal(f.prefs[SFX], 'true');
  assert.equal(f.prefs[LEGACY], 'true');
  assert.equal(f.starts.length, 1 + Number(otherEnabled));
  assert.match(f.starts.at(-1).buffer.url, /bid-confirm-/);
  assert.equal(f.contexts.length, 1);
});
