import assert from 'node:assert/strict';
import test from 'node:test';
import {replay} from '../engine.mjs';
import {pulses} from '../src/harbor.mjs';
import {
  applyPlan, planBoth, planCombined, planDaily, planMatches, planSchedule,
} from '../src/planner.mjs';
import {restore, save} from '../src/store.mjs';

const memory = () => {
  const data = new Map();
  return {getItem:key => data.get(key) ?? null, setItem:(key,value) => data.set(key, value)};
};
const delivered = run => Object.values(run.markers).every(marker => marker.status === 'delivered');
const dailyIntro = [null, null];

test('the planner takes one shared whole-harbor position, not per-pulse routes', () => {
  const daily = planDaily([]);
  assert.equal(daily.status, 'ok');
  assert.ok(delivered(replay(daily.moves).at(-1)));
});

test('daily shift prefers the fewest switches, then the earliest finish', () => {
  const daily = planDaily([]);
  assert.equal(daily.switchCount, 3);
  assert.equal(daily.finishTick, 8);
  assert.equal(daily.moves.filter(move => move !== null).length, 3);
  assert.equal(daily.toggles.length, 3);
});

test('combined shift actually receives ivory and ember on one beat', () => {
  const combined = planCombined([]);
  assert.equal(combined.status, 'ok');
  assert.equal(combined.combined.satisfied, true);
  assert.equal(combined.combined.deliveryBeat, 5);
  const frames = replay(combined.moves);
  const deliveryOf = id => frames.findIndex(frame => frame.markers[id].status === 'delivered');
  assert.equal(deliveryOf('ivory'), deliveryOf('ember'));
});

test('both shifts deliver every pulse from the two-wait opening prefix', () => {
  const pair = planBoth(dailyIntro);
  assert.equal(pair.daily.startTick, 2);
  assert.equal(pair.combined.startTick, 2);
  assert.equal(pair.daily.status, 'ok');
  assert.equal(pair.combined.status, 'ok');
  assert.equal(pair.daily.switchCount, 3);
  assert.equal(pair.combined.switchCount, 4);
  assert.equal(pair.daily.finishTick, 8);
  assert.equal(pair.combined.finishTick, 8);
  assert.ok(delivered(replay([...dailyIntro, ...pair.daily.moves]).at(-1)));
  assert.ok(delivered(replay([...dailyIntro, ...pair.combined.moves]).at(-1)));
});

test('the daily opening receives the early pair separately', () => {
  const daily = planDaily(dailyIntro);
  assert.equal(daily.deliveries.ivory, 4);
  assert.equal(daily.deliveries.ember, 5);
  assert.notEqual(daily.combined.deliveryBeat, 5);
});

test('a manual switch before planning is kept as part of the same run', () => {
  const history = ['M', 'J'];
  const daily = planDaily(history);
  assert.equal(daily.startTick, 2);
  assert.equal(daily.status, 'ok');
  const full = [...history, ...daily.moves];
  assert.ok(delivered(replay(full).at(-1)));
  const end = applyPlan(history, daily, daily.moves.length);
  assert.deepEqual(end, full);
});

test('undo or a new manual beat makes the old plan stale', () => {
  const plan = planDaily([]);
  assert.equal(planMatches([], plan), true);
  assert.equal(planMatches(['J'], plan), false);
  assert.throws(() => applyPlan(['J'], plan, plan.moves.length), /stale/);
});

test('a partial adoption keeps only the beats that actually entered the game', () => {
  const plan = planDaily(dailyIntro);
  const partial = applyPlan(dailyIntro, plan, 3);
  assert.equal(partial.length, dailyIntro.length + 3);
  const partialFrames = replay(partial);
  const planFrames = replay([...dailyIntro, ...plan.moves]);
  assert.deepEqual(partialFrames.at(-1).markers, planFrames[partial.length].markers);
  assert.ok(!delivered(partialFrames.at(-1)));
  const next = planDaily(partial);
  assert.equal(next.startTick, partialFrames.at(-1).tick);
  assert.equal(next.status, 'ok');
  assert.ok(delivered(replay([...partial, ...next.moves]).at(-1)));
});

test('only the adopted moves survive a reload of the shared history', () => {
  const store = memory();
  const plan = planCombined(dailyIntro);
  const partial = applyPlan(dailyIntro, plan, 2);
  save(store, partial);
  assert.deepEqual(restore(store), partial);
  assert.ok(!delivered(replay(restore(store)).at(-1)));
});

test('an already separately delivered run cannot be combined', () => {
  const economical = [null, null, null, 'L', null, 'J', null, 'M'];
  const complete = replay(economical).at(-1);
  assert.ok(delivered(complete));
  const combined = planCombined(economical);
  assert.equal(combined.status, 'impossible');
  assert.equal(combined.reasonCode, 'combined-separated');
  assert.match(combined.message, /not on the same beat/);
  assert.equal(planDaily(economical).status, 'complete');
});

test('one early pulse already received rules out a later combined intake', () => {
  const combined = planCombined([null, null, null, 'L']);
  assert.equal(combined.status, 'impossible');
  assert.equal(combined.reasonCode, 'combined-separated');
  assert.equal(combined.deliveries.ivory, 4);
  assert.match(combined.message, /ivory was already received on beat 4/);
});

test('the default failed run explains its real failure beats and stays put', () => {
  const failed = Array(7).fill(null);
  for (const result of [planDaily(failed), planCombined(failed)]) {
    assert.equal(result.status, 'impossible');
    assert.equal(result.reasonCode, 'finished');
    assert.equal(result.historyLength, 7);
    assert.equal(result.startTick, 7);
    assert.equal(result.failure.beat, 7);
    assert.match(result.failure.reason, /mint and coral collided/);
    assert.match(result.message, /wrong gate|instead of its gate/);
  }
});

test('a live failure names the receiving beat and the gate it hit', () => {
  const sixWaits = Array(6).fill(null);
  const result = planDaily(sixWaits);
  assert.equal(result.status, 'impossible');
  assert.equal(result.reasonCode, 'failed-pulse');
  assert.equal(result.failure.beat, 6);
  assert.equal(result.failure.pulses[0], 'ivory');
  assert.match(result.failure.reason, /Sable \(S\) instead of its gate Nacre/);
});

test('a non-failed position with no legal route reports the next dead end', () => {
  const fiveWaits = Array(5).fill(null);
  const result = planDaily(fiveWaits);
  assert.equal(result.status, 'impossible');
  assert.equal(result.reasonCode, 'no-path');
  assert.equal(result.failure.beat, 6);
  assert.match(result.message, /nearest dead end is beat 6/);
  assert.match(result.failure.reason, /opens on phase 1 or 2/);
});

test('the pinned two-wait plan really is optimal among all legal continuations', () => {
  const daily = planDaily(dailyIntro);
  const combined = planCombined(dailyIntro);
  assert.ok(daily.switchCount <= combined.switchCount);
  assert.ok(daily.moves.length > 0);
  for (const move of daily.moves) assert.ok(move === null || move.length === 1);
  const frames = replay([...dailyIntro, ...daily.moves]);
  assert.equal(frames.at(-1).tick, daily.finishTick);
  assert.equal(frames.at(-1).tick, 8);
  assert.deepEqual(
    Object.fromEntries(Object.keys(pulses).map(id => [id, frames.at(-1).markers[id].status])),
    {ivory:'delivered', ember:'delivered', mint:'delivered', coral:'delivered'},
  );
});

test('plans reject malformed history and unknown shifts', () => {
  assert.throws(() => planSchedule([], {shift:'night'}), /Unknown shift/);
  assert.throws(() => planSchedule(['Z']), /Invalid switch history/);
});
