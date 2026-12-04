import {switches} from './harbor.mjs';

export const historyKey = 'tide-signal:v1';

export function restore(store) {
  const history = JSON.parse(store.getItem(historyKey) ?? '[]');
  if (!Array.isArray(history) || !history.every(item=>item === null || switches.includes(item))) {
    throw new Error('Invalid switch history');
  }
  return history;
}

export function save(store, history) {
  store.setItem(historyKey,JSON.stringify(history));
}
