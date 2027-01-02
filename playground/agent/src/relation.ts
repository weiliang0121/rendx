import { analyzeRelation, relationStats } from './relation-stats.ts';
import { relationPoints } from './relation-table.ts';
import { readRelationPlan } from './relation-transport.ts';

import type { RelationPlot } from './relation-figure.ts';
import type { RelationDeviation, RelationStats } from './relation-stats.ts';
import type { RelationTable } from './relation-table.ts';
import type { RelationPlan } from './relation-transport.ts';

export function coefficient(r: number | null) {
  if (r === null) return '—';
  if (r !== 0 && Math.abs(r) < 0.005) return r > 0 ? '0 < r < 0.005' : '−0.005 < r < 0';
  return 'r = ' + r.toFixed(2).replace('-', '−');
}

// 小偏差保留三位有效数字，拟合值至少显示到同一位，避免舍入后高低关系颠倒。
function rounded(n: number, distance = Math.abs(n)) {
  const magnitude = Math.min(Math.abs(n), distance);
  if (!magnitude) return '0';
  const decimals = magnitude < 0.01 ? 2 - Math.floor(Math.log10(magnitude)) : 2;
  return decimals > 100 ? String(n) : String(Number(n.toFixed(decimals)));
}
// 仅用于选择摘要用语。接近零时保留系数，避免把微小的正负号概括成组间反转。
const direction = (r: number) => (Math.abs(r) < 0.1 ? 0 : Math.sign(r));
const sign = (r: number) => (direction(r) > 0 ? '正相关' : direction(r) < 0 ? '负相关' : '线性相关接近零');
const unavailable = (stats: RelationStats) => (stats.n < 3 ? '有效记录不足 3 条' : '至少一个指标没有变化');

function describe(plot: RelationPlot, stats: ReturnType<typeof analyzeRelation>, plan: RelationPlan, groupName: string) {
  const { overall, groups } = stats;
  const axes = plot.x + '与' + plot.y;
  const summaries = groups.length ? groups.map((g) => g.stats) : [overall];
  const comparable = summaries.filter((s) => s.r !== null);
  if (plan.reading === 'deviation') {
    let largest: RelationDeviation | null = null;
    for (const { extreme } of comparable) {
      if (!extreme) continue;
      if (!largest || Math.abs(extreme.residual) > Math.abs(largest.residual) || (Math.abs(extreme.residual) === Math.abs(largest.residual) && extreme.id < largest.id)) largest = extreme;
    }
    if (largest) {
      const point = plot.points.find((p) => p.id === largest.id)!;
      const distance = Math.abs(largest.residual);
      plot.focus = { id: largest.id, expected: largest.expected };
      const scope = point.group ? '每条记录都与本组拟合线比较。' : '按与整体拟合线的纵向距离比较。';
      const note = comparable.length < summaries.length ? '另有 ' + (summaries.length - comparable.length) + ' 组无法拟合。' : '';
      return {
        headline: point.label + ' 的纵向偏差最大',
        detail: plot.y + '为 ' + point.y + '，比' + (point.group ? '组内' : '整体') + '拟合值 ' + rounded(largest.expected, distance) + ' ' + (largest.residual > 0 ? '高' : '低') + ' ' + rounded(distance) + '。' + scope + '单凭偏差无法判定异常。' + note,
      };
    }
    if (comparable.length) return { headline: '可拟合的点都落在对应直线上', detail: '没有可区分的纵向偏差。' + (comparable.length < summaries.length ? '未纳入无法拟合的组。' : '') };
    return { headline: '没有足够的依据比较偏差', detail: groups.length ? '各组均不足 3 条有效记录或至少一个指标没有变化。' : unavailable(overall) + '。' };
  }
  if (overall.r === null) return { headline: '无法计算线性相关', detail: unavailable(overall) + '。请检查当前横轴和纵轴，或换一份数据。' };
  const r = overall.r;
  if (groups.length) {
    const counts = [-1, 1, 0].map((d) => comparable.filter((s) => direction(s.r!) === d).length);
    const opposite = counts[direction(r) > 0 ? 0 : 1];
    if (groups.length >= 2 && direction(r) !== 0 && opposite === groups.length)
      return {
        headline: '整体呈' + sign(r) + '，分' + groupName + '看却都呈' + sign(-r),
        detail: axes + '的整体相关系数为 ' + r.toFixed(2) + '。分开看，' + groups.length + ' 组的方向都与整体相反。解读单个组时，应以组内数据为准。',
      };
    const countsText = [counts[1] + ' 组正相关', counts[0] + ' 组负相关', counts[2] + ' 组接近零', groups.length - comparable.length + ' 组无法计算'].filter((s) => !s.startsWith('0 ')).join('，');
    return { headline: axes + '，整体' + sign(r), detail: '按' + groupName + '分组后，' + countsText + '。' + (groups.length === 1 ? '只有一组具备完整记录，无法跨组比较。' : '') };
  }
  return { headline: axes + '，' + sign(r), detail: '共 ' + overall.n + ' 对读数，' + coefficient(r) + '。' + (direction(r) === 0 ? '线性相关接近零，仍可能存在其他关系。' : '拟合线仅覆盖已观测的横轴范围。') };
}

/** 计划只指定列和问题。结论、标注与所选行均从同一批完整配对生成。 */
export function resolveRelation(table: RelationTable, input: unknown) {
  const plan = readRelationPlan(input, table.schema);
  const name = (id: string) => table.schema.fields.find((f) => f.id === id)!.name;
  const points = relationPoints(table, plan);
  if (!points.length) throw new Error('所选列没有完整的配对记录，请更换指标或检查缺测。');
  const stats = analyzeRelation(points);
  const plot: RelationPlot = { points, x: name(plan.x), y: name(plan.y), overall: stats.overall.fit, groups: stats.groups.map(({ name, stats }) => ({ name, fit: stats.fit })) };
  const note = describe(plot, stats, plan, plan.group ? name(plan.group) : '');
  const skipped = table.rows.length - points.length;
  const scope = points.length + ' 条配对记录' + (skipped ? ' · 缺测跳过 ' + skipped + ' 行' : '');
  return { plan, stats, plot, scope, ...note };
}

export type RelationAnswer = ReturnType<typeof resolveRelation>;

/** 只做敏感性对照。保留图中所有点与原拟合线，不改变分析范围。 */
export function inspectRelation({ plot, stats }: RelationAnswer, id: number) {
  const point = plot.points.find((p) => p.id === id);
  if (!point) throw new RangeError('找不到对应的完整记录。');
  const peers = plot.points.filter((p) => p.group === point.group && p.id !== point.id);
  const current = point.group ? stats.groups.find((g) => g.name === point.group)!.stats : stats.overall;
  const reduced = relationStats(peers);
  const context = (point.group ? point.group + '组内' : '整体') + ' ' + coefficient(current.r);
  const delta = reduced.r === null ? unavailable(reduced) : coefficient(reduced.r);
  const fit = current.fit;
  const expected = fit ? fit.y0 + (fit.y1 - fit.y0) * ((point.x - fit.x0) / (fit.x1 - fit.x0)) : undefined;
  return { focus: { id, expected }, point, reduced, caption: context + '，暂不计这条时' + (reduced.r === null ? '，' : ' ') + delta + '。' };
}

// 默认使用统计时选中的拟合点。仅在读者手动核对其他记录时，才移动标注。
export function relationView(answer: RelationAnswer, inspected?: number) {
  const id = inspected ?? answer.plot.focus?.id;
  const check = id === undefined ? undefined : inspectRelation(answer, id);
  const plot = inspected === undefined ? answer.plot : { ...answer.plot, focus: check?.focus };
  return { plot, check };
}
