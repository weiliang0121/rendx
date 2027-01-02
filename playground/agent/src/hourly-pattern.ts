import { degrees, hourLabel } from './hourly-format.ts';
import { findPatterns } from './patterns.ts';

import type { HourlyAnswer } from './hourly-answer.ts';
import type { HourBox } from './hourly-data.ts';
import type { HourlyPlan } from './hourly-transport.ts';
import type { PatternPlot } from './pattern-figure.ts';
import type { PatternFinding, PatternKind, PatternSpan } from './patterns.ts';

export interface HourlyTrace {
  span: PatternSpan;
  plot: PatternPlot;
  title: string;
  note: string;
}

export interface HourlyPattern {
  kind: PatternKind;
  traces: HourlyTrace[];
  dates: string[];
}

interface Match {
  box: HourBox;
  finding: PatternFinding;
}

const ORDER: PatternKind[] = ['isolated', 'recurring', 'sustained'];
const RULES = {
  isolated: '单次测温落在离群界限外，且同一小时内前后相邻的两次测量都在界内。',
  sustained: '同一天同一小时内，至少连续 4 次测温都高于上四分位数，或都低于下四分位数。',
  recurring: '至少 3 天在同一时段连续 3 次或更多次测温，均高于上四分位数，或均低于下四分位数。',
};

function length(span: PatternSpan) {
  return span.end - span.start + 1;
}

// 先按问题选证据，再考虑图形。跨小时只比较次数、段长或支持天数，不混用各自的箱体界限。
function rank(a: Match, b: Match) {
  const first = a.finding;
  const second = b.finding;
  if (first.kind !== second.kind) return ORDER.indexOf(first.kind) - ORDER.indexOf(second.kind);
  if (first.kind !== 'sustained' && first.spans.length !== second.spans.length) return second.spans.length - first.spans.length;
  return length(second.spans[0]) - length(first.spans[0]) || a.box.hour - b.box.hour;
}

function trace(box: HourBox, kind: PatternKind, span: PatternSpan): HourlyTrace {
  const { cycle, start, end, side } = span;
  const rows = box.rows.filter((r) => r.date === cycle);
  const labels = rows.map((r) => r.time);
  const values = rows.map((r) => r.value);
  const high = side === 'high';
  const isolated = kind === 'isolated';
  const boundary = isolated ? (high ? box.upperFence : box.lowerFence) : high ? box.q3 : box.q1;
  const boundaryLabel = (high ? '上' : '下') + (isolated ? '界' : '四分位数');
  const title = cycle + '　' + labels[start] + (isolated ? '' : ' – ' + labels[end]);
  const direction = high ? '高于' : '低于';
  const ref = direction + boundaryLabel + ' ' + degrees(boundary) + ' ℃';
  const note = isolated ? '前一次 ' + degrees(values[start - 1]) + ' ℃，本次 ' + degrees(values[start]) + ' ℃，' + ref + '，下一次回到 ' + degrees(values[start + 1]) + ' ℃。' : '连续 ' + length(span) + ' 次' + ref + '。首末测量相隔 ' + (end - start) * 5 + ' 分钟，区间内' + (high ? '最高' : '最低') + ' ' + degrees((high ? Math.max : Math.min)(...values.slice(start, end + 1))) + ' ℃。';
  return { span, title, note, plot: { labels, values, unit: '℃', start, end, boundary, boundaryLabel } };
}

function resultText(match: Match, pattern: HourlyPattern, side?: PatternSpan['side']) {
  const { box } = match;
  const { kind, traces, dates } = pattern;
  const subject = hourLabel(box.hour);
  const first = traces[0];
  const { start, end, labels, boundary, boundaryLabel } = first.plot;
  const condition = (first.span.side === 'high' ? '高于' : '低于') + boundaryLabel + ' ' + degrees(boundary) + ' ℃';
  if (kind === 'isolated') {
    const unusual = box.unusual.filter((r) => !side || (side === 'high' ? r.value > box.upperFence : r.value < box.lowerFence));
    const direction = side === 'high' ? '偏高' : side === 'low' ? '偏低' : '';
    const edges = unusual.filter((r) => r.time.endsWith(':55') || r.time.endsWith(':00'));
    const note = edges.length ? '其中 ' + edges.map((r) => r.date.slice(5) + ' ' + r.time).join('、') + ' 位于小时边界，缺少同小时的相邻读数，未计入。' : '';
    return {
      headline: subject + '有 ' + traces.length + ' 次孤立离群' + (direction ? '（' + direction + '）' : ''),
      detail: '共 ' + unusual.length + ' 次' + direction + '离群，' + traces.length + ' 次的前后读数都在界内。' + note,
    };
  }
  if (kind === 'sustained')
    return {
      headline: subject + '最长一段连续 ' + length(first.span) + ' 次' + condition,
      detail: first.title + '，首末相隔 ' + (end - start) * 5 + ' 分钟。共找到 ' + traces.length + ' 段连续至少 4 次落在箱体同一侧的记录。',
    };
  return {
    headline: labels[start] + ' – ' + labels[end] + '，' + dates.length + ' 天中有 ' + traces.length + ' 天重复偏' + (first.span.side === 'high' ? '高' : '低'),
    detail: '这些天在相同时刻连续 ' + length(first.span) + ' 次' + condition + '。重复出现的时段不能单独证明存在固定周期。',
  };
}

export function answerPattern(boxes: readonly HourBox[], request: HourlyPlan & { intent: PatternKind | 'patterns' }): HourlyAnswer {
  const { intent, hour, mark = 'line', side } = request;
  const constraint = side ? { side } : {};
  const selected = boxes.filter((b) => hour === undefined || hour === b.hour);
  if (!selected.length) throw new Error('请选择有测温记录的小时。');
  const matches: Match[] = [];
  for (const box of selected) {
    // 冷库表是等距的五分钟记录。先核对槽位，防止把缺测两侧的值在明细图上直接连起来。
    if (box.rows.length % 12 || box.rows.some((row, i) => Number(row.time.slice(3)) !== (i % 12) * 5 || (i % 12 !== 0 && row.date !== box.rows[i - 1].date))) throw new Error('按小时解读需要每小时 12 条完整的五分钟测温记录。');
    const samples = box.rows.map((row) => ({ cycle: row.date, slot: Number(row.time.slice(3)) / 5, value: row.value }));
    for (const finding of findPatterns(samples, box, side)) {
      if (intent === 'patterns' || intent === finding.kind) matches.push({ box, finding });
    }
  }
  const best = matches.sort(rank)[0];
  if (!best) {
    const subject = hour === undefined ? '当前范围内' : hourLabel(hour);
    const single = new Set(selected[0].rows.map((r) => r.date)).size === 1;
    const rule = intent === 'patterns' ? '没有找到孤立离群、连续偏移或跨日重复的片段。' : RULES[intent];
    return { plan: { intent, ...constraint, ...(hour !== undefined && { hour }) }, headline: subject + '没有符合条件的' + (side === 'high' ? '偏高' : side === 'low' ? '偏低' : '') + '记录', detail: intent === 'recurring' && single ? '跨日对照至少需要 3 天，请切换到全部日期。' : rule, evidence: false };
  }
  const { box, finding } = best;
  const pattern: HourlyPattern = { kind: finding.kind, dates: [...new Set(box.rows.map((r) => r.date))], traces: finding.spans.map((span) => trace(box, finding.kind, span)) };
  return { plan: { intent: finding.kind, hour: box.hour, mark, ...constraint }, ...resultText(best, pattern, side), pattern, evidence: false };
}
