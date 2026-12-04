import {destinationFor} from './switches.mjs';

export function gatherArrivals(nodes, pulses, markers, switchTo, tick) {
  const incoming = {};
  const idle = {};
  for (const [id,spec] of Object.entries(pulses)) {
    const marker = markers[id];
    if (marker.status === 'waiting' && tick === spec.release) {
      (incoming[spec.at] ??= []).push(id);
    } else if (marker.status === 'active') {
      const dest = destinationFor(nodes, switchTo, marker.node);
      (incoming[dest] ??= []).push(id);
    } else {
      idle[id] = {...marker};
    }
  }
  return {incoming,idle};
}
