/** Only an explicit saved choice enables low graphics. Viewport is layout, not consent. */
export const GRAPHICS_PREFERENCE_KEY = 'wizard-low-graphics';
export const GRAPHICS_TIER_KEY = 'wizard-graphics-tier';
export const GRAPHICS_TIERS = Object.freeze(['standard-3d', 'smooth-3d', 'pure-2d']);
export const QUALITY_HINT_SEEN_KEY = 'wizard-quality-hint-shown';
export function graphicsStorage() {
  try { return globalThis.localStorage; } catch { return null; }
}
export function readGraphicsTier(storage = graphicsStorage()) {
  try {
    const tier = storage?.getItem(GRAPHICS_TIER_KEY);
    if (GRAPHICS_TIERS.includes(tier)) return tier;
    if (storage?.getItem(GRAPHICS_PREFERENCE_KEY) === 'true') return 'smooth-3d';
  } catch { /* Private storage may be unavailable. */ }
  return 'standard-3d';
}
export function saveGraphicsTier(tier, storage = graphicsStorage()) {
  if (!GRAPHICS_TIERS.includes(tier)) return;
  try {
    storage?.setItem(GRAPHICS_TIER_KEY, tier);
    // Older clients only know the two WebGL settings. Keep the last one in 2D.
    if (tier !== 'pure-2d') storage?.setItem(GRAPHICS_PREFERENCE_KEY, String(tier === 'smooth-3d'));
  } catch { /* The current choice still works. */ }
}
export function nextGraphicsTier(tier) {
  return GRAPHICS_TIERS[(GRAPHICS_TIERS.indexOf(tier) + 1) % GRAPHICS_TIERS.length];
}
export function readLowGraphics(storage = graphicsStorage()) {
  const tier = readGraphicsTier(storage);
  if (tier !== 'pure-2d') return tier === 'smooth-3d';
  try { return storage?.getItem(GRAPHICS_PREFERENCE_KEY) === 'true'; }
  catch { return false; }
}
export function saveLowGraphics(value, storage = graphicsStorage()) {
  saveGraphicsTier(value ? 'smooth-3d' : 'standard-3d', storage);
}

/** Observed scheduling cadence, NOT GPU/render duration. No extra RAF or timer. */
export class SlowFrameAdviser {
  constructor() { this.reset(0, 5000); }
  reset(time, grace = 1500) {
    this.readyAt = Math.max(this.readyAt || 0, time + grace);
    this.previousTime = null; this.elapsed = this.samples = this.slow = this.badWindows = 0;
    this.pendingUntil = 0;
  }
  sample(time, nextDelay, eligible) {
    if (!Number.isFinite(time)) return false;
    if (!eligible || nextDelay === null || !Number.isFinite(nextDelay) || nextDelay > 66) {
      this.reset(time); return false;
    }
    const previousTime = this.previousTime, previousDelay = this.previousDelay;
    this.previousTime = time;
    this.previousDelay = nextDelay;
    if (time < this.readyAt || previousTime === null) return false;
    const delta = time - previousTime;
    // Long gaps, focus changes, suspensions and clock discontinuities are not evidence.
    if (delta <= 0 || delta > 1000) { this.reset(time); return false; }
    if (this.pendingUntil > time) return true;
    // Include the 66 ms seat pulse, but exclude dormant timers and isolated redraws.
    // Compare against the delay requested by the *previous* rendered frame.
    const slow = delta > Math.max(80, previousDelay * 2.5);
    this.elapsed += delta; this.samples++; if (slow) this.slow++;
    if (this.elapsed >= 2500 && this.samples >= 24) {
      this.badWindows = this.slow / this.samples >= .7 ? this.badWindows + 1 : 0;
      this.elapsed = this.samples = this.slow = 0;
      if (this.badWindows >= 2) {
        this.badWindows = 0; this.pendingUntil = time + 30000; return true;
      }
    }
    return false;
  }
}

/** The persisted marker is written only once the non-modal hint is actually shown. */
export class QualityHintOnce {
  constructor(storage = graphicsStorage()) { this.storage = storage; this.consumed = false; }
  available() {
    if (this.consumed) return false;
    try { return this.storage?.getItem(QUALITY_HINT_SEEN_KEY) !== 'true'; } catch { return true; }
  }
  shown() {
    this.consumed = true;
    try { this.storage?.setItem(QUALITY_HINT_SEEN_KEY, 'true'); } catch { /* Once per page when storage is blocked. */ }
  }
}
