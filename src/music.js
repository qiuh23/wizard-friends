import { audioAssetUrl, pickAudioFormatOrder } from './audio-asset-url.js';

export const SFX_VARIANTS = Object.freeze({
  'card-play': 3, 'bid-confirm': 3, 'turn-cue': 2, 'trick-win': 2,
  'predict-exact': 2, 'predict-bust': 2, 'card-wizard': 2, 'card-jester': 2,
});
const BGM = 'bgm-candlelit', SETTLEMENT = 'stinger-settlement';
export const AUDIO_MANIFEST_CUES = Object.freeze([
  BGM, SETTLEMENT,
  ...Object.entries(SFX_VARIANTS).flatMap(([name, count]) => Array.from({ length: count }, (_, i) => name + '-' + (i + 1))),
]);

export function resolvePhaseShelfGainDb(phase) {
  return phase === 'bid' || phase === 'trump' ? -3.8 : 0;
}

// Indices are zero-based. Draw from the other N-1 slots without a retry loop.
export function pickVariantIndex(count, lastIndex, rng = Math.random) {
  if (count <= 1) return 0;
  const skip = Number.isInteger(lastIndex) && lastIndex >= 0 && lastIndex < count;
  const size = skip ? count - 1 : count;
  const index = Math.min(size - 1, Math.floor(rng() * size));
  return skip && index >= lastIndex ? index + 1 : index;
}
export function pickVariant(name, lastIndex, rand) {
  return pickVariantIndex(SFX_VARIANTS[name], lastIndex, rand);
}

function read(storage, key) {
  try { return storage?.getItem(key); } catch { return null; }
}
export function resolveInitialAudioPrefs(storage) {
  return {
    musicEnabled: read(storage, 'wizard-music-enabled') !== 'false',
    sfxEnabled: read(storage, 'wizard-sfx-enabled') !== 'false' && read(storage, 'wizard-turn-sound') !== 'false',
  };
}

function ramp(param, target, now, duration) {
  const current = param.value;
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(now);
  else param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  param.linearRampToValueAtTime(target, now + duration);
}

export function createMusic({ document = globalThis.document, window = globalThis.window, storage, fetch = globalThis.fetch } = {}) {
  try { storage ??= window?.localStorage; } catch {}
  let { musicEnabled, sfxEnabled } = resolveInitialAudioPrefs(storage);
  const volume = read(storage, 'wizard-music-volume');
  const level = volume != null && Number.isFinite(Number(volume)) ? Math.max(0, Math.min(1, Number(volume))) : 1;
  const buffers = new Map(), lastVariants = new Map(), shots = new Set();
  let ctx, formats, button, masterGain, bgmBusGain, sfxBusGain, bgmToneFilter, bgmDuckGain, bgmSource;
  let unlocked = false, pageHidden = false, paused = false, shelf = 0;
  let suspendTimer, stopTimer, fading = false, suspending = false, loopOrigin = 0, loopOffset = 0;
  let loadingBgm = false, warmed = false, generation = 0, pending = 0;
  const blocked = () => document.hidden || pageHidden || paused;
  const persist = (key, value) => {
    try { storage?.setItem(key, String(value)); } catch {}
  };

  function build() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    ctx = new Audio();
    formats = pickAudioFormatOrder(document.createElement('audio'));
    masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);
    bgmBusGain = ctx.createGain();
    bgmBusGain.gain.value = 0;
    bgmBusGain.connect(masterGain);
    bgmDuckGain = ctx.createGain();
    bgmDuckGain.connect(bgmBusGain);
    bgmToneFilter = ctx.createBiquadFilter();
    bgmToneFilter.type = 'highshelf';
    bgmToneFilter.frequency.value = 2800;
    bgmToneFilter.gain.value = shelf;
    bgmToneFilter.connect(bgmDuckGain);
    sfxBusGain = ctx.createGain();
    sfxBusGain.gain.value = .65;
    sfxBusGain.connect(masterGain);
  }

  async function decode(cue) {
    for (const ext of formats) {
      if (cue === BGM ? !musicEnabled : cue === SETTLEMENT ? !(sfxEnabled || musicEnabled) : !sfxEnabled) break;
      try {
        const response = await fetch(audioAssetUrl(cue + '.' + ext));
        if (response.ok) return await ctx.decodeAudioData(await response.arrayBuffer());
      } catch { /* Codec probes are hints. Try the other container on decode or network failure. */ }
    }
    buffers.delete(cue);
    return null;
  }
  function load(cue) {
    if (!buffers.has(cue)) buffers.set(cue, decode(cue));
    return buffers.get(cue);
  }

  async function startLoop() {
    if (bgmSource || loadingBgm) return;
    loadingBgm = true;
    const buffer = await load(BGM);
    loadingBgm = false;
    if (!musicEnabled || blocked()) return;
    if (!buffer) {
      musicEnabled = false;
      updateButton();
      suspendIfIdle();
      return;
    }
    bgmSource = ctx.createBufferSource();
    bgmSource.buffer = buffer;
    bgmSource.loop = true;
    bgmSource.loopStart = 0;
    bgmSource.loopEnd = buffer.duration;
    bgmSource.connect(bgmToneFilter);
    loopOrigin = ctx.currentTime - loopOffset;
    bgmSource.start(0, loopOffset);
    ramp(bgmBusGain.gain, level, ctx.currentTime, .35);
  }
  function stopLoop() {
    if (!bgmSource) return;
    ramp(bgmBusGain.gain, 0, ctx.currentTime, .16);
    stopTimer = setTimeout(() => {
      loopOffset = (ctx.currentTime - loopOrigin) % bgmSource.buffer.duration;
      bgmSource.stop();
      bgmSource.disconnect();
      bgmSource = null;
    }, 170);
  }

  function duckBgm(amountDb = -3.5, holdMs = 240) {
    if (!bgmSource || !musicEnabled || blocked()) return;
    const gain = bgmDuckGain.gain, now = ctx.currentTime;
    const low = 10 ** (-Math.abs(amountDb) / 20), release = now + .055 + holdMs / 1000;
    ramp(gain, low, now, .055);
    gain.setValueAtTime(low, release);
    gain.linearRampToValueAtTime(1, release + .48);
  }

  function suspendIfIdle() {
    if (!ctx || (!blocked() && (musicEnabled || pending || shots.size))) return;
    // Leave the master at unity during idle SFX suspension so the next short
    // transient isn't lost to a long fade-in.
    if (blocked() && !fading) {
      fading = true;
      ramp(masterGain.gain, 0, ctx.currentTime, .16);
    }
    if (suspendTimer !== undefined) return;
    suspendTimer = setTimeout(() => {
      if (blocked()) stopShots();
      suspendTimer = undefined;
      if (ctx.state === 'suspended') return;
      suspending = true;
      void ctx.suspend().catch(() => {}).finally(() => { suspending = false; });
    }, 180);
  }
  function wake() {
    if (!unlocked || blocked() || !(musicEnabled || sfxEnabled)) return false;
    try {
      if (!ctx) build();
      clearTimeout(suspendTimer);
      suspendTimer = undefined;
      if (suspending || ctx.state !== 'running') void ctx.resume().catch(() => {});
      if (fading) ramp(masterGain.gain, 1, ctx.currentTime, .35);
      fading = false;
      return true;
    } catch { return false; }
  }
  function stopShots() {
    for (const source of shots) source.stop();
    shots.clear();
    if (ctx) ramp(bgmDuckGain.gain, 1, ctx.currentTime, .48);
  }
  function resetSfx() {
    generation++;
    pending = 0;
    lastVariants.clear();
    stopShots();
    suspendIfIdle();
  }
  async function playSfx(name, stillCurrent = () => true) {
    const isSettlement = name === SETTLEMENT;
    if (isSettlement ? !(sfxEnabled || musicEnabled) : (!sfxEnabled || !Object.hasOwn(SFX_VARIANTS, name))) return;
    if (!wake()) return;
    let cue = name;
    if (!isSettlement) {
      const index = pickVariant(name, lastVariants.get(name));
      lastVariants.set(name, index);
      cue += '-' + (index + 1);
    }
    const ticket = generation;
    pending++;
    const buffer = await load(cue);
    if (ticket !== generation) return;
    pending--;
    if (!buffer || blocked() || (isSettlement ? !(sfxEnabled || musicEnabled) : !sfxEnabled) || !stillCurrent()) return suspendIfIdle();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(isSettlement && !sfxEnabled ? bgmBusGain : sfxBusGain);
    shots.add(source);
    source.onended = () => {
      source.disconnect();
      if (shots.delete(source)) suspendIfIdle();
    };
    if (name === 'turn-cue') duckBgm();
    if (isSettlement) duckBgm(-4.5, Math.max(0, buffer.duration * 1000 - 55));
    source.start();
  }

  function sync() {
    if (blocked()) {
      generation++;
      pending = 0;
      return suspendIfIdle();
    }
    if (!wake()) return suspendIfIdle();
    if (musicEnabled) {
      clearTimeout(stopTimer);
      if (bgmSource) ramp(bgmBusGain.gain, level, ctx.currentTime, .35);
      else void startLoop();
    }
    if (sfxEnabled && !warmed) {
      warmed = true;
      for (const cue of AUDIO_MANIFEST_CUES) {
        if (/^(card-play|turn-cue|bid-confirm)-/.test(cue)) void load(cue);
      }
    }
    suspendIfIdle();
  }
  function unlock() {
    unlocked = true;
    sync();
  }
  function onGesture(event) {
    // A toggle's click commits the preference after pointerdown or keydown.
    if (event.target?.closest?.('#music-toggle, #turn-sound')) return;
    if (event.isTrusted && (musicEnabled || sfxEnabled) && (!unlocked || !ctx || (musicEnabled && ctx.state !== 'running'))) unlock();
  }
  document.addEventListener('pointerdown', onGesture, { passive: true, capture: true });
  document.addEventListener('keydown', onGesture, true);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', () => { pageHidden = true; sync(); });
  window.addEventListener('pageshow', () => { pageHidden = false; sync(); });

  function setPhase(phase, isPaused = false) {
    const next = resolvePhaseShelfGainDb(phase);
    if (ctx && next !== shelf) ramp(bgmToneFilter.gain, next, ctx.currentTime, .65);
    shelf = next;
    if (paused === isPaused) return;
    paused = isPaused;
    sync();
  }
  function setSfxEnabled(enabled, event) {
    sfxEnabled = enabled;
    persist('wizard-sfx-enabled', enabled);
    persist('wizard-turn-sound', enabled);
    if (!enabled) {
      warmed = false;
      resetSfx();
    }
    if (event?.isTrusted && (musicEnabled || sfxEnabled)) unlock();
    else sync();
  }
  function updateButton() {
    if (!button) return;
    button.dataset.status = musicEnabled ? 'playing' : 'muted';
    button.textContent = musicEnabled ? '暂停音乐' : '播放音乐';
    button.setAttribute('aria-pressed', String(musicEnabled));
  }
  function mount(host) {
    if (!host) return;
    if (!button) {
      button = document.createElement('button');
      button.id = 'music-toggle';
      button.className = 'text-button';
      button.type = 'button';
      button.onclick = event => {
        if (!event?.isTrusted) return;
        musicEnabled = !musicEnabled;
        persist('wizard-music-enabled', musicEnabled);
        updateButton();
        if (!musicEnabled) stopLoop();
        if (musicEnabled || sfxEnabled) unlock();
        else suspendIfIdle();
      };
      updateButton();
    }
    if (button.parentElement !== host) host.append(button);
  }
  return { mount, setPhase, isSfxEnabled: () => sfxEnabled, setSfxEnabled, playSfx,
    playSettlementStinger: () => playSfx(SETTLEMENT), duckBgm, resetSfx };
}
