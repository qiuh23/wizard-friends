import { isDomestic } from './backend-entry.js';
import { migrateCNGame } from './site-policy.js';
import { TRICK_REVIEW_MS, phaseDuration } from './game.js';

export const PRACTICE_SAVE_KEY = 'wizard-practice-save';
export const PRACTICE_KEEP_MS = 10 * 60 * 1000;

export function pausePracticeCollection(collection, now) {
  return collection && { ...collection, remainingMs: Math.max(0, collection.at - now) };
}

export function resumePracticeCollection(collection, now) {
  if (!Number.isFinite(collection?.remainingMs)) return collection;
  return { ...collection, at: now + collection.remainingMs, remainingMs: null };
}

export function syncPracticeCollection(game, collection, paused, now) {
  if (!['trickEnd', 'roundEnd', 'finished'].includes(game.phase)) return null;
  const scope = `${game.round}:${game.completedTricks}`;
  if (collection?.scope === scope && Number.isFinite(collection.at)) {
    return paused && !Number.isFinite(collection.remainingMs) ? pausePracticeCollection(collection, now) : collection;
  }
  const event = game.events?.findLast(event => event.type === 'trickEnd' && event.round === game.round &&
    event.completedTricks === game.completedTricks && Number.isFinite(event.time));
  if (!event && game.phase !== 'trickEnd') return null;
  const next = { scope, at: (event?.time ?? now) + TRICK_REVIEW_MS, remainingMs: null };
  return paused ? pausePracticeCollection(next, now) : next;
}

export function practiceCollectionLifecycle(phase, collection, paused, now) {
  const collectionAt = paused ? null : collection?.at ?? null;
  const collectionRemainingMs = collection ? paused ? collection.remainingMs : Math.max(0, collection.at - now) : null;
  return {
    collectionAt, collectionRemainingMs,
    nextTrickAt: phase === 'trickEnd' ? collectionAt : null,
    reviewRemainingMs: phase === 'trickEnd' ? collectionRemainingMs : null,
  };
}

export function restorePracticeClock(saved, now = Date.now()) {
  const duration = phaseDuration(saved.game);
  if (duration == null) { saved.game.turnDeadline = null; return null; }
  // Preserve old 30s saves and zero remainders; only missing clocks get the new default.
  const remaining = Number.isFinite(saved.remainingMs) ? Math.max(0, saved.remainingMs)
    : Number.isFinite(saved.game.turnDeadline) ? Math.max(0, saved.game.turnDeadline - now) : duration;
  saved.game.turnDeadline = saved.paused ? null : now + remaining;
  return remaining;
}
export function savePractice(storage, saved, now = Date.now(), leaving = false) {
  let leftAt = leaving ? now : null;
  if (leaving) {
    try {
      const previous = JSON.parse(storage.getItem(PRACTICE_SAVE_KEY) || 'null');
      if (previous?.me === saved.me) leftAt = previous?.leftAt ?? now;
    } catch { /* A malformed previous save cannot prevent saving the current game. */ }
  }
  try {
    storage.setItem(PRACTICE_SAVE_KEY, JSON.stringify({ ...saved, practiceVersion: 1, leftAt,
      remainingMs: Number.isFinite(saved.remainingMs) ? saved.remainingMs : Number.isFinite(saved.game?.turnDeadline) ? Math.max(0, saved.game.turnDeadline - now) : null }));
    return true;
  } catch { return false; }
}
export function readPractice(storage, now = Date.now()) {
  try {
    const saved = JSON.parse(storage.getItem(PRACTICE_SAVE_KEY) || 'null');
    if (!saved) return null;
    if (saved.practiceVersion !== 1 || !saved.game?.players?.length || !saved.me ||
      (saved.leftAt != null && now - saved.leftAt >= PRACTICE_KEEP_MS)) {
      storage.removeItem(PRACTICE_SAVE_KEY); return null;
    }
    if (isDomestic()) { migrateCNGame(saved.game); storage.setItem(PRACTICE_SAVE_KEY, JSON.stringify(saved)); }
    return saved;
  } catch { return null; }
}
