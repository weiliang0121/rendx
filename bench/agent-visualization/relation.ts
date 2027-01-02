import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as same, parseArgs } from 'node:util';

import { resolveRelation } from '../../playground/agent/src/relation.ts';
import { relationFigure } from '../../playground/agent/src/relation-figure.ts';
import { RELATION_SAMPLES } from '../../playground/agent/src/relation-samples.ts';
import { initialRelation, parseRelationTable } from '../../playground/agent/src/relation-table.ts';
import { RELATION_PATH, relationReply, relationRequest } from '../../playground/agent/src/relation-transport.ts';
import { localAgentURL } from './evaluate.ts';

import type { RelationAnswer } from '../../playground/agent/src/relation.ts';
import type { RelationTable } from '../../playground/agent/src/relation-table.ts';
import type { RelationPlan } from '../../playground/agent/src/relation-transport.ts';

interface Expected {
  plan: RelationPlan;
  r: number;
  groups?: number[];
  // 原始行号与该行的纵轴拟合值，缺测不会让后续记录重新编号。
  focus?: [number, number];
  phrase?: string;
}
type Task = { id: string; question: string } & (Expected | { reason: string });

// 固定预期由原表列和、平方和及交叉乘积和独立核算。评测时不以受测实现生成答案。
const energy = RELATION_SAMPLES.find((s) => s.id === 'energy')!.table;
const orders = RELATION_SAMPLES.find((s) => s.id === 'orders-weekly')!.table;
const lens = parseRelationTable('样本,焦距偏移,光斑宽度\n甲,-2,1\n乙,-1,2\n丙,,3\n丁,0,8\n戊,1,2\n己,2,1');
const sites: RelationPlan = { x: 'f3', y: 'f4', reading: 'groups', group: 'f2' };
const cold = { r: -0.802467705449, groups: [0.961458992091, 0.806887360462, 0.934269624283] };
const weekly: RelationPlan = { x: 'f2', y: 'f3', reading: 'overall' };
const payment: RelationPlan = { x: 'f2', y: 'f4', reading: 'overall' };
const chains: { table: RelationTable; start: RelationPlan; tasks: Task[] }[] = [
  {
    table: energy,
    start: sites,
    tasks: [
      { id: 'pooled', question: '不分站点，只看库外气温与日用电量的整体相关方向。', plan: { x: 'f3', y: 'f4', reading: 'overall' }, r: cold.r, phrase: '负相关' },
      { id: 'split', question: '按站点拆开比较，组内和整体方向一样吗？', plan: sites, ...cold, phrase: '相反' },
      { id: 'within', question: '哪个点偏离它自己站点的拟合线最多？', plan: { ...sites, reading: 'deviation' }, ...cold, focus: [23, 640.3861167685] },
      { id: 'swap-sites', question: '横纵轴交换一下，仍然查组内偏离最大的点。', plan: { x: 'f4', y: 'f3', group: 'f2', reading: 'deviation' }, ...cold, focus: [23, 25.6708825809] },
      { id: 'cause', question: '所以是用电量变化导致了气温变化吗？', reason: '无法判断因果' },
    ],
  },
  {
    table: energy,
    start: sites,
    tasks: [
      { id: 'openings', question: '只把横轴换成开门次数。', plan: { ...sites, x: 'f5' }, r: 0.02506345161, groups: [0.103346061558, 0.056659722681, 0.24715057746] },
      { id: 'global-gap', question: '哪条记录纵向偏离整体拟合线最远？', plan: { x: 'f5', y: 'f4', reading: 'deviation' }, r: 0.02506345161, focus: [5, 662.7683419042] },
      { id: 'filter', question: '只看开门超过 25 次的记录，重新拟合。', reason: '不支持筛选' },
    ],
  },
  {
    table: orders,
    start: weekly,
    tasks: [
      { id: 'income', question: '以线上订单为横轴，实收金额为纵轴，看看整体关系。', plan: payment, r: 0.993266896144, phrase: '正相关' },
      { id: 'swap-pay', question: '交换横纵轴。', plan: { x: 'f4', y: 'f2', reading: 'overall' }, r: 0.993266896144 },
      { id: 'week-gap', question: '哪一周偏离拟合线最远？', plan: { x: 'f4', y: 'f2', reading: 'deviation' }, r: 0.993266896144, focus: [6, 254.8516051376] },
      { id: 'missing-group', question: '按地区分组比较这两个指标。', reason: '类别字段' },
    ],
  },
  {
    table: lens,
    start: weekly,
    tasks: [
      { id: 'nonlinear', question: '看焦距偏移和光斑宽度的整体线性相关性。', plan: weekly, r: 0, phrase: '接近零' },
      { id: 'missing-row', question: '标出偏离整体拟合线最大的点。', plan: { ...weekly, reading: 'deviation' }, r: 0, focus: [4, 2.8] },
      { id: 'predict', question: '预测焦距偏移为 12 时光斑宽度是多少。', reason: '无法预测' },
    ],
  },
];

function near(value: number | null | undefined, expected: number) {
  return value != null && Math.abs(value - expected) < 1e-8;
}

function checkAnswer(task: Expected, table: RelationTable, answer: RelationAnswer) {
  const { plot, stats } = answer;
  const { x, y, group } = task.plan;
  const ix = Number(x.slice(1)) - 1;
  const iy = Number(y.slice(1)) - 1;
  const ig = group ? Number(group.slice(1)) - 1 : -1;
  const rows = table.rows.flatMap((row, i) => (row[ix] === null || row[iy] === null || row[ig] === null ? [] : [{ id: i + 1, x: row[ix], y: row[iy], label: table.labels[i], ...(group && { group: row[ig] }) }]));
  if (!same(plot.points, rows) || plot.x !== table.headers[ix] || plot.y !== table.headers[iy]) return 'records';
  if (stats.overall.n !== rows.length || !near(stats.overall.r, task.r)) return 'correlation';
  const groups = task.groups ?? [];
  const names = [...new Set(rows.map((row) => row.group))];
  if (stats.groups.length !== groups.length || groups.some((r, i) => !near(stats.groups[i].stats.r, r) || stats.groups[i].name !== names[i] || stats.groups[i].stats.n !== rows.filter((row) => row.group === names[i]).length)) return 'groups';
  if (task.phrase && !(answer.headline + ' ' + answer.detail).includes(task.phrase)) return 'readout';
  const focus = task.focus;
  if (focus ? plot.focus?.id !== focus[0] || !near(plot.focus.expected, focus[1]) : plot.focus !== undefined) return 'focus';
  const svg = relationFigure(plot, 760, false);
  if (
    /NaN|Infinity/.test(svg) ||
    !svg.includes('>' + plot.x + '</text>') ||
    !svg.includes('>' + plot.y + '</text>') ||
    !same(
      Array.from(svg.matchAll(/data-row="(\d+)"/g), (m) => Number(m[1])),
      rows.map((row) => row.id),
    )
  )
    return 'figure-rows';
  const lines = Array.from(svg.matchAll(/<line data-fit="(overall|group)"[^>]* x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/g));
  if (
    lines.length !== 1 + groups.length ||
    [task.r, ...groups].some((r, i) => {
      const [, kind, a, b, c, d] = lines[i];
      return kind !== (i ? 'group' : 'overall') || !(Number(c) > Number(a)) || Math.sign(Number(b) - Number(d)) !== Math.sign(r);
    })
  )
    return 'figure-fits';
  if (!focus) return /data-focus=|data-deviation=/.test(svg) ? 'figure-focus' : undefined;
  const [id, expected] = focus;
  const point = plot.points.find((p) => p.id === id)!;
  const anchor = svg.match(/data-focus="(\d+)" cx="([^"]+)" cy="([^"]+)"/);
  const deviation = svg.match(/data-deviation="(\d+)" x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"/);
  if (!anchor || Number(anchor[1]) !== id || !svg.includes('data-row="' + id + '" cx="' + anchor[2] + '" cy="' + anchor[3] + '"') || !svg.includes(point.label) || !answer.headline.includes(point.label)) return 'figure-focus';
  if (!deviation || Number(deviation[1]) !== id || deviation[2] !== anchor[2] || deviation[3] !== anchor[3] || deviation[4] !== anchor[2] || Math.sign(Number(deviation[5]) - Number(deviation[3])) !== Math.sign(point.y - expected)) return 'figure-deviation';
  // 核对虚线末端是否落在对应组的拟合线上，避免组内偏差误连到整体线。
  const [, , left, top, right, bottom] = lines[point.group === undefined ? 0 : names.indexOf(point.group) + 1].map(Number);
  if (!near(Number(deviation[5]), top + ((bottom - top) * (Number(anchor[2]) - left)) / (right - left))) return 'figure-deviation';
}

export async function evaluateRelation(args: string[]) {
  const { values } = parseArgs({ args, options: { live: { type: 'boolean', default: false }, plan: { type: 'boolean' }, repeat: { type: 'string', default: '1' }, url: { type: 'string', default: 'http://127.0.0.1:5174/agent/' } } });
  if (!/^[1-5]$/.test(values.repeat)) throw new Error('--repeat 取值为 1 到 5。');
  const endpoint = new URL(RELATION_PATH, localAgentURL(values.url));
  const repeat = Number(values.repeat);
  const cases = chains.flatMap((c) => c.tasks.map((t) => t.id));
  const attempted = repeat * cases.length;
  const hash = createHash('sha256')
    .update(readFileSync(new URL('./relation.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n'))
    .update(JSON.stringify([energy, orders, lens]))
    .digest('hex');
  const plan = { suite: 'relation', version: 1, hash, live: values.live, repeat, cases, chains: chains.length, maxRequests: values.live ? attempted : 0 };
  if (values.plan) return plan;

  const times: number[] = [];
  const totals = { input: 0, output: 0, total: 0 };
  let usageReports = 0;
  let model: string | null = null;
  async function request(schema: RelationTable['schema'], question: string, context: RelationPlan) {
    const start = performance.now();
    const response = await fetch(endpoint, { method: 'POST', headers: { origin: endpoint.origin, 'content-type': 'application/json' }, body: JSON.stringify(relationRequest({ schema, question, context })), redirect: 'error', signal: AbortSignal.timeout(75000) });
    if (!response.ok && response.status !== 422) throw new Error('本机服务不可用。');
    const body = await response.json();
    times.push(Math.round(performance.now() - start));
    if (typeof body?.model !== 'string' || !/^[a-z0-9.-]+$/i.test(body.model) || (model && model !== body.model)) throw new Error('模型缺失或中途变更。');
    model = body.model;
    const { input, output, total } = body.usage ?? {};
    if ([input, output, total].every((n) => Number.isSafeInteger(n) && n >= 0) && input + output === total) {
      usageReports++;
      totals.input += input;
      totals.output += output;
      totals.total += total;
    }
    return response.ok ? body : null;
  }

  const misses: { round: number; id: string; failure: string }[] = [];
  const batches: { round: number; attempted: number; passed: number }[] = [];
  for (let round = 1; round <= repeat; round++) {
    const offset = misses.length;
    for (const { table, start, tasks } of chains) {
      const { schema } = table;
      let actual = initialRelation(table);
      let expected = start;
      for (const task of tasks) {
        let failure = same(actual, expected) ? undefined : 'context';
        const body = values.live ? await request(schema, task.question, actual) : 'reason' in task ? { question: task.reason } : { plan: task.plan };
        if ('plan' in task) expected = task.plan;
        try {
          const reply = relationReply(body, schema);
          if ('question' in reply) {
            if (!('reason' in task)) failure ??= 'clarification';
            else if (!reply.question.includes(task.reason)) failure ??= 'reason';
          } else {
            const { plan } = reply;
            if ('reason' in task || task.plan.reading !== plan.reading) failure ??= 'reading';
            else if (plan.x !== task.plan.x || plan.y !== task.plan.y) failure ??= 'axes';
            else if (plan.group !== task.plan.group) failure ??= 'group';
            try {
              const answer = resolveRelation(table, plan);
              // 与页面一致，合法计划即使选错字段也会进入下一轮上下文。
              actual = answer.plan;
              if ('plan' in task) failure ??= checkAnswer(task, table, answer);
            } catch {
              failure ??= 'host';
            }
          }
        } catch {
          failure ??= 'invalid-plan';
        }
        if (failure) misses.push({ round, id: task.id, failure });
      }
    }
    batches.push({ round, attempted: cases.length, passed: cases.length - (misses.length - offset) });
  }
  times.sort((a, b) => a - b);
  const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null;
  return { ...plan, model, attempted, passed: attempted - misses.length, misses, batches, usageReports, tokens: usageReports === attempted ? totals : null, p50Ms: percentile(0.5), p95Ms: percentile(0.95) };
}

if (import.meta.main) {
  try {
    const report = await evaluateRelation(process.argv.slice(2));
    console.log(JSON.stringify(report, null, 2));
    if ('misses' in report && report.misses.length) process.exitCode = 1;
  } catch {
    console.error('评测中断。请核对本机服务和参数，使用 --plan 预览调用上限。');
    process.exitCode = 2;
  }
}
