import assert from 'node:assert/strict';
import test from 'node:test';
import {nodes, pulses} from '../src/harbor.mjs';
import {
  practicePulses, practiceStart, practiceStep, replayPractice,
  isPracticeFinished, requestCommand, waitCommand, cancelCommand,
  serializeCommand, parseToken, lockDescription,
} from '../src/practice.mjs';
import {parseSchedule, scheduleToText, EXAMPLE_FIRST, EXAMPLE_SECOND, EXAMPLE_SECOND_SHIFTED} from '../src/schedule.mjs';
import {rowColumns} from '../src/preview-view.mjs';
import {restorePractice, savePractice, practiceHistoryKey} from '../src/practice-store.mjs';

const memory = () => {
  const data = new Map();
  return {getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value)};
};
const parsed = text => parseSchedule(text).commands;
const labels = frames => frames.slice(1).map(f => f.row.commandLabel);
const allDelivered = frames => Object.values(frames.at(-1).state.markers).every(m => m.status === 'delivered');

test('practice class changes only coral departure to beat 6; normal spec stays at 5', () => {
  assert.equal(practicePulses.coral.release, 6);
  assert.equal(pulses.coral.release, 5);
  for (const id of ['ivory', 'ember', 'mint']) assert.equal(practicePulses[id].release, pulses[id].release);
  assert.equal(practicePulses.ivory.gate, 'G');
  assert.equal(practicePulses.coral.gate, 'G');
  assert.equal(practicePulses.ember.gate, 'S');
  assert.equal(practicePulses.mint.gate, 'S');
});

test('the instruction parser reads the exact first acceptance table', () => {
  const {commands, errors} = parseSchedule(EXAMPLE_FIRST);
  assert.deepEqual(errors, []);
  assert.deepEqual(commands.map(c => c.kind), ['wait', 'request', 'request', 'wait']);
  assert.deepEqual(commands.map(c => c.switch ?? null), [null, 'J', 'L', null]);
  assert.equal(scheduleToText(commands), EXAMPLE_FIRST);
});

test('the parser reads both ten-beat acceptance tables and locates the N request origin', () => {
  const a = parseSchedule(EXAMPLE_SECOND);
  const b = parseSchedule(EXAMPLE_SECOND_SHIFTED);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  assert.equal(a.commands.length, 10);
  assert.equal(b.commands.length, 10);
  assert.equal(a.commands[6].kind, 'request');
  assert.equal(a.commands[6].switch, 'N'); // beat 7
  assert.equal(b.commands[7].kind, 'request');
  assert.equal(b.commands[7].switch, 'N'); // beat 8
  assert.deepEqual(labels(replayPractice(a.commands)),
    ['等', '请求 L', '等', '请求 J', '等', '等', '请求 N', '等', '等', '等']);
});

test('parser accepts line breaks, beat labels, tokens and JSON arrays', () => {
  assert.deepEqual(parsed('等\n请求 J\n请求 L\n等').map(c => c.kind), ['wait', 'request', 'request', 'wait']);
  const withLabels = parsed('第1拍 等\n2. 请求K\n第 3 拍：取消');
  assert.deepEqual(withLabels.map(c => serializeCommand(c)), ['w', 'r:K', 'c']);
  const nested = parseSchedule('[["w","r:J","c"]]');
  assert.deepEqual(nested.commands, []);
  assert.equal(nested.errors.length, 1);
  const json = parseSchedule(JSON.stringify(['等', '请求 M', '取消']));
  assert.deepEqual(json.commands.map(c => serializeCommand(c)), ['w', 'r:M', 'c']);
  assert.ok(parseSchedule('请求 Z').errors.length > 0);
  assert.ok(parseSchedule('乱七八糟').errors.length > 0);
  assert.deepEqual(parseSchedule('').commands, []);
});

test('scenario one beat 3: ivory crosses J on the old branch, J waits and L is rejected busy', () => {
  const frames = replayPractice(parsed(EXAMPLE_FIRST));
  const f3 = frames[3];
  assert.equal(f3.state.tick, 3);
  // ivory reached J at beat 2 and crosses J -> L on beat 3 with J still at branch 0.
  assert.equal(f3.state.markers.ivory.node, 'L');
  assert.equal(f3.state.markers.ivory.status, 'active');
  assert.equal(f3.state.switchTo.J, 0);
  // The lock check saw ivory standing at J at beat start.
  assert.deepEqual(f3.row.junction, 'J');
  assert.deepEqual(f3.row.carsAtStart.map(c => c.id), ['ivory']);
  assert.deepEqual(f3.row.wait, {switch: 'J', pulses: ['ivory']});
  assert.equal(f3.row.flipped, null);
  assert.deepEqual(f3.state.lock, {
    switch: 'J', origin: 2, waits: [{tick: 3, pulses: ['ivory']}],
  });
  // The beat-3 new request L is refused because the single lock is occupied.
  assert.deepEqual(f3.row.rejected, {switch: 'L', busy: 'J', origin: 2});
  const cols = rowColumns(f3.row);
  assert.match(cols.cars.text, /J：ivory/);
  assert.match(cols.retention.text, /J 请求留存.*ivory/);
  assert.match(cols.retention.text, /新请求 L 逐拍拒收/);
  assert.match(cols.flip.text, /不拨动/);
});

test('scenario one beat 4: empty J junction is flipped before pulses move', () => {
  const frames = replayPractice(parsed(EXAMPLE_FIRST));
  const f4 = frames[4];
  assert.deepEqual(f4.row.carsAtStart, []);
  assert.deepEqual(f4.row.flipped, {switch: 'J', from: 0, to: 1, branch: 'M'});
  assert.equal(f4.state.switchTo.J, 1);
  assert.equal(f4.state.lock, null);
  assert.match(rowColumns(f4.row).flip.text, /J：0 → 1（拨向 M）/);
});

test('changing beat 4 to cancel removes J before the check and J never moves', () => {
  const frames = replayPractice(parsed('等、请求 J、请求 L、取消'));
  const f4 = frames[4];
  assert.equal(f4.row.canceled, 'J');
  assert.equal(f4.row.flipped, null);
  assert.equal(f4.state.switchTo.J, 0);
  assert.equal(f4.state.lock, null);
  // The rejected L request from beat 3 is never silently executed later.
  assert.equal(frames.at(-1).state.switchTo.L, 0);
  assert.equal(frames[3].row.rejected.switch, 'L');
  assert.ok(!frames.slice(1).some(f => f.row.accepted === 'L'));
});

test('a refused request is not queued and does not execute after the lock frees', () => {
  // J requested beat 2 and waits at beat 3 for ivory; L's beat-3 request is refused;
  // beat 4 J flips. Continue with waits: L must stay at its initial branch forever.
  const frames = replayPractice(parsed('等、请求 J、请求 L、等、等、等、等、等'));
  assert.equal(frames[4].state.switchTo.J, 1);
  for (const f of frames.slice(1)) assert.equal(f.state.switchTo.L, 0);
  assert.ok(frames.slice(1).some(f => f.row.rejected?.switch === 'L'));
  assert.ok(!frames.slice(1).some(f => f.row.accepted === 'L'));
});

test('new requests on successive occupied beats are refused and recorded each beat', () => {
  const initial = {
    tick: 2,
    switchTo: {J: 0, K: 0, L: 0, M: 0, N: 0},
    lock: {switch: 'J', origin: 1, waits: []},
    markers: {
      ivory: {status: 'active', node: 'J'},
      ember: {status: 'waiting'}, mint: {status: 'waiting'}, coral: {status: 'waiting'},
    },
  };
  const step3 = practiceStep(initial, requestCommand('L'));
  assert.equal(step3.row.rejected?.switch, 'L');
  assert.equal(step3.row.rejected.busy, 'J');
  assert.equal(step3.state.lock.switch, 'J');
  // Another car is at J at the next beat start: the lock still cannot be replaced.
  const before4 = {...step3.state, markers: {...step3.state.markers, ivory: {status: 'active', node: 'J'}}};
  const step4 = practiceStep(before4, requestCommand('M'));
  assert.equal(step4.row.rejected?.switch, 'M');
  assert.equal(step4.row.rejected.origin, 1); // the original J request origin is preserved
  assert.deepEqual(step4.state.lock.waits.map(w => w.tick), [3, 4]);
  assert.equal(step4.state.switchTo.J, 0);
  assert.equal(step4.state.switchTo.M, 0); // refused M never acted
});

test('scenario two: N waits at beat 8 for mint, flips beat 9, coral reaches Nacre beat 10', () => {
  const frames = replayPractice(parsed(EXAMPLE_SECOND));
  const f8 = frames[8];
  assert.deepEqual(f8.row.wait, {switch: 'N', pulses: ['mint']});
  assert.equal(f8.row.flipped, null);
  assert.equal(f8.state.switchTo.N, 0);
  // mint passes N on the original branch N->S and is accepted at open Sable phase 2.
  assert.equal(f8.state.markers.mint.node, 'S');
  assert.equal(f8.state.markers.mint.status, 'delivered');
  assert.equal(f8.state.markers.coral.node, 'M');
  assert.deepEqual(f8.state.lock, {switch: 'N', origin: 7, waits: [{tick: 8, pulses: ['mint']}]});

  const f9 = frames[9];
  assert.deepEqual(f9.row.flipped, {switch: 'N', from: 0, to: 1, branch: 'G'});
  assert.equal(f9.state.switchTo.N, 1);
  assert.equal(f9.state.markers.coral.node, 'N');

  const f10 = frames[10];
  assert.equal(f10.state.markers.coral.status, 'delivered');
  assert.equal(f10.state.markers.coral.node, 'G');
  assert.ok(allDelivered(frames));
  assert.equal(isPracticeFinished(frames.at(-1).state), true);
  // Receipt column reports all four handovers.
  const receipts = frames.slice(1).flatMap(f => f.row.receipts);
  assert.deepEqual(receipts.map(r => `${r.id}:${r.status}@${r.destination}`).sort(),
    ['coral:delivered@G', 'ember:delivered@S', 'ivory:delivered@G', 'mint:delivered@S'].sort());
});

test('shifted N request (beat 8) still flips on beat 9 but never occupies a wait', () => {
  const frames = replayPractice(parsed(EXAMPLE_SECOND_SHIFTED));
  const f8 = frames[8];
  assert.equal(f8.row.wait, null);
  assert.equal(f8.row.accepted, 'N');
  assert.deepEqual(f8.state.lock, {switch: 'N', origin: 8, waits: []});
  // mint still passes N normally on beat 8 (the request is stored only after movement).
  assert.equal(f8.state.markers.mint.status, 'delivered');
  assert.deepEqual(frames[9].row.flipped, {switch: 'N', from: 0, to: 1, branch: 'G'});
  assert.ok(!frames.slice(1).some(f => f.row.wait?.switch === 'N'));
  assert.ok(allDelivered(frames));
});

test('adopting both schedules through beat 8 and restoring shows different request origins', () => {
  const adoptA = parsed(EXAMPLE_SECOND).slice(0, 8);
  const adoptB = parsed(EXAMPLE_SECOND_SHIFTED).slice(0, 8);
  const storeA = memory(); savePractice(storeA, adoptA);
  const storeB = memory(); savePractice(storeB, adoptB);
  assert.equal(storeA.getItem(practiceHistoryKey), JSON.stringify(['w', 'r:L', 'w', 'r:J', 'w', 'w', 'r:N', 'w']));
  const restoredA = restorePractice(storeA);
  const restoredB = restorePractice(storeB);
  const lockA = replayPractice(restoredA).at(-1).state.lock;
  const lockB = replayPractice(restoredB).at(-1).state.lock;
  assert.equal(lockA.switch, 'N');
  assert.equal(lockA.origin, 7);
  assert.deepEqual(lockA.waits, [{tick: 8, pulses: ['mint']}]);
  assert.equal(lockB.origin, 8);
  assert.deepEqual(lockB.waits, []);
  assert.match(lockDescription(lockA), /第 7 拍发出/);
  assert.match(lockDescription(lockB), /第 8 拍发出/);
});

test('undo and restart reconstruct levers from adopted commands, never from drawn positions', () => {
  const commands = parsed(EXAMPLE_SECOND);
  const frames = replayPractice(commands);
  const at8 = frames[8].state;
  assert.equal(at8.switchTo.N, 0);
  // Pop the beat-8 command (a wait in schedule A): replay rebuilds beat 7 state,
  // where N request has just been stored with origin 7 and N is still 0.
  const popped = replayPractice(commands.slice(0, 7)).at(-1).state;
  assert.equal(popped.tick, 7);
  assert.deepEqual(popped.lock, {switch: 'N', origin: 7, waits: []});
  assert.equal(popped.switchTo.N, 0);
  // Pop the N request itself: lock empty, layout unchanged (N never flipped yet).
  const beforeN = replayPractice(commands.slice(0, 6)).at(-1).state;
  assert.equal(beforeN.lock, null);
  assert.equal(beforeN.switchTo.N, 0);
  // Restart is the beat-0 start with every lever at its initial branch.
  const fresh = practiceStart();
  assert.deepEqual(fresh.switchTo, {J: 0, K: 0, L: 0, M: 0, N: 0});
  assert.equal(fresh.lock, null);
  assert.equal(replayPractice([]).at(-1).state.tick, 0);
});

test('a car arriving at the target junction at beat end cannot block the already-performed flip', () => {
  // Hand-built beat-1 state: ivory at A; the J request from beat 1 is pending.
  const previous = {
    tick: 1,
    switchTo: {J: 0, K: 0, L: 0, M: 0, N: 0},
    lock: {switch: 'J', origin: 1, waits: []},
    markers: {
      ivory: {status: 'active', node: 'A'},
      ember: {status: 'waiting'},
      mint: {status: 'waiting'},
      coral: {status: 'waiting'},
    },
  };
  const {state, row} = practiceStep(previous, waitCommand());
  assert.deepEqual(row.flipped, {switch: 'J', from: 0, to: 1, branch: 'M'});
  assert.equal(state.switchTo.J, 1);
  assert.equal(state.markers.ivory.node, 'J'); // arrived after the throw
  assert.equal(state.lock, null);
  // The previous state was not mutated.
  assert.equal(previous.switchTo.J, 0);
  assert.equal(previous.lock.waits.length, 0);
});

test('cancel with an empty lock is recorded but changes nothing', () => {
  const {state, row} = practiceStep(practiceStart(), cancelCommand());
  assert.equal(row.canceled, null);
  assert.equal(row.flipped, null);
  assert.equal(state.tick, 1);
  assert.deepEqual(state.switchTo, {J: 0, K: 0, L: 0, M: 0, N: 0});
});

test('requesting an unknown switch throws and storage rejects bad packets', () => {
  assert.throws(() => requestCommand('C'), /Unknown switch/);
  const store = memory();
  store.setItem(practiceHistoryKey, JSON.stringify(['w', 'r:Z']));
  assert.throws(() => restorePractice(store), /Invalid practice command/);
  store.setItem(practiceHistoryKey, '{"not":"array"}');
  assert.throws(() => restorePractice(store), /Invalid practice schedule/);
  assert.equal(restorePractice(memory()).length, 0);
  assert.equal(parseToken('r:n').switch, 'N');
  assert.equal(serializeCommand(requestCommand('M')), 'r:M');
  assert.equal(serializeCommand(parseToken('请求 j')), 'r:J');
});

test('the four preview columns carry the expected headings content for the key beats', () => {
  const frames = replayPractice(parsed(EXAMPLE_SECOND));
  const headers = ['开头有车', '请求留存', '实际拨动', '接货'];
  assert.ok(headers.every(h => typeof h === 'string'));
  const b3 = rowColumns(frames[3].row);
  assert.equal(b3.cars.text.includes('L'), true); // beat 3 checks the L request: L is empty
  assert.match(b3.flip.text, /L：0 → 1（拨向 G）/);
  const b5 = rowColumns(frames[5].row);
  assert.match(b5.cars.text, /J：空/);
  assert.match(b5.flip.text, /J：0 → 1（拨向 M）/);
  const b8 = rowColumns(frames[8].row);
  assert.match(b8.cars.text, /N：mint/);
  assert.match(b8.retention.text, /留存/);
  assert.match(b8.flip.text, /不拨动/);
  assert.match(b8.receipts.text, /mint.*S·Sable：接货完成/);
  const b10 = rowColumns(frames[10].row);
  assert.match(b10.receipts.text, /coral → G·Nacre：接货完成/);
  // Harbor map invariants are untouched.
  assert.deepEqual(nodes.J.next, ['L', 'M']);
  assert.deepEqual(nodes.N.next, ['S', 'G']);
});
