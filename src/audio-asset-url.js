const builtPaths = typeof __WIZARD_AUDIO_PATHS__ === 'undefined' ? null : __WIZARD_AUDIO_PATHS__;

export function audioAssetUrl(fileName, { manifest = builtPaths, baseUrl = import.meta.env?.BASE_URL || '/', moduleUrl = import.meta.url } = {}) {
  const path = manifest?.[fileName];
  if (path) return new URL(path, moduleUrl).href;
  const base = baseUrl && !baseUrl.endsWith('/') ? baseUrl + '/' : baseUrl;
  return base + 'assets/audio/' + fileName;
}

export function pickAudioFormatOrder(probeAudio) {
  try {
    if (probeAudio?.canPlayType('audio/webm; codecs="opus"')) return ['webm', 'm4a'];
  } catch {}
  return ['m4a', 'webm'];
}
