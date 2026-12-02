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
