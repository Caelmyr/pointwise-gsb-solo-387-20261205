// Tide Signal — electric-lock practice class.
//
// The practice class reuses the original harbor map, pulse routes, collision
// rules, gate windows, tide phases and deadlines. The only schedule change is
// that coral departs at beat 6 instead of beat 5.
//
// One request lock stores at most one lever request. A command issued on beat n
// can first act on beat n+1. Every beat:
//   1. A cancel command removes the old request BEFORE the start-of-beat check,
//      and no other command may be issued on that beat.
//   2. The previous unfinished request is checked first. If a pulse is already
//      standing at that switch junction at beat start, the lock waits: the pulse
//      still follows the current (unchanged) branch and the wait reason plus the
//      cargo ids are recorded. The request stays in the lock.
//      If the junction is empty at beat start, the physical lever is thrown now,
//      before any pulse moves; the request leaves the lock.
//   3. All pulses move with the resulting switch positions. A car arriving at the
//      junction at beat end cannot retroactively block the throw.
//   4. Only now can the beat's new command enter the emptied lock. A new request
//      while the lock is occupied is refused for that beat and is never queued
//      or executed later.

import {nodes, switches, pulses, windows} from './harbor.mjs';
import {initialSwitches} from './switches.mjs';
import {gatherArrivals} from './arrivals.mjs';
import {receive} from './receiving.mjs';

export const PRACTICE_CORAL_RELEASE = 6;

export const practicePulses = Object.fromEntries(
  Object.entries(pulses).map(([id, spec]) => [
    id,
    id === 'coral' ? {...spec, release: PRACTICE_CORAL_RELEASE} : {...spec},
  ]),
);

export const COMMAND_KINDS = ['wait', 'request', 'cancel'];

export const waitCommand = () => ({kind: 'wait'});
export const requestCommand = switchId => {
  if (!switches.includes(switchId)) throw new Error(`Unknown switch: ${switchId}`);
  return {kind: 'request', switch: switchId};
};
export const cancelCommand = () => ({kind: 'cancel'});

export function normalizeCommand(value) {
  if (value === null || value === undefined) return waitCommand();
  if (typeof value === 'string') return parseToken(value);
  if (typeof value === 'object') {
    if (value.kind === 'wait') return waitCommand();
    if (value.kind === 'cancel') return cancelCommand();
    if (value.kind === 'request') return requestCommand(value.switch);
  }
  throw new Error('Invalid practice command');
}

// Compact, stable tokens used in persisted schedules: 'w' | 'c' | 'r:J'.
export function serializeCommand(command) {
  const cmd = normalizeCommand(command);
  if (cmd.kind === 'wait') return 'w';
  if (cmd.kind === 'cancel') return 'c';
  return `r:${cmd.switch}`;
}

export function parseToken(token) {
  if (token === 'w' || token === 'wait' || token === '等' || token === 'null') return waitCommand();
  if (token === 'c' || token === 'cancel' || token === '取消') return cancelCommand();
  let match = /^r\s*[:：]\s*([jklmn])$/i.exec(token);
  if (match) return requestCommand(match[1].toUpperCase());
  match = /^(?:请求|申请|request|req)\s*[:：]?\s*([jklmn])$/i.exec(token);
  if (match) return requestCommand(match[1].toUpperCase());
  match = /^([jklmn])$/.exec(token);
  if (match) return requestCommand(match[1].toUpperCase());
  throw new Error(`Invalid practice command token: ${token}`);
}

export function formatCommand(command) {
  const cmd = normalizeCommand(command);
  if (cmd.kind === 'wait') return '等';
  if (cmd.kind === 'cancel') return '取消';
  return `请求 ${cmd.switch}`;
}

export function practiceStart() {
  return {
    tick: 0,
    switchTo: initialSwitches(),
    // lock is null or {switch, origin (beat the request was issued), waits:[]}
    lock: null,
    markers: Object.fromEntries(Object.keys(practicePulses).map(id => [id, {status: 'waiting'}])),
  };
}

export function isPracticeFinished(state) {
  return Object.values(state.markers).every(item => !['active', 'waiting'].includes(item.status));
}

function lockSnapshot(lock) {
  return lock ? {switch: lock.switch, origin: lock.origin, waits: lock.waits.map(w => ({...w, pulses: [...w.pulses]}))} : null;
}

// Advance exactly one beat with one instruction. Returns {state, row}; row is
// the four-column beat report used by the preview table and the manual record.
export function practiceStep(previous, command) {
  const cmd = normalizeCommand(command);
  const tick = previous.tick + 1;
  const switchTo = {...previous.switchTo};
  const row = {
    tick,
    command: cmd,
    commandLabel: formatCommand(cmd),
    // Column 1 — junction occupancy at the start of this beat's lock check.
    junction: null,
    carsAtStart: [],
    // Lock lifecycle events for this beat.
    canceled: null,       // switch id whose request was canceled before check
    wait: null,           // {switch, pulses:[ids]} when the lock stayed closed
    flipped: null,        // {switch, from, to, branch} when the lever moved
    accepted: null,       // switch id of a new request stored after movement
    rejected: null,       // {switch, busy, origin} of a refused new request
    lockBefore: lockSnapshot(previous.lock),
    lockAfter: null,
    receipts: [],         // non-plain-active receiving outcomes this beat
    notes: [],
  };

  let lock = previous.lock ? {
    switch: previous.lock.switch,
    origin: previous.lock.origin,
    waits: previous.lock.waits.map(w => ({tick: w.tick, pulses: [...w.pulses]})),
  } : null;

  // Phase 0 — a cancel wipes the old request before the start check.
  if (cmd.kind === 'cancel') {
    if (lock) {
      row.canceled = lock.switch;
      row.notes.push(`第 ${tick} 拍取消：开检前移除 ${lock.switch} 请求（第 ${lock.origin} 拍发出），电锁不动作、岔位保持`);
      lock = null;
    } else {
      row.notes.push(`第 ${tick} 拍取消，但请求锁本就为空`);
    }
  } else if (lock) {
    // Phase 1 — service the previous unfinished request against beat-start cars.
    row.junction = lock.switch;
    const occupants = Object.entries(previous.markers)
      .filter(([, marker]) => marker.status === 'active' && marker.node === lock.switch)
      .map(([id]) => id);
    row.carsAtStart = occupants.map(id => ({id, node: lock.switch}));

    if (occupants.length > 0) {
      const record = {tick, pulses: [...occupants]};
      lock.waits.push(record);
      row.wait = {switch: lock.switch, pulses: [...occupants]};
      row.notes.push(`第 ${tick} 拍电锁等候：${occupants.join('、')} 已站在 ${lock.switch} 岔口，按原岔位 ${nodes[lock.switch].next[switchTo[lock.switch] ?? 0]} 正常放行，请求留存`);
    } else {
      const from = switchTo[lock.switch] ?? 0;
      const to = 1 - from;
      switchTo[lock.switch] = to;
      row.flipped = {switch: lock.switch, from, to, branch: nodes[lock.switch].next[to]};
      row.notes.push(`第 ${tick} 拍开头 ${lock.switch} 无车，先完成实体拨杆：${lock.switch} ${from}→${to}（拨向 ${nodes[lock.switch].next[to]}），随后所有脉冲才移动`);
      lock = null;
    }
  }

  // Phase 2 — every pulse moves with the (possibly just updated) lever layout.
  const {incoming, idle} = gatherArrivals(nodes, practicePulses, previous.markers, switchTo, tick);
  const markers = {...idle};
  for (const [destination, ids] of Object.entries(incoming)) {
    for (const id of ids) {
      const spec = practicePulses[id];
      const status = receive(windows, destination, ids.length, spec, tick);
      markers[id] = {node: destination, status};
      if (status !== 'active') {
        row.receipts.push({
          id,
          destination,
          terminal: nodes[destination]?.terminal ?? null,
          count: ids.length,
          status,
          tick,
        });
        row.notes.push(`第 ${tick} 拍接货判定：${id} 在 ${destination}（${statusZh(status)}）`);
      }
    }
  }

  // Phase 3 — the beat's new instruction reaches the lock only now.
  if (cmd.kind === 'request') {
    if (lock === null) {
      lock = {switch: cmd.switch, origin: tick, waits: []};
      row.accepted = cmd.switch;
      row.notes.push(`第 ${tick} 拍新指令入请求锁：请求 ${cmd.switch}（唯一锁位），最早第 ${tick + 1} 拍开始动作`);
    } else {
      row.rejected = {switch: cmd.switch, busy: lock.switch, origin: lock.origin};
      row.notes.push(`第 ${tick} 拍拒收新请求 ${cmd.switch}：请求锁仍被 ${lock.switch} 占用（第 ${lock.origin} 拍发出）；该指令不排队、以后也不补执行`);
    }
  }

  row.lockAfter = lockSnapshot(lock);
  const state = {tick, switchTo, lock, markers};
  return {state, row};
}

// Frames[0] is the beat-0 start; frames[t] is after the t-th command and carries
// the beat report row for that beat. Replaying adopted commands is the only
// source of truth for locks and lever positions (never reverse-read the diagram).
export function replayPractice(commands) {
  const frames = [{state: practiceStart(), row: null}];
  for (const command of commands) {
    frames.push(practiceStep(frames.at(-1).state, command));
  }
  return frames;
}

export function practiceRunSummary(frames) {
  const state = frames.at(-1).state;
  const delivered = Object.entries(state.markers)
    .filter(([, m]) => m.status === 'delivered')
    .map(([id]) => id);
  return {state, delivered, cleared: delivered.length === Object.keys(practicePulses).length};
}

export const STATUS_ZH = {
  delivered: '接货完成',
  collision: '撞货',
  late: '超期',
  'closed gate': '潮闸关闭',
  'wrong gate': '错收件闸',
  active: '行进中',
  waiting: '未出发',
};

export function statusZh(status) {
  return STATUS_ZH[status] ?? status;
}

export function lockDescription(lock) {
  if (!lock) return '请求锁空闲';
  const waits = lock.waits.length
    ? `，已占用等候 ${lock.waits.length} 次（${lock.waits.map(w => `第 ${w.tick} 拍：${w.pulses.join('、')}`).join('；')}）`
    : '，尚未发生占用等候';
  return `请求锁：${lock.switch}（第 ${lock.origin} 拍发出）${waits}`;
}
