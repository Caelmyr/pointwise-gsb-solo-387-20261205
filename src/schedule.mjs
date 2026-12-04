// Parser for the practice-class instruction table.
//
// Accepted vocabulary (one instruction per beat, in order):
//   等 / wait                         -> wait
//   请求 J / 请求J / request J / r:J  -> request the J lever
//   取消 / cancel                     -> cancel the stored request before check
//
// Instructions may be one per line, or separated by 、 , ， ; ； / newlines,
// and several may share a whitespace-separated line. Leading beat labels such
// as "第 3 拍" or "3." are ignored. A JSON array of command strings/objects is
// also accepted (the same tokens the practice store persists).

import {switches} from './harbor.mjs';
import {normalizeCommand, formatCommand} from './practice.mjs';

export const EXAMPLE_FIRST = '等、请求 J、请求 L、等';
export const EXAMPLE_SECOND = '等、请求 L、等、请求 J、等、等、请求 N、等、等、等';
export const EXAMPLE_SECOND_SHIFTED = '等、请求 L、等、请求 J、等、等、等、请求 N、等、等';

const KEYWORD_SPLIT = /\s+(?=(?:请求|申请|取消|撤销|等待|等|request|req|cancel|abort|wait|hold|skip)\b)/i;

function stripBeatLabel(line) {
  let text = line.trim();
  for (;;) {
    const next = text.replace(/^(?:第\s*\d+\s*拍\s*[:：]?|\d+\s*[.、):：]?)\s*/, '');
    if (next === text) return text;
    text = next.trim();
  }
}

function parseSegment(segment, lineNumber, errors) {
  const text = segment.trim();
  if (!text) return null;
  if (/^(#|\/\/)/.test(text)) return null;

  // JSON-ish / persisted token forms and the friendly vocabulary.
  try {
    return normalizeCommand(text);
  } catch {
    // fall through to a friendlier diagnostic
  }

  const request = /^(?:请求|申请|request|req|lock)\s*[:：]?\s*([jklmn])$/i.exec(text);
  if (request) {
    const id = request[1].toUpperCase();
    if (switches.includes(id)) return normalizeCommand({kind: 'request', switch: id});
  }
  if (/^(?:取消|撤销|撤单|cancel|abort)$/i.test(text)) return normalizeCommand({kind: 'cancel'});
  if (/^(?:等|等待|待命|wait|hold|skip|stay|-{1,2}|\.|null|0)$/i.test(text)) return normalizeCommand({kind: 'wait'});
  const bare = /^([jklmn])$/i.exec(text);
  if (bare && switches.includes(bare[1].toUpperCase())) {
    return normalizeCommand({kind: 'request', switch: bare[1].toUpperCase()});
  }
  errors.push({line: lineNumber, text, message: `第 ${lineNumber} 行无法识别的指令：“${text}”（可用：等 / 请求 ${switches.join('、')} / 取消）`});
  return null;
}

export function parseSchedule(text) {
  const errors = [];
  const commands = [];
  const source = String(text ?? '');
  const trimmed = source.trim();

  if (trimmed.startsWith('[')) {
    let data;
    try {
      data = JSON.parse(trimmed);
    } catch (error) {
      return {commands, errors: [{line: 0, text: trimmed.slice(0, 80), message: `指令表不是合法 JSON：${error.message}`}]};
    }
    if (!Array.isArray(data)) {
      return {commands, errors: [{line: 0, text: trimmed.slice(0, 80), message: '指令表 JSON 必须是指令数组'}]};
    }
    data.forEach((item, index) => {
      try {
        commands.push(normalizeCommand(item));
      } catch {
        errors.push({line: index + 1, text: String(item), message: `第 ${index + 1} 条指令无法识别：“${String(item)}”`});
      }
    });
    return {commands, errors};
  }

  // Enumeration punctuation and line breaks all delimit beats.
  const rawLines = source.split(/[、,，;；\n\r]+/);
  rawLines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const line = stripBeatLabel(rawLine);
    if (!line) return;
    // Allow several keyword-led instructions on one space-separated line.
    const segments = line.includes(' ') || line.includes('\t') ? line.split(KEYWORD_SPLIT) : [line];
    for (const segment of segments) {
      const command = parseSegment(segment, lineNumber, errors);
      if (command) commands.push(command);
    }
  });

  return {commands, errors};
}

export function scheduleToText(commands) {
  return commands.map(formatCommand).join('、');
}
