// Local persistence for the electric-lock practice class.
//
// What is stored is the list of actually-adopted commands (one per beat), not
// a snapshot of switch positions or lock drawings. Reload replays the commands
// through the practice engine, so the physical levers and the request lock —
// including each request's original issue beat and wait history — are rebuilt
// from the adopted instructions.

import {parseToken, serializeCommand} from './practice.mjs';

export const practiceHistoryKey = 'tide-signal:practice:v1';
export const modeKey = 'tide-signal:class-mode';

export function restorePractice(store) {
  const raw = store.getItem(practiceHistoryKey);
  if (raw === null || raw === undefined) return [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Invalid practice schedule');
  }
  if (!Array.isArray(data)) throw new Error('Invalid practice schedule');
  return data.map(item => {
    if (typeof item !== 'string') throw new Error('Invalid practice command');
    return parseToken(item);
  });
}

export function savePractice(store, commands) {
  store.setItem(practiceHistoryKey, JSON.stringify(commands.map(serializeCommand)));
}

export function restoreMode(store) {
  // First visit lands on the new practice class; the normal class is one tab away.
  return store.getItem(modeKey) === 'normal' ? 'normal' : 'practice';
}

export function saveMode(store, mode) {
  store.setItem(modeKey, mode === 'practice' ? 'practice' : 'normal');
}
