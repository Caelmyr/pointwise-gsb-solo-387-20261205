import {nodes, switches, pulses, replay, isFinished} from './engine.mjs';
import {restore, save as saveHistory} from './src/store.mjs';
import {
  practicePulses, replayPractice, isPracticeFinished,
  normalizeCommand, serializeCommand, lockDescription,
} from './src/practice.mjs';
import {parseSchedule, EXAMPLE_FIRST, EXAMPLE_SECOND, EXAMPLE_SECOND_SHIFTED} from './src/schedule.mjs';
import {
  restorePractice, savePractice, restoreMode, saveMode,
} from './src/practice-store.mjs';
import {renderPreviewTable, rowColumns} from './src/preview-view.mjs';

const byId = id => document.getElementById(id);
const palette = {ivory: '#f4eed4', ember: '#f07a60', mint: '#8ad6aa', coral: '#eea8d0'};

// ---- Normal class state (unchanged semantics and storage key) ----
let normalHistory = [];
try { normalHistory = restore(localStorage); } catch { normalHistory = []; }
let pending = null;

// ---- Practice class state: the formal run is the list of adopted/manual
// commands. Locks and lever positions are always rebuilt by replay. ----
let mode = restoreMode(localStorage);
let practiceCommands = [];
try { practiceCommands = restorePractice(localStorage); } catch { practiceCommands = []; }
let manualToken = serializeCommand({kind: 'wait'});
let preview = null; // {text, commands, frames, selectedTick}

function element(name, attrs = {}, text = null) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  if (text !== null) el.textContent = text;
  return el;
}
function button(text, click) {
  const el = document.createElement('button');
  el.textContent = text;
  el.onclick = click;
  return el;
}

function activeView() {
  if (mode === 'practice') {
    const frames = replayPractice(practiceCommands);
    return {mode, frames, state: frames.at(-1).state, specs: practicePulses};
  }
  const frames = replay(normalHistory).map(state => ({state, row: null}));
  return {mode, frames, state: frames.at(-1).state, specs: pulses};
}

function drawHarbor(view) {
  const {state} = view;
  const diagram = byId('harbor');
  diagram.replaceChildren();
  for (const [id, node] of Object.entries(nodes)) {
    for (const [index, id2] of (node.next || []).entries()) {
      const target = nodes[id2];
      diagram.append(element('line', {
        x1: node.x, y1: node.y, x2: target.x, y2: target.y,
        class: index === (state.switchTo[id] ?? 0) ? 'directed' : 'route',
      }));
    }
  }
  for (const [id, node] of Object.entries(nodes)) {
    let cls = 'station';
    if (node.terminal) cls = 'gate';
    else if (mode === 'normal' && id === pending) cls = 'pending';
    else if (mode === 'practice' && state.lock?.switch === id) cls = 'locknode';
    diagram.append(element('circle', {cx: node.x, cy: node.y, r: 4.5, class: cls}));
    diagram.append(element('text', {x: node.x, y: node.y + 1.4}, id));
    if (node.terminal) diagram.append(element('text', {x: node.x, y: node.y + 10, class: 'port-name'}, node.terminal));
    if (mode === 'practice' && state.lock?.switch === id) {
      const mark = element('g', {class: 'lock-mark', transform: `translate(${node.x} ${node.y - 7.6})`});
      mark.append(element('path', {d: 'M -1.7 -1.1 v -1.5 a 1.7 1.7 0 0 1 3.4 0 v 1.5', class: 'lock-shackle'}));
      mark.append(element('rect', {x: -2.7, y: -1.1, width: 5.4, height: 4.6, rx: 0.9, class: 'lock-body'}));
      diagram.append(mark);
    }
  }
  for (const [id, marker] of Object.entries(state.markers)) {
    if (marker.status !== 'active') continue;
    const {x, y} = nodes[marker.node];
    diagram.append(element('circle', {cx: x + 4.8, cy: y - 3.8, r: 2.5, fill: palette[id], class: 'pulse'}));
  }
}

function renderNormalControls() {
  const controls = byId('switches');
  controls.replaceChildren();
  const state = activeView().state;
  for (const id of switches) {
    const choice = state.switchTo[id];
    const el = button(`${id} → ${nodes[id].next[choice]}`, () => {
      pending = pending === id ? null : id;
      render();
    });
    el.setAttribute('aria-pressed', String(pending === id));
    controls.append(el);
  }
}

function renderManifest(view) {
  const overview = byId('manifest');
  overview.replaceChildren();
  for (const [id, spec] of Object.entries(view.specs)) {
    const cell = document.createElement('div');
    const label = document.createElement('strong');
    label.textContent = id;
    label.style.color = palette[id];
    const details = document.createElement('span');
    details.textContent = mode === 'practice'
      ? `${nodes[spec.gate].terminal} · 第${spec.release}拍出发 · 期限${spec.due}`
      : `${nodes[spec.gate].terminal} by ${spec.due}`;
    const result = document.createElement('b');
    result.textContent = view.state.markers[id].status;
    cell.append(label, details, result);
    overview.append(cell);
  }
}

function renderNotes(view) {
  const notes = byId('notes');
  const won = Object.values(view.state.markers).every(marker => marker.status === 'delivered');
  if (mode === 'normal') {
    const state = view.state;
    notes.textContent = won
      ? 'Harbor cleared. All pulses delivered.'
      : isFinished(state)
        ? `Run ended. ${state.notes.join(' · ')}`
        : state.notes.join(' · ');
    byId('advance').disabled = isFinished(state);
    byId('back').disabled = normalHistory.length === 0;
    return;
  }
  const latestRow = view.frames.at(-1).row;
  if (won) {
    notes.textContent = 'Harbor cleared. 四粒全部交完（练习班 coral 第 6 拍出发）。';
  } else if (isPracticeFinished(view.state)) {
    notes.textContent = `Run ended. ${latestRow ? latestRow.notes.join(' · ') : ''}`;
  } else {
    notes.textContent = latestRow ? latestRow.notes.join(' · ') : 'Beat 0 — 选择本拍指令后手动跑一拍，或读入指令表预演并采用。';
  }
  byId('practice-advance').disabled = isPracticeFinished(view.state);
  byId('practice-back').disabled = practiceCommands.length === 0;
}

function renderPracticeExtras(view) {
  byId('lock-status').textContent = lockDescription(view.state.lock);
  const report = byId('beat-report');
  report.replaceChildren();
  const row = view.frames.at(-1).row;
  if (!row) {
    report.textContent = '尚未跑拍：请求锁为空，全部拨杆在初始岔位（J→L、K→M、L→M、M→N、N→S）。';
    return;
  }
  const cols = rowColumns(row);
  const defs = [
    ['开头有车', cols.cars.text],
    ['请求留存', cols.retention.text],
    ['实际拨动', cols.flip.text],
    ['接货', cols.receipts.text],
  ];
  for (const [label, text] of defs) {
    const line = document.createElement('div');
    const tag = document.createElement('span');
    tag.className = 'report-tag';
    tag.textContent = label;
    const body = document.createElement('span');
    body.textContent = text;
    line.append(tag, body);
    report.append(line);
  }
}

function syncPicker() {
  document.querySelectorAll('.cmd-choice').forEach(btn => {
    btn.setAttribute('aria-pressed', String(btn.dataset.cmd === manualToken));
  });
}

function updateAdoptButton() {
  const btn = byId('adopt-btn');
  if (!preview || preview.selectedTick == null) {
    btn.disabled = true;
    btn.textContent = '采用到选中拍';
    return;
  }
  btn.disabled = false;
  btn.textContent = `采用到第 ${preview.selectedTick} 拍`;
}

function setParseStatus(message, kind = 'info') {
  const status = byId('parse-status');
  status.className = `parse-status ${kind}`;
  status.textContent = message;
}

function renderPreview() {
  const tbody = byId('preview-table').querySelector('tbody');
  if (!preview) {
    renderPreviewTable(tbody, [], null, selectCutoff);
  } else {
    renderPreviewTable(tbody, preview.frames, preview.selectedTick, selectCutoff);
  }
  updateAdoptButton();
}

function selectCutoff(tick) {
  if (!preview) return;
  preview.selectedTick = tick;
  renderPreview();
}

function runPreview() {
  const text = byId('schedule-text').value;
  const {commands, errors} = parseSchedule(text);
  const tbody = byId('preview-table').querySelector('tbody');
  if (errors.length > 0) {
    preview = null;
    renderPreviewTable(tbody, [], null, selectCutoff);
    updateAdoptButton();
    setParseStatus(errors.slice(0, 4).map(e => e.message).join('　'), 'error');
    return;
  }
  if (commands.length === 0) {
    preview = null;
    renderPreviewTable(tbody, [], null, selectCutoff);
    updateAdoptButton();
    setParseStatus('指令表为空：请输入至少一条指令（等 / 请求 J / 请求 L / … / 取消）。', 'error');
    return;
  }
  const frames = replayPractice(commands);
  preview = {text, commands, frames, selectedTick: null};
  renderPreviewTable(tbody, frames, null, selectCutoff);
  updateAdoptButton();
  setParseStatus(`预演完成，共 ${commands.length} 拍。点选表格中的某一拍作为采用截止拍；预演不会改动正式练习。`, 'ok');
}

function adoptPreview() {
  if (!preview || preview.selectedTick == null) return;
  if (byId('schedule-text').value !== preview.text) {
    preview = null;
    renderPreview();
    setParseStatus('指令表已在预演后修改，旧预演不能采用，请重新逐拍预演。', 'error');
    return;
  }
  const cut = preview.selectedTick;
  practiceCommands = preview.commands.slice(0, cut).map(normalizeCommand);
  savePractice(localStorage, practiceCommands);
  setParseStatus(`已采用第 1–${cut} 拍（${cut} 条指令）写入正式练习。撤销或重开后都按这些指令重放，恢复电锁与岔位。`, 'ok');
  render();
}

function setMode(next) {
  mode = next;
  saveMode(localStorage, mode);
  byId('normal-panel').hidden = mode !== 'normal';
  byId('practice-panel').hidden = mode !== 'practice';
  byId('schedule-section').hidden = mode !== 'practice';
  byId('mode-normal').setAttribute('aria-selected', String(mode === 'normal'));
  byId('mode-practice').setAttribute('aria-selected', String(mode === 'practice'));
  byId('mode-normal').classList.toggle('active', mode === 'normal');
  byId('mode-practice').classList.toggle('active', mode === 'practice');
  render();
}

function render() {
  const view = activeView();
  byId('tick').textContent = `第 ${view.state.tick} 拍 · 潮相 ${view.state.tick % 3}`;
  drawHarbor(view);
  renderManifest(view);
  renderNotes(view);
  if (mode === 'normal') renderNormalControls();
  else renderPracticeExtras(view);
  syncPicker();
  updateAdoptButton();
}

// ---- Normal class wiring (original behavior) ----
function saveNormal() {
  saveHistory(localStorage, normalHistory);
  render();
}
byId('advance').onclick = () => {
  normalHistory.push(pending);
  pending = null;
  saveNormal();
};
byId('back').onclick = () => {
  normalHistory.pop();
  pending = null;
  saveNormal();
};
byId('reset').onclick = () => {
  normalHistory = [];
  pending = null;
  saveNormal();
};

// ---- Practice manual wiring ----
document.querySelectorAll('.cmd-choice').forEach(btn => {
  btn.addEventListener('click', () => {
    manualToken = btn.dataset.cmd;
    syncPicker();
  });
});
byId('practice-advance').onclick = () => {
  practiceCommands.push(normalizeCommand(manualToken));
  manualToken = serializeCommand({kind: 'wait'});
  savePractice(localStorage, practiceCommands);
  render();
};
byId('practice-back').onclick = () => {
  practiceCommands.pop();
  savePractice(localStorage, practiceCommands);
  render();
};
byId('practice-reset').onclick = () => {
  practiceCommands = [];
  savePractice(localStorage, practiceCommands);
  render();
};

// ---- Schedule workshop wiring ----
byId('preview-btn').onclick = runPreview;
byId('adopt-btn').onclick = adoptPreview;
byId('schedule-text').addEventListener('input', () => {
  if (preview) {
    preview = null;
    renderPreview();
    setParseStatus('指令已更改，旧预演已失效，不能继续采用；请重新逐拍预演。', 'stale');
  }
});
function fillExample(text, autoPreview = true) {
  byId('schedule-text').value = text;
  preview = null;
  renderPreview();
  if (autoPreview) runPreview();
}
byId('fill-example-1').onclick = () => fillExample(EXAMPLE_FIRST);
byId('fill-example-2').onclick = () => fillExample(EXAMPLE_SECOND);
byId('fill-example-3').onclick = () => fillExample(EXAMPLE_SECOND_SHIFTED);

// ---- Class tabs ----
byId('mode-normal').onclick = () => setMode('normal');
byId('mode-practice').onclick = () => setMode('practice');

renderPreview();
setMode(mode);
