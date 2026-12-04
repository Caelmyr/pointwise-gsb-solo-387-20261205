import {switches} from './harbor.mjs';

export function initialSwitches() {
  return Object.fromEntries(switches.map(id => [id, 0]));
}

export function updateSwitches(previous, toggle) {
  if (toggle !== null && !switches.includes(toggle)) throw new Error('Unknown switch');
  const next = {...previous};
  if (toggle !== null) next[toggle] = 1 - next[toggle];
  return next;
}

export function destinationFor(nodes,switchTo,node) {
  return nodes[node].next[switchTo[node] ?? 0];
}
