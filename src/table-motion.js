import { TRICK_REVIEW_MS } from './game.js';
import { SPECIAL_CARD_ENTER_MS, isSpecialCard, specialCardPose } from './special-card-motion.js';

export const CARD_ENTER_MS = 420;
export const CARD_COLLECT_MS = 1100;
export const CARD_COLLECT_STAGGER_MS = 35;
export const CARD_LABEL_FADE_MS = 140;
export const LEADING_CARD_SCALE = 1.025;
export const COMPACT_LEADING_CARD_SCALE = 1.015;
const EMPHASIS_MS = 220;
const progress = (elapsed, duration) => Math.max(0, Math.min(1, elapsed / duration));
const smooth = value => value * value * (3 - 2 * value);

// One presentation clock for HTML and WebGL. State updates set the schedule;
// local redraws only read it, so chat, sorting and resizing cannot restart it.
export class TableMotion {
  constructor(now = () => performance.now()) {
    this.now = now;
    this.last = now();
    this.time = 0;
    this.entries = new Map();
    this.specialEntries = new Map();
    this.emphasis = new Map();
    this.collectAt = null;
    this.manualCollectAt = null;
    this.emphasisScale = LEADING_CARD_SCALE;
    this.finalTrickPeek = false;
  }
  clock() {
    const now = this.now();
    if (!this.paused) this.time += Math.max(0, now - this.last);
    this.last = now;
    return this.time;
  }
  sync(state, { initial = false, serverNow = Date.now(), leader = null,
    emphasisScale = this.emphasisScale, reducedMotion = this.reducedMotion, finalTrickPeek = this.finalTrickPeek } = {}) {
    this.frameSample = null;
    const time = this.clock();
    this.phase = state?.phase;
    this.setFinalTrickPeek(finalTrickPeek);
    const done = ['trickEnd', 'roundEnd', 'finished'].includes(state?.phase);
    const scope = state ? `${state.round}:${state.completedTricks + (done ? 0 : 1)}` : '';
    if (initial || scope !== this.scope) {
      this.entries.clear(); this.specialEntries.clear(); this.emphasis.clear(); this.manualCollectAt = null;
    }
    this.scope = scope;
    this.paused = !!state?.lifecycle?.paused;
    this.leader = leader;
    this.emphasisScale = emphasisScale;
    this.setReducedMotion(reducedMotion);
    const cards = new Set();
    for (const { card } of state?.trick || []) {
      cards.add(card.id);
      const target = card.id === leader ? emphasisScale : 1;
      const emphasis = this.emphasis.get(card.id);
      if (!emphasis || emphasis.to !== target || this.reducedMotion) {
        this.emphasis.set(card.id, { from: initial || this.reducedMotion ? target : this.emphasisAt(card.id, time), to: target, at: time });
      }
      if (this.entries.has(card.id)) continue;
      const event = state.events?.findLast(e => e.type === 'play' && e.round === state.round && e.card?.id === card.id);
      const age = initial ? CARD_ENTER_MS : event ? Math.max(0, serverNow - event.time) : CARD_ENTER_MS;
      this.entries.set(card.id, time - Math.min(CARD_ENTER_MS, age));
      if (isSpecialCard(card)) {
        const eventAge = event && Number.isFinite(event.time) ? Math.max(0, serverNow - event.time) : Infinity;
        this.specialEntries.set(card.id, { kind: card.kind,
          at: initial || this.reducedMotion || eventAge >= SPECIAL_CARD_ENTER_MS ? null : time - eventAge });
      }
    }
    for (const id of this.entries.keys()) if (!cards.has(id)) { this.entries.delete(id); this.specialEntries.delete(id); this.emphasis.delete(id); }
    const life = state?.lifecycle;
    const collectionRemaining = this.paused ? life?.collectionRemainingMs
      : Number.isFinite(life?.collectionAt) ? life.collectionAt - serverNow : null;
    const remaining = this.paused ? life?.reviewRemainingMs
      : Number.isFinite(life?.nextTrickAt) ? life.nextTrickAt - serverNow : null;
    if (done && Number.isFinite(collectionRemaining)) {
      this.collectAt = time + Math.max(0, collectionRemaining) - CARD_COLLECT_MS;
    } else if (state?.phase === 'trickEnd' && Number.isFinite(remaining)) {
      this.collectAt = time + Math.max(0, remaining) - CARD_COLLECT_MS;
    } else if (done && cards.size) {
      // Practice and the final trick have no automatic Next deadline. Their
      // real trickEnd event still provides a shared review/collection origin.
      // Keep it on this clock once observed so pause and redraw cannot move it.
      if (this.manualCollectAt === null) {
        const event = state.events?.findLast(event => event.type === 'trickEnd' &&
          event.round === state.round && event.completedTricks === state.completedTricks);
        if (Number.isFinite(event?.time)) {
          const age = Math.max(0, serverNow - event.time);
          this.manualCollectAt = time + TRICK_REVIEW_MS - CARD_COLLECT_MS - age;
        }
      }
      this.collectAt = this.manualCollectAt;
    } else {
      this.collectAt = null;
    }
  }
  // Override presentation only. The collection clock keeps running underneath.
  setFinalTrickPeek(open) {
    const finalTrickPeek = Boolean(open && this.phase === 'finished');
    if (this.finalTrickPeek === finalTrickPeek) return;
    this.finalTrickPeek = finalTrickPeek;
    this.frameSample = null;
  }
  // A new viewport may change emphasis without changing a card's arrival or
  // collection schedule. Read the current scale before retargeting the tween.
  setEmphasisScale(scale, { immediate = this.reducedMotion } = {}) {
    if (this.emphasisScale === scale && !immediate) return;
    this.frameSample = null;
    const time = this.clock();
    this.emphasisScale = scale;
    for (const id of this.entries.keys()) {
      const target = id === this.leader ? scale : 1;
      const previous = this.emphasis.get(id);
      if (previous?.to === target && !immediate) continue;
      this.emphasis.set(id, { from: immediate ? target : this.emphasisAt(id, time), to: target, at: time });
    }
  }
  timing(id, time = this.clock()) {
    let order = 0;
    if (this.collectAt !== null && this.entries.has(id)) {
      for (const key of this.entries.keys()) {
        if (key === id) break;
        order++;
      }
    }
    const collectDurationMs = CARD_COLLECT_MS - Math.max(0, this.entries.size - 1) * CARD_COLLECT_STAGGER_MS;
    return {
      enterMs: time - (this.entries.get(id) ?? time - CARD_ENTER_MS),
      collectMs: this.collectAt === null ? null : time - this.collectAt - order * CARD_COLLECT_STAGGER_MS,
      collectDurationMs,
    };
  }
  emphasisAt(id, time = this.clock()) {
    const emphasis = this.emphasis.get(id);
    return emphasis ? this.reducedMotion ? emphasis.to
      : emphasis.from + (emphasis.to - emphasis.from) * smooth(progress(time - emphasis.at, EMPHASIS_MS)) : 1;
  }
  labelOpacity(time = this.clock()) {
    if (this.finalTrickPeek || this.reducedMotion || this.collectAt === null) return 1;
    return 1 - smooth(progress(time - (this.collectAt - CARD_LABEL_FADE_MS), CARD_LABEL_FADE_MS));
  }
  pose(id, time = this.clock()) {
    if (this.finalTrickPeek) return { enter: 1, collect: 0, lift: 0, opacity: 1, scale: this.emphasis.get(id)?.to ?? 1 };
    if (this.reducedMotion) return { enter: 1, collect: 0, lift: 0, opacity: 1, scale: this.emphasisAt(id, time) };
    const { enterMs, collectMs, collectDurationMs } = this.timing(id, time);
    const enter = progress(enterMs, CARD_ENTER_MS);
    const collect = smooth(progress(collectMs ?? 0, collectDurationMs));
    const emphasis = this.emphasisAt(id, time);
    // A short airborne approach lands early, then slides the last few pixels.
    // A leading card stays on the felt; its fine gold rim supplies emphasis.
    const landing = Math.max(0, 1 - enter / .72);
    return { enter: 1 - (1 - enter) ** 3, collect,
      lift: 18 * 4 * collect * (1 - collect) + 14 * landing * landing * (1 - collect),
      scale: (1 - .65 * collect) * (1 + (emphasis - 1) * (1 - collect)),
      opacity: 1 - smooth(progress(collect - .65, .35)),
    };
  }
  setReducedMotion(value) {
    this.reducedMotion = !!value; this.frameSample = null;
    if (this.reducedMotion) for (const entry of this.specialEntries.values()) entry.at = null;
  }
  specialPose(id, time = this.clock()) {
    const entry = this.specialEntries.get(id);
    if (!entry) return null;
    return specialCardPose(entry.kind, this.finalTrickPeek || entry.at === null ? Infinity : time - entry.at,
      this.pose(id, time).collect, this.reducedMotion);
  }
  isAnimating(time = this.clock()) {
    if (this.finalTrickPeek || this.paused || this.reducedMotion) return false;
    if (this.collectAt !== null && time >= this.collectAt - CARD_LABEL_FADE_MS && time < this.collectAt + CARD_COLLECT_MS) return true;
    for (const at of this.entries.values()) if (time < at + CARD_ENTER_MS) return true;
    for (const entry of this.specialEntries.values()) {
      if (entry.at !== null && time < entry.at + SPECIAL_CARD_ENTER_MS && (this.collectAt === null || time < this.collectAt)) return true;
    }
    for (const value of this.emphasis.values()) if (value.from !== value.to && time < value.at + EMPHASIS_MS) return true;
    return false;
  }
  nextUpdateDelay(time = this.clock(), animating = this.isAnimating(time)) {
    if (this.finalTrickPeek || this.paused || this.reducedMotion || !this.entries.size) return null;
    if (animating) return 0;
    const next = this.collectAt === null ? null : this.collectAt - CARD_LABEL_FADE_MS - time;
    return next !== null && next > 0 ? next : null;
  }
  /** HTML and WebGL consume one presentation sample per shared display frame. */
  snapshot(frameTime) {
    if (frameTime !== undefined && this.frameSample?.frameTime === frameTime) return this.frameSample;
    const time = this.clock();
    const animating = this.isAnimating(time);
    const nextDelay = this.nextUpdateDelay(time, animating);
    // During countdowns the deadline advances but settled poses do not.
    const previous = this.frameSample;
    const reuse = !animating && previous && !previous.animating &&
      (previous.nextDelay === null) === (nextDelay === null);
    const poses = reuse ? previous.poses : new Map();
    const specialPoses = reuse ? previous.specialPoses : new Map();
    if (!reuse) {
      for (const id of this.entries.keys()) {
        const pose = this.pose(id, time);
        poses.set(id, pose);
        const entry = this.specialEntries.get(id);
        if (entry) specialPoses.set(id, specialCardPose(entry.kind,
          this.finalTrickPeek || entry.at === null ? Infinity : time - entry.at, pose.collect, this.reducedMotion));
      }
    }
    const sample = { frameTime, time, finalTrickPeek: this.finalTrickPeek, poses, specialPoses,
      labelOpacity: this.labelOpacity(time), animating, nextDelay };
    if (frameTime !== undefined) this.frameSample = sample;
    return sample;
  }
}
