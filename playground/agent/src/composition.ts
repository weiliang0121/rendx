import { calculateSeries } from '@weiliang0121/rendx-runtime';

import { compareComposition, compositionFrames, selectParts, weeklyCoverage, weeklyPeaks } from './composition-stats.ts';
import { readCompositionPlan } from './composition-transport.ts';
import { roundPercent } from './percent.ts';

import type { CompositionPlot } from './composition-figure.ts';
import type { CompositionFrame, CompositionTable, PartComparison } from './composition-stats.ts';
import type { CompositionPlan } from './composition-transport.ts';

export const MIX_READINGS = {
  shift: '占比变化最大',
  gain: '占比上升最多',
  loss: '占比下降最多',
  largest: '本期占比最高',
  volume: '原值变化最大',
  part: '解读这一项',
  repeat: '查每周峰值',
};

export function initialComposition({ periods }: CompositionTable): CompositionPlan {
  return { from: periods.length - 2, to: periods.length - 1, reading: 'shift' };
}

export const quantity = (n: number | null) => (n === null ? '缺测' : String(n));
export function percentValue(n: number) {
  if (n > 0 && n < 0.01) return '<0.01';
  if (n < 100 && n > 99.99) return '>99.99';
  return String(roundPercent(n));
}
export function shiftText(points: number) {
  if (points === 0) return '持平';
  const change = Math.abs(points);
  return (points > 0 ? '上升' : '下降') + ' ' + (change < 0.01 ? '不足 0.01' : String(roundPercent(change))) + ' 个百分点';
}

function movement({ before, after, points, othersBefore, othersAfter }: PartComparison) {
  const own = before === after ? '本项保持在 ' + before : '本项从 ' + before + (after > before ? ' 增至 ' : ' 降至 ') + after;
  const rest = othersBefore === othersAfter ? '其余分项合计保持在 ' + othersAfter : '其余分项合计从 ' + othersBefore + (othersAfter > othersBefore ? ' 增至 ' : ' 降至 ') + othersAfter;
  const sign = Math.sign(points);
  let explanation = '';
  if (after === before && sign) explanation = '本项原值没变，占比变化来自其余分项。';
  if (after < before && sign > 0) explanation = '其余分项合计降幅更大，本项占比因此上升。';
  if (after > before && sign < 0) explanation = '其余分项合计增幅更大，本项占比因此下降。';
  if (!sign && before !== after) explanation = '本项与总量按相同比例变化。';
  return own + '，' + rest + '。' + explanation;
}

function repeatNote(plot: CompositionPlot) {
  const { fields, focus, frames } = plot;
  const title = fields[focus];
  const coverage = weeklyCoverage(frames);
  if (!coverage) return { headline: '这张表无法按自然周核对', detail: '请使用按日期递增的日表，首列采用 YYYY-MM-DD。两期对照保留在下方。' };
  const { weeks, possible } = coverage;
  const skipped = possible - weeks;
  const skip = skipped ? '另有 ' + skipped + ' 周因缺日、缺测或合计为零未参与。' : '';
  if (weeks < 3) return { headline: '仅有 ' + weeks + ' 个可比较的完整周', detail: '至少需要 3 个从周一到周日、每天都能计算占比的完整周。' + skip };
  const peak = weeklyPeaks(frames, focus);
  if (!peak) return { headline: title + '没有在同一星期几重复出现足够多的周峰值', detail: '核对了 ' + weeks + ' 个完整周。至少 3 周在同一星期几独占最高才标出，并列不计。' + skip };
  plot.hits = peak.hits;
  const weekday = '周' + '一二三四五六日'[peak.weekday - 1];
  return { headline: weeks + ' 个完整周里，' + peak.hits.length + ' 周的' + title + '占比在' + weekday + '最高', detail: '按每天的分项占比比较周一至周日，只计独占最高的日期。' + skip + '重复出现不能证明有固定周期。' };
}

function unavailable(frame: CompositionFrame) {
  return frame.total === null ? frame.label + ' 有缺测' : frame.total === 0 ? frame.label + ' 合计为零' : '';
}

export function rawDifference(a: number, b: number) {
  const result = calculateSeries({ labels: ['a', 'b'], series: [{ name: 'value', values: [a, b] }] }, { series: 'value', operation: 'difference', from: 'a', to: 'b' });
  if (result.operation !== 'difference') throw new Error('无法核对分项原值。');
  return result.value;
}

function ranking(frames: CompositionFrame[], plan: CompositionPlan, parts: PartComparison[]) {
  const { from, to, reading, part } = plan;
  if (reading === 'part' || reading === 'repeat') return [part!];
  if (parts.length) return selectParts(parts, reading);
  // 合计为零时仍可比较原值。参照期缺报也不妨碍读本期的最大分项。
  const a = frames[from],
    b = frames[to];
  let scores: number[] = [];
  if (reading === 'largest' && b.shares) scores = b.values as number[];
  if (reading === 'volume' && a.total !== null && b.total !== null) scores = b.values.map((v, i) => Math.abs(rawDifference(a.values[i]!, v!)));
  const max = Math.max(...scores);
  return scores.flatMap((v, i) => (v > 0 && v === max ? [i] : []));
}

function describe(plot: CompositionPlot, plan: CompositionPlan, parts: PartComparison[], winners: number[]) {
  const { fields, frames, from, to, focus } = plot;
  const { reading } = plan;
  if (reading === 'repeat') return repeatNote(plot);
  const title = fields[focus];
  const current = frames[to],
    previous = frames[from];
  const row = parts[focus];
  const tie = winners.length > 1 ? (reading === 'shift' || reading === 'volume' ? '，按变化幅度有 ' : '，共 ') + winners.length + ' 项并列' : '';
  if (!row) {
    const missing = [unavailable(previous), unavailable(current)].filter(Boolean).join('，');
    const detail = missing + '。不计算两期占比差，缺测值不会按零处理。';
    if (reading === 'largest' && current.shares) return { headline: title + '本期占比最高，为 ' + percentValue(current.shares[focus]) + '%' + tie, detail };
    if (reading === 'volume' && previous.total !== null && current.total !== null) return { headline: winners.length ? title + '原值变化最大，从 ' + previous.values[focus] + ' 到 ' + current.values[focus] + tie : '各项原值均未变化', detail };
    return { headline: reading === 'volume' ? '缺测时无法比较所有分项的原值' : '两期占比无法直接比较', detail };
  }
  if (!winners.length) return { headline: reading === 'volume' ? '各项原值均未变化' : '两期的各项占比均持平', detail: '合计从 ' + previous.total + ' 到 ' + current.total + '。' + title + '的占比为 ' + percentValue(row.afterShare) + '%。' };
  const share = '占比' + shiftText(row.points);
  if (reading === 'part') {
    const raw = row.delta === 0 ? '原值不变' : '原值' + (row.delta > 0 ? '增加 ' : '减少 ') + Math.abs(row.delta);
    return { headline: title + raw + '，' + share, detail: movement(row) };
  }
  const headline = reading === 'largest' ? title + '本期占比最高，为 ' + percentValue(row.afterShare) + '%' : reading === 'volume' ? title + '原值变化最大，' + (row.delta > 0 ? '增加 ' : '减少 ') + Math.abs(row.delta) : title + share;
  return { headline: headline + tie, detail: movement(row) };
}

/** 问题决定比较口径。读数、占比排名、周内峰值与图表位置全部来自同一份本地表格。 */
export function resolveComposition(table: CompositionTable, input: unknown, previousFocus = 0) {
  const frames = compositionFrames(table);
  const fields = [...table.fields];
  const plan = readCompositionPlan(input, { fields, count: frames.length });
  const { from, to, reading } = plan;
  const parts = frames[from].shares && frames[to].shares ? compareComposition(frames, from, to) : [];
  const winners = ranking(frames, plan, parts);
  const focus = winners[0] ?? (Number.isInteger(previousFocus) && fields[previousFocus] !== undefined ? previousFocus : 0);
  const plot: CompositionPlot = { fields, frames, from, to, focus };
  const note = describe(plot, plan, parts, winners);
  return { plan, context: { from, to, reading, focus }, plot, parts, winners, ...note };
}

export type CompositionAnswer = ReturnType<typeof resolveComposition>;
