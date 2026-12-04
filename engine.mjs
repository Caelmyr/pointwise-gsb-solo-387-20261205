import {nodes, switches, pulses, windows} from './src/harbor.mjs';
import {initialSwitches, updateSwitches} from './src/switches.mjs';
import {gatherArrivals} from './src/arrivals.mjs';
import {receive} from './src/receiving.mjs';

export {nodes, switches, pulses};

export function start() {
  return {tick:0, switchTo:initialSwitches(),
    markers:Object.fromEntries(Object.keys(pulses).map(id=>[id,{status:'waiting'}])), notes:[]};
}

export function takeTurn(previous, toggle=null) {
  if (isFinished(previous)) return previous;
  const tick = previous.tick + 1;
  const switchTo = updateSwitches(previous.switchTo, toggle);
  const {incoming,idle} = gatherArrivals(nodes, pulses, previous.markers, switchTo, tick);
  const next = {tick,switchTo,markers:idle,notes:toggle ? [`${toggle} switched`] : []};
  for (const [destination,ids] of Object.entries(incoming)) {
    for (const id of ids) {
      const spec = pulses[id];
      const status = receive(windows,destination,ids.length,spec,tick);
      if (status !== 'active') next.notes.push(`${id} · ${status} at ${destination}`);
      next.markers[id] = {node:destination,status};
    }
  }
  return next;
}

export function isFinished(state) {
  return Object.values(state.markers).every(item=>!['active','waiting'].includes(item.status));
}

export function replay(moves) {
  const frames = [start()];
  for (const move of moves) frames.push(takeTurn(frames.at(-1),move));
  return frames;
}
