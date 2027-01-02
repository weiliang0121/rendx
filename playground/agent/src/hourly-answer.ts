import { degrees, hourLabel } from './hourly-format.ts';
import { answerPattern } from './hourly-pattern.ts';
import { isPatternIntent } from './hourly-transport.ts';

import type { HourlyPattern } from './hourly-pattern.ts';
import type { HourBox } from './hourly-data.ts';
import type { HourlyPlan } from './hourly-transport.ts';

export interface HourlyAnswer {
  /** 图上的实际焦点。证据沿用上一问的标注，后续追问仍指向原来的小时。 */
  plan: HourlyPlan;
  headline: string;
  detail: string;
  evidence: boolean;
  pattern?: HourlyPattern;
}

export { degrees, hourLabel };

function temperature(value: number) {
  return degrees(value) + ' ℃';
}

function difference(value: number, baseline: number, more: string, less: string) {
  const delta = +(value - baseline).toFixed(5);
  return delta === 0 ? '相同' : (delta > 0 ? more : less) + ' ' + temperature(Math.abs(delta));
}

function middle(box: HourBox) {
  return '中间 50% 的读数在 ' + degrees(box.q1) + ' 至 ' + temperature(box.q3) + ' 之间，四分位距为 ' + temperature(box.iqr) + '。';
}

function outlierNote(box: HourBox) {
  const low = box.unusual.filter((row) => row.value < box.lowerFence).length;
  const high = box.unusual.length - low;
  return box.count + ' 次测温中，' + (low + high ? high + ' 次高于上界，' + low + ' 次低于下界。' : '没有离群读数。');
}

function rank(boxes: readonly HourBox[], metric: 'median' | 'spread' | 'outliers') {
  const score = (b: HourBox) => (metric === 'outliers' ? b.outliers.length : +(metric === 'median' ? b.q2 : b.iqr).toFixed(5));
  const sorted = [...boxes].sort((a, b) => score(b) - score(a) || a.hour - b.hour);
  const best = sorted[0];
  const tied = sorted.filter((b) => score(b) === score(best));
  const runner = sorted[tied.length];
  const prefix = tied.length === 1 ? hourLabel(best.hour) : tied.length === boxes.length ? '所有小时' : tied.length <= 3 ? tied.map((b) => hourLabel(b.hour)).join('、') : hourLabel(best.hour) + ' 等 ' + tied.length + ' 个小时';
  return { best, prefix, runner, tied: tied.length > 1 };
}

// 仅在峰值两侧确有连续的升降时讲走势。跨日汇总描述的是钟点中位数。
function aroundPeak(boxes: readonly HourBox[], peak: HourBox) {
  let left = boxes.indexOf(peak);
  let right = left;
  while (left > 0 && boxes[left - 1].hour === boxes[left].hour - 1 && boxes[left - 1].q2 < boxes[left].q2) left--;
  while (right + 1 < boxes.length && boxes[right + 1].hour === boxes[right].hour + 1 && boxes[right + 1].q2 < boxes[right].q2) right++;
  const a = boxes[left];
  const b = boxes[right];
  if (peak.hour - a.hour < 2 || b.hour - peak.hour < 2) return '';
  return '各小时中位数从 ' + hourLabel(a.hour) + ' 的 ' + temperature(a.q2) + ' 逐时升至 ' + hourLabel(peak.hour) + '，随后逐时降至 ' + hourLabel(b.hour) + ' 的 ' + temperature(b.q2) + '。';
}

export function answerHourly(boxes: readonly HourBox[], request: HourlyPlan, previous?: HourlyAnswer): HourlyAnswer {
  const { intent, hour, other } = request;
  if (!boxes.length) throw new Error('当前日期没有温度记录。');
  const find = (h?: number) => {
    const box = boxes.find((b) => b.hour === h);
    if (!box) throw new Error('请选择有测温记录的小时。');
    return box;
  };
  const result = (headline: string, detail: string, primary?: number, secondary?: number): HourlyAnswer => ({
    plan: { intent, ...(primary !== undefined && { hour: primary }), ...(secondary !== undefined && { other: secondary }) },
    headline,
    detail,
    evidence: false,
  });
  if (intent === 'evidence') {
    if (previous?.plan.hour === undefined) throw new Error('请先选中一个小时。');
    return { ...previous, evidence: true };
  }
  if (isPatternIntent(intent)) return answerPattern(boxes, { ...request, intent });
  if (intent === 'overview') {
    const center = rank(boxes, 'median');
    const spread = rank(boxes, 'spread');
    const a = center.best;
    const b = spread.best;
    const detail = +b.iqr.toFixed(5) === 0 ? '所有箱体的四分位距都为零。' : spread.prefix + ' 的箱体最高，中间 50% 的读数跨度最大，为 ' + temperature(b.iqr) + '。';
    return result(center.prefix + ' 的中位温度最高，为 ' + temperature(a.q2), (center.tied ? '' : aroundPeak(boxes, a)) + detail, a.hour, a.hour === b.hour ? undefined : b.hour);
  }
  if (intent === 'guide') {
    const b = find(hour ?? previous?.plan.hour ?? boxes[0].hour);
    return result('以 ' + hourLabel(b.hour) + ' 为例，横线是中位数 ' + temperature(b.q2), middle(b) + ' 箱须延伸到界内最远的实测值，界外的点单独显示。', b.hour);
  }
  if (intent === 'explain' || intent === 'compare') {
    const a = find(hour ?? previous?.plan.hour);
    const label = hourLabel(a.hour);
    if (intent === 'explain') return result(label + ' 的中位温度为 ' + temperature(a.q2), middle(a) + ' ' + outlierNote(a), a.hour);
    const b = find(other ?? a.hour - 1);
    if (b.hour === a.hour) throw new Error('请选择两个不同的小时。');
    return result(label + ' 与 ' + hourLabel(b.hour) + ' 相比，中位温度' + difference(a.q2, b.q2, '高', '低'), '中位数分别为 ' + degrees(a.q2) + ' 和 ' + temperature(b.q2) + '。四分位距分别为 ' + degrees(a.iqr) + ' 和 ' + temperature(b.iqr) + '，中间 50% 的读数跨度' + difference(a.iqr, b.iqr, '大', '小') + '。', a.hour, b.hour);
  }
  const { best, prefix, runner, tied } = rank(boxes, intent);
  const box = hour === undefined ? best : find(hour);
  const subject = hour === undefined ? prefix : hourLabel(box.hour);
  const global = hour === undefined;
  const next = global && runner && !tied ? '其次是 ' + hourLabel(runner.hour) + '，为 ' : '';
  if (intent === 'outliers') {
    if (global && !box.outliers.length) return result('各小时都没有离群读数', '每个小时按自己的四分位距计算上下界。点选箱体可以查看具体界限。');
    return result(subject + ' 有 ' + box.outliers.length + ' 次离群读数' + (global ? '，全天最多' : ''), outlierNote(box) + ' 离群只表示超出该小时的统计界限，单凭温度记录无法判断设备是否故障。', box.hour);
  }
  if (intent === 'spread') {
    return result(subject + ' 的四分位距' + (global ? '最大，' : '') + '为 ' + temperature(box.iqr), '该小时中间 50% 的读数在 ' + degrees(box.q1) + ' 至 ' + temperature(box.q3) + ' 之间。' + (next && next + temperature(runner.iqr) + '。') + ' 同一小时内的读数越分散，箱体通常越高。', box.hour);
  }
  return result(subject + ' 的中位温度' + (global ? '最高，' : '') + '为 ' + temperature(box.q2), (next && next + temperature(runner.q2) + '。') + ' ' + middle(box), box.hour);
}
