import { isDeepStrictEqual } from 'node:util';

import type { Sample } from './assess.ts';
import type { dataset, sources } from './catalog.ts';
import type { Diagnosis } from './diagnose.ts';

export type Price = { input: number; output: number };
export interface Result extends Sample {
  round: number;
  context: string;
  diagnosis: Diagnosis | null;
}

export interface Group {
  skill: boolean;
  repair: boolean;
  results: Result[];
  metrics: ReturnType<typeof summarize>;
}

export interface Report {
  schema: 1;
  startedAt: string;
  dataset: ReturnType<typeof dataset>;
  sources: ReturnType<typeof sources>;
  live: boolean;
  injectErrors: boolean;
  repeat: number;
  model: string | null;
  price: Price | null;
  order: number[];
  groups: Group[];
  comparison?: ReturnType<typeof compare>;
}

type Dataset = Report['dataset'];

export function summarize(data: Dataset, repeat: number, results: Result[], price: Price | null) {
  const planned = data.cases.reduce((n, c) => n + c.turns, 0) * repeat;
  const passed = results.filter((r) => !r.failure);
  const last = new Map(data.cases.map((c) => [c.id, c.turns]));
  // 同一组前面有一次失败就不再执行后续轮次。
  const completed = passed.filter((r) => r.turn === last.get(r.id)).length;
  const latency = results.map((s) => s.elapsedMs).sort((a, b) => a - b);
  const quantile = (p: number) => latency[Math.ceil(latency.length * p) - 1] ?? null;
  const usage = results.flatMap((s) => (s.usage ? [s.usage] : []));
  const tokens = usage.length && usage.length === results.length ? usage.reduce((sum, r) => ({ input: sum.input + r.input, output: sum.output + r.output, total: sum.total + r.total }), { input: 0, output: 0, total: 0 }) : null;
  const failures: Record<string, number> = {};
  for (const result of results) if (result.failure) failures[result.failure] = (failures[result.failure] ?? 0) + 1;
  return {
    planned,
    attempted: results.length,
    skipped: planned - results.length,
    passed: passed.length,
    firstPass: passed.filter((r) => !r.repaired).length,
    scenarios: data.cases.length * repeat,
    completed,
    repairs: results.filter((r) => r.repaired).length,
    recovered: passed.filter((r) => r.repaired).length,
    failures,
    p50Ms: quantile(0.5),
    p95Ms: quantile(0.95),
    usageReports: usage.length,
    tokens,
    estimatedCost: price && tokens ? (price.input * tokens.input + price.output * tokens.output) / 1e6 : null,
  };
}

function index(results: Result[]) {
  const map = new Map(results.map((row) => [key(row), row]));
  if (map.size !== results.length) throw new Error('重复的样本编号。');
  return map;
}

export function key(r: Pick<Result, 'round' | 'id' | 'turn'>) {
  return `${r.round}/${r.id}/${r.turn}`;
}

// 将前文不同的追问单列；即便处于同一题号，也不把前文变化后的差异当成单轮效果。
export function compare(data: Dataset, repeat: number, before: Group, after: Group, variable: string) {
  const left = index(before.results);
  const right = index(after.results);
  const pairs = { improved: [] as string[], regressed: [] as string[], changedContext: [] as string[], onlyBefore: [] as string[], onlyAfter: [] as string[], bothSkipped: 0, bothPassed: 0, bothFailed: 0 };
  for (let round = 1; round <= repeat; round++)
    for (const c of data.cases)
      for (let turn = 1; turn <= c.turns; turn++) {
        const id = key({ id: c.id, round, turn });
        const a = left.get(id),
          b = right.get(id);
        if (!a && !b) pairs.bothSkipped++;
        else if (!a) pairs.onlyAfter.push(id);
        else if (!b) pairs.onlyBefore.push(id);
        else if (a.context !== b.context) pairs.changedContext.push(id);
        else if (a.failure && !b.failure) pairs.improved.push(id);
        else if (!a.failure && b.failure) pairs.regressed.push(id);
        else if (a.failure) pairs.bothFailed++;
        else pairs.bothPassed++;
      }
  return { variable, ...pairs };
}

// 离线跨版本复核。只有相同题集、同一判分器、一次只改一个设置的报告才做逐题对照。
export function diff(before: Report, after: Report) {
  if (before.schema !== 1 || after.schema !== 1 || before.groups.length !== 1 || after.groups.length !== 1 || before.repeat !== after.repeat || before.live !== after.live || before.injectErrors !== after.injectErrors || !isDeepStrictEqual(before.dataset, after.dataset) || before.sources.evaluator !== after.sources.evaluator || !isDeepStrictEqual(before.price, after.price)) throw new Error('报告的口径不一致。');
  if (before.live && (!before.model || !after.model)) throw new Error('缺少模型标识。');
  const a = before.groups[0],
    b = after.groups[0];
  const changed: string[] = [];
  if (a.skill !== b.skill || ((a.skill || b.skill) && before.sources.skill !== after.sources.skill)) changed.push('skill');
  if (a.repair !== b.repair) changed.push('repair');
  if (before.model !== after.model) changed.push('model');
  for (const k of ['protocol', 'runtime'] as const) if (before.sources[k] !== after.sources[k]) changed.push(k);
  if (changed.length > 1) throw new Error('同时改变多个变量，无法单独比较。');
  return { before: a.metrics, after: b.metrics, comparison: compare(before.dataset, before.repeat, a, b, changed[0] ?? 'repeat') };
}

export function markdown(report: Report) {
  const model = report.model?.replace(/[^a-zA-Z0-9_./-]/g, '') || '未知模型';
  const rows = ['# Rendx Visualize Eval', '', `题集 ${report.dataset.suite} v${report.dataset.version} · ${report.live ? model : '离线模拟'} · 每组 ${report.repeat} 批 · ${report.startedAt}`, '', '| 组 | Skill | 纠错 | 首次通过 | 最终通过 / 计划 | 跳过 | 完整通过的场景 | 纠错成功 / 触发 | p50 / p95 (ms) | 输入 / 输出 token | 估算费用 |', '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
  report.groups.forEach(({ skill, repair, metrics: m }, i) => {
    rows.push(`| ${i + 1} | ${skill ? '开' : '关'} | ${repair ? '开' : '关'} | ${m.firstPass} | ${m.passed} / ${m.planned} | ${m.skipped} | ${m.completed} / ${m.scenarios} | ${m.recovered} / ${m.repairs} | ${m.p50Ms} / ${m.p95Ms} | ${m.tokens ? m.tokens.input + ' / ' + m.tokens.output : '—'} | ${m.estimatedCost?.toFixed(6) ?? '—'} |`);
  });
  rows.push('', report.live ? '耗时截至本地服务完成回复，不含绘制。缺少任一回合的用量时不估总费用。' : '固定回复只验证宿主和判分逻辑。耗时不包含模型、网络和绘制。');
  if (report.price) rows.push(`每百万 token 的输入单价为 ${report.price.input}，输出单价为 ${report.price.output}。估算费用与单价同币种。`);
  const p = report.comparison;
  if (p) {
    rows.push('', `## ${p.variable} 对照`, '', `仅比较请求中的历史和视图相同的轮次。两组都通过 ${p.bothPassed} 轮，都失败 ${p.bothFailed} 轮。另有 ${p.changedContext.length} 轮上下文不同，${p.onlyBefore.length + p.onlyAfter.length} 轮仅一组执行，${p.bothSkipped} 轮均跳过。`, '', `- 由失败变为通过的题目为 ${p.improved.join('、') || '无'}`, `- 由通过变为失败的题目为 ${p.regressed.join('、') || '无'}`);
  }
  rows.push('', '## 失败与纠错记录', '', '编号按批次、场景、轮次排列。候选原因还需要独立验证。');
  for (const [i, group] of report.groups.entries())
    for (const r of group.results) {
      if (!r.diagnosis) continue;
      const d = r.diagnosis;
      rows.push('', `- 第 ${i + 1} 组 · ${key(r)} · ${r.failure ?? '纠错后通过'} · ${d.stage} · ${d.resolution} · 待核对 ${d.candidates.join('、') || '未知'}`, ...d.evidence.map((s) => '  - ' + s));
    }
  return rows.join('\n') + '\n';
}
