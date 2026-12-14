import { useSyncExternalStore } from 'react';
import type { UIModel } from './types';

let snapshot: UIModel;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const getSnapshot = () => snapshot;
export function publish(model: UIModel) { snapshot = model; listeners.forEach(listener => listener()); }
export function patchDraft(patch: Partial<UIModel>) {
  const fields = Object.keys(patch) as (keyof UIModel)[];
  if (fields.every(key => Object.is(snapshot[key], patch[key]))) return;
  publish({...snapshot, ...patch});
}
export function useUIModel() {
  return useSyncExternalStore(subscribe, getSnapshot);
}

// Server-adjusted wall time has its own subscription. Never publish the table
// snapshot just to advance a timer.
let clockNow = Date.now();
const timers = new Set<() => void>();
const subscribeClock = (listener: () => void) => { timers.add(listener); return () => timers.delete(listener); };
const readClock = () => clockNow;
export function tickClock(now: number) {
  if (clockNow === now) return;
  clockNow = now;
  timers.forEach(listener => listener());
}
export function useClockNow() {
  return useSyncExternalStore(subscribeClock, readClock, readClock);
}
