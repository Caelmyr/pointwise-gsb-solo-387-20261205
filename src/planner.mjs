import {nodes, pulses, switches, windows} from './harbor.mjs';
import {gatherArrivals} from './arrivals.mjs';
import {replay, isFinished, takeTurn} from '../engine.mjs';

/*
 * The four pulses share one set of junctions, so a plan is a single sequence
 * of whole-harbor beats.  buildPlan() never solves a pulse on its own: it
 * explores the same deterministic takeTurn() transition that the live game
 * uses, including collisions, gates, deadlines and tide phases.
 */

export const shiftModes = ['daily', 'combined'];

const FAILED_STATUSES = new Set(['collision', 'late', 'wrong gate', 'closed gate']);
const allGood = state => Object.values(state.markers).every(marker => marker.status === 'delivered');
const isFailed = state => Object.values(state.markers).some(marker => FAILED_STATUSES.has(marker.status));
const gateOf = id => (nodes[id]?.terminal ? id : null);
const gateName = id => nodes[id]?.terminal ?? null;
const nodeLabel = id => nodes[id]?.terminal ? `${nodes[id].terminal} (${id})` : id;

function assertHistory(history) {
  if (!Array.isArray(history) || !history.every(move => move === null || switches.includes(move))) {
    throw new Error('Invalid switch history');
  }
}

function shapeOf(state) {
  return Object.keys(pulses).map(id => {
    const marker = state.markers[id];
    return `${id}:${marker.status}:${marker.node ?? ''}`;
  }).join('|');
}

/** A stable description of a whole live game position. */
export function stateSignature(state) {
  return [
    state.tick,
    shapeOf(state),
    switches.map(id => state.switchTo[id]).join(''),
  ].join('/');
}

function markerAt(state, id) {
  return state.markers[id];
}

function deliveryEvent(previous, next, id) {
  const before = markerAt(previous, id).status;
  const after = markerAt(next, id).status;
  return after === 'delivered' && before !== 'delivered';
}


function failureDetail(event) {
  const pulse = event.id;
  const destination = event.node;
  const phase = event.phase;
  if (event.status === 'collision') {
    return `${event.ids.join(' and ')} collided at ${nodeLabel(destination)}`;
  }
  if (event.status === 'wrong gate') {
    const target = gateName(pulses[pulse].gate);
    return `${pulse} arrived at ${nodeLabel(destination)} instead of its gate ${target} (${pulses[pulse].gate})`;
  }
  if (event.status === 'closed gate') {
    const phases = windows[destination] ?? [];
    return `${pulse} reached ${nodeLabel(destination)} on phase ${phase}, but that gate opens on phase ${phases.join(' or ')}`;
  }
  return `${pulse} arrived at ${nodeLabel(destination)} after its deadline (beat ${pulses[pulse].due})`;
}

function groupEvents(raw) {
  const grouped = new Map();
  for (const event of raw) {
    const key = `${event.beat}/${event.node}/${event.status}`;
    const found = grouped.get(key);
    if (found) found.ids.push(event.id);
    else grouped.set(key, {...event, ids:[event.id]});
  }
  return [...grouped.values()].map(event => ({
    beat: event.beat,
    status: event.status,
    node: event.node,
    phase: event.phase,
    pulses: event.ids,
    reason: failureDetail(event),
  }));
}

function historyFacts(frames) {
  const deliveries = {ivory:null, ember:null};
  const rawFailures = [];
  for (let index = 1; index < frames.length; index += 1) {
    const previous = frames[index - 1];
    const next = frames[index];
    for (const id of Object.keys(pulses)) {
      const before = markerAt(previous, id).status;
      const after = markerAt(next, id).status;
      if (id in deliveries && after === 'delivered' && before !== 'delivered') {
        deliveries[id] = next.tick;
      }
      if (FAILED_STATUSES.has(after) && !FAILED_STATUSES.has(before)) {
        rawFailures.push({
          id,
          beat: next.tick,
          node: markerAt(next, id).node,
          status: after,
          phase: next.tick % 3,
        });
      }
    }
  }
  const failures = groupEvents(rawFailures);
  return {deliveries, failures};
}

function pulseViews(state) {
  return Object.fromEntries(Object.entries(pulses).map(([id, spec]) => {
    const marker = markerAt(state, id);
    const location = marker.node ?? (marker.status === 'waiting' ? spec.at : null);
    const gate = location && gateOf(location);
    const targetGate = gateName(spec.gate);
    return [id, {
      id,
      status: marker.status,
      location,
      locationLabel: location ? nodeLabel(location) : null,
      receivingGate: gate ? nodeLabel(gate) : null,
      receivingGateId: gate,
      targetGate,
      targetGateId: spec.gate,
      requiredPhases: windows[spec.gate],
      deadline: spec.due,
      release: spec.release,
    }];
  }));
}

function arrivalNote(entry) {
  const {id, status, phase, toLabel, actualGate, actualGateId, targetGate, targetGateId, requiredPhases, deadline} = entry;
  if (status === 'delivered') {
    return `received by ${actualGate} on phase ${phase}`;
  }
  if (status === 'collision') return `${entry.pulses.join(' and ')} reached ${toLabel} on the same beat`;
  if (status === 'closed gate') {
    return `${actualGate} opens on phase ${requiredPhases.join(' or ')}, not phase ${phase}`;
  }
  if (status === 'wrong gate') {
    return `${toLabel} is not ${id}'s receiving gate; it needs ${targetGate}`;
  }
  if (status === 'late') {
    return `${id} arrived after its deadline beat ${deadline}`;
  }
  return `moved to ${toLabel}`;
}

function turnEvents(previous, next, toggle) {
  const gathered = gatherArrivals(nodes, pulses, previous.markers, next.switchTo, next.tick);
  const grouped = new Map();
  const arrivals = [];
  for (const [destination, ids] of Object.entries(gathered.incoming)) {
    for (const id of ids) {
      const spec = pulses[id];
      const marker = markerAt(next, id);
      const gate = gateOf(destination);
      const entry = {
        id,
        from: markerAt(previous, id).node ?? (markerAt(previous, id).status === 'waiting' ? spec.at : null),
        to: destination,
        toLabel: nodeLabel(destination),
        actualGate: gate ? nodeLabel(gate) : null,
        actualGateId: gate,
        actualPhases: gate ? windows[gate] : null,
        phase: next.tick % 3,
        status: marker.status,
        targetGate: gateName(spec.gate),
        targetGateId: spec.gate,
        requiredPhases: windows[spec.gate],
        deadline: spec.due,
      };
      entry.note = arrivalNote(entry);
      if (marker.status === 'collision') {        const key = `${destination}/${next.tick}`;
        const found = grouped.get(key);
        if (found) {
          found.pulses.push(id);
          found.note = arrivalNote({...found, pulses:found.pulses});
        } else {
          grouped.set(key, {...entry, pulses:[id], note:arrivalNote({...entry, pulses:[id]})});
        }
      } else {
        arrivals.push(entry);
      }
    }
  }
  for (const entry of grouped.values()) {
    arrivals.push({
      ...entry,
      collision:true,
      reason:`${entry.pulses.join(' and ')} collided at ${entry.toLabel}`,
    });
  }
  return arrivals;
}

function makeStep(previous, state, toggle, index) {
  const beat = state.tick;
  const cut = toggle === null ? null : {
    switchId: toggle,
    fromNode: toggle,
    toNode: nodes[toggle].next[state.switchTo[toggle]],
    label: `${toggle} → ${nodes[toggle].next[state.switchTo[toggle]]}`,
  };
  return {
    index,
    beat,
    phase: beat % 3,
    toggle,
    change: cut,
    switchTo: {...state.switchTo},
    markers: Object.fromEntries(Object.entries(state.markers).map(([id, marker]) => [id, {...marker}])),
    pulses: pulseViews(state),
    arrivals: previous ? turnEvents(previous, state, toggle) : [],
    isCurrent: index === 0,
    gates: [...new Set(Object.values(pulses).map(spec => spec.gate))].map(gate => ({
      id: gate,
      name: gateName(gate),
      opens: windows[gate],
      openNow: windows[gate].includes(beat % 3),
    })),
  };
}

function buildSteps(start, moves) {
  const steps = [];
  let state = start;
  steps.push(makeStep(null, state, null, 0));
  for (const [index, move] of moves.entries()) {
    const next = takeTurn(state, move);
    steps.push(makeStep(state, next, move, index + 1));
    state = next;
  }
  return {steps, endState:state};
}

function toggleSummary(steps) {
  const changes = [];
  for (const step of steps) {
    if (step.toggle !== null) {
      changes.push({beat:step.beat, switchId:step.toggle, to:step.change.toNode, label:step.change.label});
    }
  }
  return changes;
}

function completionEvents(steps) {
  const beats = {};
  for (const step of steps.slice(1)) {
    for (const arrival of step.arrivals) {
      for (const id of arrival.pulses ?? [arrival.id]) {
        if (arrival.status === 'delivered' && beats[id] === undefined) {
          beats[id] = step.beat;
        }
      }
    }
  }
  return beats;
}

function baseResult(history, shift, current, facts) {
  return {
    shift,
    status: 'impossible',
    ok: false,
    startTick: current.tick,
    start: current,
    startSignature: stateSignature(current),
    historyLength: history.length,
    moves: [],
    switchCount: 0,
    finishTick: current.tick,
    steps: [makeStep(null, current, null, 0)],
    toggles: [],
    delivered: allGood(current),
    deliveries: {...facts.deliveries},
    combined: {
      required: shift === 'combined',
      satisfied: false,
      deliveryBeat: null,
    },
    failure: null,
    failures: facts.failures,
    message: '',
  };
}

function impossibleResult(base, reasonCode, message, extra = {}) {
  return {
    ...base,
    status: 'impossible',
    ok: false,
    reasonCode,
    message,
    failure: extra.failure ?? base.failures.at(-1) ?? null,
    ...extra,
  };
}

function deadlineFailure(current, duePulse) {
  return {
    beat: current.tick,
    status: 'late',
    node: markerAt(current, duePulse).node,
    phase: current.tick % 3,
    pulses: [duePulse],
    reason: `${duePulse} cannot reach ${gateName(pulses[duePulse].gate)} by its deadline beat ${pulses[duePulse].due}`,
  };
}

function transitionFailures(previous, next) {
  return historyFacts([previous, next]).failures;
}

function search(start, {shift, combinedSatisfied, limit}) {
  const candidates = [];
  const deadEnds = [];
  let layer = new Map();
  const initial = {state:start, moves:[], switchCount:0, combinedSatisfied};
  layer.set(`${stateSignature(start)}#${combinedSatisfied}`, initial);

  for (let beat = start.tick + 1; beat <= limit; beat += 1) {
    const nextLayer = new Map();
    for (const path of layer.values()) {
      for (const toggle of [null, ...switches]) {
        const next = takeTurn(path.state, toggle);
        const moves = [...path.moves, toggle];
        const switchCount = path.switchCount + (toggle === null ? 0 : 1);

        let satisfied = path.combinedSatisfied;
        const ivoryNow = deliveryEvent(path.state, next, 'ivory');
        const emberNow = deliveryEvent(path.state, next, 'ember');
        if (shift === 'combined' && !satisfied && (ivoryNow || emberNow)) {
          if (ivoryNow && emberNow) satisfied = true;
          else {
            deadEnds.push({
              beat: next.tick,
              reason: 'the combined shift requires ivory and ember on the same receiving beat',
              failure: {
                beat: next.tick,
                status: 'separated delivery',
                pulses: [ivoryNow ? 'ivory' : 'ember'],
                reason: `${ivoryNow ? 'ivory' : 'ember'} would be received alone on beat ${next.tick}; the combined shift requires ivory and ember on one beat`,
              },
              state: next,
            });
            continue;
          }
        }

        if (isFinished(next)) {
          if (allGood(next)) {
            candidates.push({state:next, moves, switchCount, combinedSatisfied:satisfied});
          } else {
            const failures = transitionFailures(path.state, next);
            deadEnds.push({
              beat: next.tick,
              reason: failures[0]?.reason ?? 'run ended without delivering every pulse',
              failure: failures[0] ?? null,
              state: next,
            });
          }
          continue;
        }
        if (isFailed(next)) {
          const failures = transitionFailures(path.state, next);
          deadEnds.push({
            beat: failures[0]?.beat ?? next.tick,
            reason: failures[0]?.reason ?? 'an already failed pulse cannot be revived',
            failure: failures[0] ?? null,
            state: next,
          });
          continue;
        }
        if (beat >= limit) {
          deadEnds.push({
            beat: next.tick,
            reason: 'no remaining beat can meet the last deadline',
            failure: null,
            state: next,
          });
          continue;
        }

        const key = `${stateSignature(next)}#${satisfied}`;
        const found = nextLayer.get(key);
        if (!found || switchCount < found.switchCount) {
          nextLayer.set(key, {state:next, moves, switchCount, combinedSatisfied:satisfied});
        }
      }
    }
    layer = nextLayer;
    if (layer.size === 0) break;
  }
  return {candidates, deadEnds};
}

function chooseCandidate(candidates) {
  return candidates.slice().sort((left, right) => (
    left.switchCount - right.switchCount
    || left.state.tick - right.state.tick
    || left.moves.map(move => move ?? '~').join(',').localeCompare(right.moves.map(move => move ?? '~').join(','))
  ))[0];
}

function plannedResult(base, candidate, {shift, combinedSatisfied}) {
  const {steps, endState} = buildSteps(base.start, candidate.moves);
  const deliveries = {...base.deliveries, ...completionEvents(steps)};
  const toggles = toggleSummary(steps);
  const combinedDeliveryBeat = deliveries.ivory !== null && deliveries.ivory === deliveries.ember
    ? deliveries.ivory : null;
  return {
    ...base,
    status: 'ok',
    ok: true,
    moves: candidate.moves,
    switchCount: candidate.switchCount,
    finishTick: endState.tick,
    endState,
    steps,
    toggles,
    delivered: allGood(endState),
    deliveries,
    combined: {
      required: shift === 'combined',
      satisfied: shift === 'combined'
        ? (combinedSatisfied || combinedDeliveryBeat !== null)
        : (deliveries.ivory === deliveries.ember && deliveries.ivory !== null),
      deliveryBeat: combinedDeliveryBeat,
    },
    failure: null,
    message: '',
  };
}

/**
 * Plan the remaining beats from the position produced by `history`.
 * `history` is the exact live move list (null for a wait, a switch id for a
 * one-switch beat).  Nothing is written to the game here.
 */
export function planSchedule(history, options = {}) {
  assertHistory(history);
  const shift = options.shift ?? options.mode ?? 'daily';
  if (!shiftModes.includes(shift)) throw new Error(`Unknown shift: ${shift}`);
  const frames = replay(history);
  const current = frames.at(-1);
  const facts = historyFacts(frames);
  const base = baseResult(history, shift, current, facts);

  if (allGood(current)) {
    const alreadyCombined = facts.deliveries.ivory !== null
      && facts.deliveries.ivory === facts.deliveries.ember;
    if (shift === 'combined' && !alreadyCombined) {
      return impossibleResult(base,
        'combined-separated',
        'Both early pulses are already delivered, but not on the same beat, so this run cannot become a combined shift.',
        {combined:{required:true,satisfied:false,deliveryBeat:null}, delivered:true});
    }
    return {
      ...base,
      status:'complete',
      ok:true,
      finishTick:current.tick,
      delivered:true,
      endState:current,
      combined:{
        required:shift === 'combined',
        satisfied:alreadyCombined,
        deliveryBeat:alreadyCombined ? facts.deliveries.ivory : null,
      },
      message:'All pulses have already been delivered.',
    };
  }

  if (isFinished(current)) {
    return impossibleResult(base,
      'finished',
      `No legal continuation: the run already ended on beat ${current.tick}. ${formatFailureList(facts.failures)} Terminal pulses cannot be revived.`,
      {delivered:false});
  }

  if (isFailed(current)) {
    return impossibleResult(base,
      'failed-pulse',
      `No legal continuation: a pulse has already failed and terminal pulses cannot be revived. ${formatFailureList(facts.failures)}`,
      {delivered:false});
  }

  for (const [id, spec] of Object.entries(pulses)) {
    if (current.markers[id].status !== 'delivered' && current.tick >= spec.due) {
      return impossibleResult(base,
        'deadline',
        `No legal continuation: ${id} has not reached ${gateName(spec.gate)} by beat ${current.tick}, which is already its deadline beat ${spec.due}.`,
        {failure:deadlineFailure(current, id), delivered:false});
    }
  }

  // A combined shift needs the two early pulses to share their receiving beat.
  if (shift === 'combined') {
    const ivoryBeat = facts.deliveries.ivory;
    const emberBeat = facts.deliveries.ember;
    if (ivoryBeat !== null && emberBeat !== null && ivoryBeat !== emberBeat) {
      return impossibleResult(base,
        'combined-separated',
        `ivory was received on beat ${ivoryBeat} and ember on beat ${emberBeat}, so they were already delivered on separate beats. This run cannot be combined now.`,
        {combined:{required:true,satisfied:false,deliveryBeat:null}});
    }
    if (ivoryBeat !== null && emberBeat === null) {
      return impossibleResult(base,
        'combined-separated',
        `ivory was already received on beat ${ivoryBeat}, so ember cannot share that receiving beat. This run cannot be combined now.`,
        {combined:{required:true,satisfied:false,deliveryBeat:null}});
    }
    if (emberBeat !== null && ivoryBeat === null) {
      return impossibleResult(base,
        'combined-separated',
        `ember was already received on beat ${emberBeat}, so ivory cannot share that receiving beat. This run cannot be combined now.`,
        {combined:{required:true,satisfied:false,deliveryBeat:null}});
    }
  }

  const pendingDue = Object.entries(pulses)
    .filter(([id]) => current.markers[id].status !== 'delivered')
    .map(([, spec]) => spec.due);
  const limit = Math.max(...pendingDue);
  const combinedSatisfied = shift === 'combined'
    && facts.deliveries.ivory !== null
    && facts.deliveries.ivory === facts.deliveries.ember;
  const {candidates, deadEnds} = search(current, {shift, combinedSatisfied, limit});
  const best = chooseCandidate(candidates);

  if (best) return plannedResult(base, best, {shift, combinedSatisfied});

  // A plan was impossible before any beat was committed: point at the real
  // failed receiving beat if the run has one, otherwise at the deepest actual
  // dead end that the whole-harbor search reached.
  const witness = deadEnds.at(-1);
  const searched = witness ?? null;
  const representative = searched ? {
    beat:searched.beat,
    status:'no path',
    node:null,
    phase:searched.beat % 3,
    pulses:Object.keys(pulses).filter(id => searched.state.markers[id].status !== 'delivered'),
    reason:searched.reason,
  } : null;
  const pointed = facts.failures.at(-1) ?? representative;
  const title = shift === 'combined' ? 'combined shift' : 'daily shift';
  const why = pointed
    ? ` No later beat reaches a legal finish; the nearest dead end is beat ${pointed.beat}: ${pointed.reason}.`
    : '';
  return impossibleResult(base,
    shift === 'combined' ? 'combined-infeasible' : 'no-path',
    `No legal ${title} plan exists from beat ${current.tick}.${why}`,
    {failure:pointed, delivered:false});
}

function formatFailureList(failures) {
  if (!failures.length) return 'The position contains pulses that can no longer move.';
  return failures.map(failure => `Beat ${failure.beat}: ${failure.reason}.`).join(' ');
}

export function planDaily(history, options = {}) {
  return planSchedule(history, {...options, shift:'daily'});
}

export function planCombined(history, options = {}) {
  return planSchedule(history, {...options, shift:'combined'});
}

export function planBoth(history) {
  return {daily:planDaily(history), combined:planCombined(history)};
}

/**
 * Re-check that a generated plan still starts at the live position.  A plan
 * made before a manual switch, undo or reset must not be adopted later.
 */
export function planMatches(history, result) {
  if (!result || !Array.isArray(result.moves)) return false;
  if (!['ok', 'complete'].includes(result.status)) return false;
  const current = replay(history).at(-1);
  return result.startSignature === stateSignature(current);
}

/**
 * All moves that would actually be written if the plan were adopted now.
 * A partial adoption keeps only the first `count` previewed beats; the saved
 * history then really ends wherever that partial run ends.
 */
export function applyPlan(history, result, count = result?.moves?.length ?? 0) {
  if (!planMatches(history, result)) throw new Error('Plan is stale for the current harbor position');
  if (!Number.isInteger(count) || count < 0 || count > result.moves.length) {
    throw new Error('Invalid adoption length');
  }
  return [...history, ...result.moves.slice(0, count)];
}

// Friendly aliases for callers that prefer a shorter name.
export const plan = planSchedule;
export const buildPlan = planSchedule;
export const adoptPlan = applyPlan;
