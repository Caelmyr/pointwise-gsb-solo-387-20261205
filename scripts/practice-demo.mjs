#!/usr/bin/env node
// Executable walkthrough of the three acceptance tables for the electric-lock
// practice class. Prints the four preview columns and asserts the exact beats
// described in the task. Run: node scripts/practice-demo.mjs
import {replayPractice} from '../src/practice.mjs';
import {parseSchedule, EXAMPLE_FIRST, EXAMPLE_SECOND, EXAMPLE_SECOND_SHIFTED} from '../src/schedule.mjs';
import {rowColumns} from '../src/preview-view.mjs';

let failures = 0;
const check = (cond, message) => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${message}`);
  if (!cond) failures += 1;
};

function walk(title, text) {
  const {commands, errors} = parseSchedule(text);
  if (errors.length) {
    console.error(errors.map(e => e.message).join('\n'));
    process.exit(1);
  }
  const frames = replayPractice(commands);
  console.log(`\n=== ${title} ===`);
  frames.slice(1).forEach(frame => {
    const row = frame.row;
    const cols = rowColumns(row);
    console.log(`第 ${row.tick} 拍 [${row.commandLabel}]`);
    console.log(`  开头有车: ${cols.cars.text}`);
    console.log(`  请求留存: ${cols.retention.text}`);
    console.log(`  实际拨动: ${cols.flip.text}`);
    console.log(`  接货:     ${cols.receipts.text}`);
  });
  return frames;
}

const first = walk('场景一：等、请求 J、请求 L、等', EXAMPLE_FIRST);
check(first[3].row.wait?.pulses.join() === 'ivory', '第 3 拍 J 锁因 ivory 占用等候并记下货粒');
check(first[3].state.markers.ivory.node === 'L' && first[3].state.switchTo.J === 0, '第 3 拍 ivory 按原岔位 J→L，J 未拨');
check(first[3].row.rejected?.switch === 'L' && first[3].row.rejected.busy === 'J', '第 3 拍新请求 L 因 J 忙锁拒收');
check(first[4].row.flipped?.switch === 'J' && first[4].state.switchTo.J === 1, '第 4 拍开头 J 空，真正拨 J（0→1）');

const canceled = walk('场景一改：第 4 拍改为取消', '等、请求 J、请求 L、取消');
check(canceled[4].row.canceled === 'J' && canceled[4].row.flipped === null, '第 4 拍取消在开检前移除 J');
check(canceled[4].state.switchTo.J === 0 && canceled[4].state.lock === null, '取消后 J 不动、锁为空');
check(canceled.at(-1).state.switchTo.L === 0, '被拒收的 L 请求没有偷偷执行');

const second = walk('场景二：N 请求在第 7 拍', EXAMPLE_SECOND);
check(second[8].row.wait?.switch === 'N' && second[8].row.wait.pulses.join() === 'mint', '第 8 拍 N 因 mint 占用等候');
check(second[8].state.markers.mint.status === 'delivered' && second[8].state.markers.mint.node === 'S', '第 8 拍 mint 照旧过 N 并在 Sable 接货');
check(second[9].row.flipped?.switch === 'N' && second[9].row.flipped.to === 1, 'N 最早第 9 拍真正拨向 G');
check(second[10].state.markers.coral.status === 'delivered' && second[10].state.markers.coral.node === 'G', 'coral 第 10 拍进 Nacre');
check(Object.values(second.at(-1).state.markers).every(m => m.status === 'delivered'), '四粒全部交完');
check(second[8].state.lock.origin === 7 && second[8].state.lock.waits.length === 1, '采用到第 8 拍重开：N 原发第 7 拍且有一次等候');

const shifted = walk('场景三：N 请求挪到第 8 拍', EXAMPLE_SECOND_SHIFTED);
check(shifted[8].row.accepted === 'N' && shifted[8].state.lock.origin === 8 && shifted[8].state.lock.waits.length === 0, '第 8 拍 N 请求在跑车后入锁，原发拍为 8');
check(shifted[8].row.wait === null, '这份没有经过占用等候');
check(shifted[9].row.flipped?.switch === 'N', '挪后仍在第 9 拍拨 N');
check(Object.values(shifted.at(-1).state.markers).every(m => m.status === 'delivered'), '挪后日程同样四粒交完');
check(shifted[8].state.lock.origin !== second[8].state.lock.origin, '两份采用到第 8 拍：请求原发拍 7 vs 8 可区分');

console.log(`\n${failures === 0 ? '全部验收断言通过' : `${failures} 条断言失败`}`);
process.exit(failures === 0 ? 0 : 1);
