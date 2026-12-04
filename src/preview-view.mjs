// Rendering helpers for the beat-by-beat practice preview table.
// The four data columns are exactly: 开头有车 / 请求留存 / 实际拨动 / 接货.

import {nodes} from './harbor.mjs';
import {statusZh} from './practice.mjs';

export function carsColumn(row) {
  if (!row.junction) return {text: '—', detail: '本拍开检时锁内没有旧请求'};
  if (row.carsAtStart.length === 0) {
    return {text: `${row.junction}：空`, detail: `第 ${row.tick} 拍开始时没有脉冲站在 ${row.junction} 岔口，因此先拨杆再跑车`};
  }
  const names = row.carsAtStart.map(c => c.id).join('、');
  return {text: `${row.junction}：${names}`, detail: `第 ${row.tick} 拍开始时 ${names} 已站在 ${row.junction} 岔口，锁等候且不拨杆`};
}

export function retentionColumn(row) {
  const parts = [];
  if (row.canceled) {
    parts.push(`取消 ${row.canceled}：旧请求在开检前移除，本拍不下新指令`);
  }
  if (row.wait) {
    parts.push(`${row.wait.switch} 请求留存（原发第 ${row.lockBefore?.origin ?? '?'} 拍）· 占用等候：${row.wait.pulses.join('、')}`);
  }
  if (row.flipped && !row.wait && !row.canceled) {
    parts.push(`${row.flipped.switch} 请求完成并出锁（第 ${row.lockBefore?.origin ?? '?'} 拍发出）`);
  }
  if (row.accepted) {
    parts.push(`新请求 ${row.accepted} 入锁留存（第 ${row.tick} 拍发出，最早第 ${row.tick + 1} 拍动作）`);
  }
  if (row.rejected) {
    parts.push(`新请求 ${row.rejected.switch} 逐拍拒收：请求锁仍被 ${row.rejected.busy} 占用（${row.rejected.origin} 拍发出），不排队、不补执行`);
  }
  if (!parts.length) parts.push('请求锁空');
  return {text: parts.join('；'), detail: row.notes.join(' ')};
}

export function flipColumn(row) {
  if (row.flipped) {
    const branch = nodes[row.flipped.switch].next[row.flipped.to];
    return {text: `${row.flipped.switch}：${row.flipped.from} → ${row.flipped.to}（拨向 ${branch}）`, detail: '实体电锁拨杆在脉冲移动前完成'};
  }
  if (row.canceled) return {text: '不拨动（请求已取消）', detail: '取消发生在开检之前，岔位保持'};
  if (row.wait) return {text: `不拨动（${row.wait.switch} 有车等候）`, detail: '脉冲按原岔位正常通过，本拍只记录等候原因与货粒'};
  return {text: '无拨动', detail: '本拍没有完成中的拨杆请求'};
}

export function receiptsColumn(row) {
  if (row.receipts.length === 0) return {text: '—', detail: '本拍没有撞货、超期或收件闸结果'};
  const text = row.receipts.map(r => {
    const place = r.terminal ? `${r.destination}·${r.terminal}` : r.destination;
    const count = r.count > 1 ? `（同点 ${r.count} 粒）` : '';
    return `${r.id} → ${place}${count}：${statusZh(r.status)}`;
  }).join('；');
  return {text, detail: row.receipts.map(r => `${r.id} @${r.destination} tick ${r.tick}: ${r.status}`).join(' ')};
}

export function rowColumns(row) {
  return {
    cars: carsColumn(row),
    retention: retentionColumn(row),
    flip: flipColumn(row),
    receipts: receiptsColumn(row),
  };
}

function el(name, attrs = {}, text = null) {
  const node = document.createElement(name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text !== null) node.textContent = text;
  return node;
}

// Build the preview <tbody>. Each row is selectable as the adoption cutoff.
export function renderPreviewTable(tbody, frames, selectedTick, onSelect) {
  tbody.replaceChildren();
  frames.slice(1).forEach(frame => {
    const row = frame.row;
    const tick = row.tick;
    const cols = rowColumns(row);
    const tr = el('tr', {class: 'preview-row', 'data-tick': String(tick), tabindex: '0'});
    const radioCell = el('td', {class: 'cut-cell'});
    const radio = el('input', {type: 'radio', name: 'adopt-cutoff', value: String(tick), 'aria-label': `采用到第 ${tick} 拍`});
    radio.checked = selectedTick === tick;
    radio.addEventListener('click', event => event.stopPropagation());
    radio.addEventListener('change', () => onSelect(tick));
    radioCell.append(radio);
    tr.append(radioCell);
    tr.append(el('td', {class: 'tick-cell'}, `第 ${tick} 拍`));
    tr.append(el('td', {class: 'cmd-cell'}, row.commandLabel));
    for (const col of [cols.cars, cols.retention, cols.flip, cols.receipts]) {
      const td = el('td', {class: 'col-cell'});
      td.textContent = col.text;
      td.title = col.detail;
      if (col.text.includes('拒收') || col.text.includes('撞货') || col.text.includes('关闭') || col.text.includes('超期') || col.text.includes('错')) {
        td.classList.add('warn');
      }
      if (col.text.includes('留存') && col.text.includes('等候')) td.classList.add('lock-wait');
      tr.append(td);
    }
    tr.addEventListener('click', () => {
      radio.checked = true;
      onSelect(tick);
    });
    tr.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        radio.checked = true;
        onSelect(tick);
      }
    });
    if (selectedTick === tick) tr.classList.add('selected');
    tbody.append(tr);
  });
}
