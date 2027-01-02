import { isDeepStrictEqual } from 'node:util';

import { SKILL_MODULES } from '../../playground/agent/src/protocol.ts';

import type { Plan, Sample } from './assess.ts';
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
  skillVariant?: Plan['skillVariant'];
  repair: boolean;
  calculate?: boolean;
  transform?: boolean;
  references?: boolean;
  dataset?: Plan['dataset'];
  results: Result[];
  metrics: ReturnType<typeof summarize>;
}

export interface Report {
  schema: 1;
  startedAt: string;
  dataset: ReturnType<typeof dataset>;
  sources: ReturnType<typeof sources>;
  context: Plan['context'];
  live: boolean;
  injectErrors: boolean;
  repeat: number;
  model: string | null;
  price: Price | null;
  order: number[];
  groups: Group[];
  comparison?: ReturnType<typeof compare>;
  comparisons?: Array<ReturnType<typeof compare> & { from: number; to: number }>;
}

type Dataset = Report['dataset'];

function preferenceMatch(result: Result) {
  const choice = result.preference;
  if (result.failure || !choice?.actual) return null;
  return choice.preferred.includes(choice.actual);
}

function decisionMetrics(results: Result[]) {
  const intents = (['draw_chart', 'draw_diagram', 'read', 'clarify'] as const).map((intent) => {
    const rows = results.filter((r) => r.expected === intent);
    return { intent, passed: rows.filter((r) => !r.failure).length, attempted: rows.length };
  });
  const eligible = results.filter((r) => r.preference);
  const evaluated = eligible.filter((r) => preferenceMatch(r) !== null);
  const alternatives = evaluated.filter((r) => !preferenceMatch(r)).map(key);
  return { intents, preference: { eligible: eligible.length, evaluated: evaluated.length, matched: evaluated.length - alternatives.length, alternatives } };
}

function moduleMetrics(results: Result[]) {
  if (!results.some((r) => r.skillModules)) return;
  return SKILL_MODULES.map((module) => {
    const selected = results.filter((r) => r.skillModules?.includes(module));
    return { module, selected: selected.length, passed: selected.filter((r) => !r.failure).length };
  });
}

function toolMetrics(results: Result[], mode: 'calculate' | 'transform' | 'dataset') {
  const offered = results.filter((row) => row[mode]);
  if (!offered.length) return;
  const called = offered.filter((row) => row.tool === (mode === 'dataset' ? 'query_dataset' : mode + '_chart'));
  return { offered: offered.length, called: called.length, passed: called.filter((row) => !row.failure).length };
}

function referenceMetrics(results: Result[]) {
  const offered = results.filter((row) => row.references);
  if (!offered.length) return;
  const called = offered.filter((row) => row.tool === 'calculate_chart' || row.tool === 'transform_chart');
  return { offered: offered.length, called: called.length, passed: called.filter((row) => !row.failure).length, invalid: called.filter((row) => row.failure === 'invalid-reference').length };
}

export function summarize(data: Dataset, repeat: number, results: Result[], price: Price | null) {
  const planned = data.cases.reduce((n, c) => n + c.turns, 0) * repeat;
  const passed = results.filter((r) => !r.failure);
  // 固定上文时后续轮次仍会执行。不能仅凭末轮成功认定整个场景通过。
  const rows = index(results);
  let completed = 0;
  for (let round = 1; round <= repeat; round++) {
    for (const { id, turns } of data.cases) {
      let turn = 1;
      while (turn <= turns && rows.get(key({ id, round, turn }))?.failure === null) turn++;
      if (turn > turns) completed++;
    }
  }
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
    decision: data.suite === 'decision' ? decisionMetrics(results) : undefined,
    modules: moduleMetrics(results),
    calculation: toolMetrics(results, 'calculate'),
    transform: toolMetrics(results, 'transform'),
    references: referenceMetrics(results),
    dataset: toolMetrics(results, 'dataset'),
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
  const preference = { bothEvaluated: 0, gained: [] as string[], lost: [] as string[] };
  let matched = 0,
    reports = 0,
    inputDelta = 0;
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
        else {
          matched++;
          if (a.usage && b.usage) {
            reports++;
            inputDelta += b.usage.input - a.usage.input;
          }
          if (a.failure && !b.failure) pairs.improved.push(id);
          else if (!a.failure && b.failure) pairs.regressed.push(id);
          else if (a.failure) pairs.bothFailed++;
          else pairs.bothPassed++;
          const x = preferenceMatch(a),
            y = preferenceMatch(b);
          if (x !== null && y !== null) {
            preference.bothEvaluated++;
            if (x !== y) (y ? preference.gained : preference.lost).push(id);
          }
        }
      }
  return { variable, ...pairs, ...(data.suite === 'decision' ? { preference } : {}), ...(matched && matched === reports ? { meanInputDelta: inputDelta / matched } : {}) };
}

function skillName(group: Group) {
  return group.skill ? (group.skillVariant ?? 'full') : 'off';
}

function skillHash(report: Report, group: Group) {
  if (!group.skill) return null;
  return report.sources[group.skillVariant ?? 'skill'];
}

// 离线跨版本复核。只有相同题集、同一判分器、一次只改一个设置的报告才做逐题对照。
export function diff(before: Report, after: Report) {
  if (before.schema !== 1 || after.schema !== 1 || before.groups.length !== 1 || after.groups.length !== 1 || before.repeat !== after.repeat || before.live !== after.live || before.injectErrors !== after.injectErrors || !isDeepStrictEqual(before.dataset, after.dataset) || before.sources.evaluator !== after.sources.evaluator || !isDeepStrictEqual(before.price, after.price)) throw new Error('报告的口径不一致。');
  if ((before.context ?? 'conversation') !== (after.context ?? 'conversation')) throw new Error('上下文模式不同，无法比较。');
  if (before.live && (!before.model || !after.model)) throw new Error('缺少模型标识。');
  const a = before.groups[0],
    b = after.groups[0];
  const changed: string[] = [];
  if (skillName(a) !== skillName(b) || skillHash(before, a) !== skillHash(after, b)) changed.push('skill');
  if (!!a.calculate !== !!b.calculate) changed.push('calculate');
  if (!!a.transform !== !!b.transform) changed.push('transform');
  if (!!a.references !== !!b.references) changed.push('references');
  if (a.dataset !== b.dataset) changed.push('dataset');
  if (a.repair !== b.repair) changed.push('repair');
  if (before.model !== after.model) changed.push('model');
  for (const k of ['protocol', 'runtime'] as const) if (before.sources[k] !== after.sources[k]) changed.push(k);
  if (changed.length > 1) throw new Error('同时改变多个变量，无法单独比较。');
  return { before: a.metrics, after: b.metrics, comparison: compare(before.dataset, before.repeat, a, b, changed[0] ?? 'repeat') };
}

export function markdown(report: Report) {
  const model = report.model?.replace(/[^a-zA-Z0-9_./-]/g, '') || '未知模型';
  const fixed = report.context === 'fixed';
  const rows = ['# Rendx Visualize Eval', '', `题集 ${report.dataset.suite} v${report.dataset.version} · ${report.live ? model : '离线模拟'} · ${fixed ? '固定上文' : '连续对话'} · 每组 ${report.repeat} 批 · ${report.startedAt}`, '', '| 组 | Skill | 纠错 | 首次通过 | 最终通过 / 计划 | 跳过 | 全部轮次通过的场景 | 纠错成功 / 触发 | p50 / p95 (ms) | 输入 / 输出 token | 估算费用 |', '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |'];
  report.groups.forEach((group, i) => {
    const { repair, metrics: m } = group;
    rows.push(`| ${i + 1} | ${skillName(group)} | ${repair ? '开' : '关'} | ${m.firstPass} | ${m.passed} / ${m.planned} | ${m.skipped} | ${m.completed} / ${m.scenarios} | ${m.recovered} / ${m.repairs} | ${m.p50Ms} / ${m.p95Ms} | ${m.tokens ? m.tokens.input + ' / ' + m.tokens.output : '—'} | ${m.estimatedCost?.toFixed(6) ?? '—'} |`);
  });
  rows.push('', report.live ? '耗时截至本地服务完成回复，不含绘制。缺少任一回合的用量时不估总费用。' : '固定回复只验证宿主和判分逻辑。耗时不包含模型、网络和绘制。');
  if (fixed) rows.push('每轮基于标准上文独立作答。场景各轮通过不代表模型独立完成了整场对话。');
  for (const mode of ['calculate', 'transform'] as const) {
    if (!report.groups.some((group) => group[mode])) continue;
    const transform = mode === 'transform';
    const note = transform ? '普通绘图和数据变换按同一套图表要求判分。下表只统计变换工具的提供、调用和通过轮次。' : '只在有数值图时提供工具。通过数按实际调用统计，未调用时仍按最终回复判分。';
    rows.push('', transform ? '## 数据变换' : '## 读图计算', '', note, '', '| 组 | 开关 | 提供轮次 | 实际调用 | 调用后通过 |', '| --- | --- | ---: | ---: | ---: |');
    for (const [i, group] of report.groups.entries()) {
      const m = transform ? group.metrics.transform : group.metrics.calculation;
      rows.push(`| ${i + 1} | ${group[mode] ? '开' : '关'} | ${m?.offered ?? 0} | ${m?.called ?? 0} | ${m?.passed ?? 0} |`);
    }
  }
  if (report.groups.some((group) => group.references)) {
    rows.push('', '## 数据引用', '', '下表只统计 ID 模式，解析失败按宿主返回的 invalid-reference 计数。', '', '| 组 | 引用方式 | 提供轮次 | 实际调用 | 调用后通过 | ID 解析失败 |', '| --- | --- | ---: | ---: | ---: | ---: |');
    for (const [i, group] of report.groups.entries()) {
      const m = group.metrics.references;
      rows.push(group.references ? `| ${i + 1} | ID | ${m?.offered ?? 0} | ${m?.called ?? 0} | ${m?.passed ?? 0} | ${m?.invalid ?? 0} |` : `| ${i + 1} | 名称 | — | — | — | — |`);
    }
  }
  if (report.dataset.suite === 'dataset') {
    rows.push('', '## 数据集查询', '', '两组都由宿主执行求和。全量模式同时提供模拟明细，仅元数据模式只提供字段、维度选项和单位。澄清不计入查询调用次数。', '', '| 组 | 模型输入 | 提供轮次 | 实际调用 | 调用后通过 |', '| --- | --- | ---: | ---: | ---: |');
    for (const [i, group] of report.groups.entries()) {
      const m = group.metrics.dataset;
      rows.push(`| ${i + 1} | ${group.dataset === 'full' ? '全量' : '仅元数据'} | ${m?.offered ?? 0} | ${m?.called ?? 0} | ${m?.passed ?? 0} |`);
    }
  }
  if (report.groups.some((group) => group.metrics.modules)) {
    rows.push('', '## 模块选择', '', '按执行轮次统计，同一轮可选多个模块，纠错不重复计数。各模块对应的题目不同，通过数不能说明单个模块的效果。', '', '| 组 | 模块 | 选中轮次 | 通过轮次 |', '| --- | --- | ---: | ---: |');
    for (const [i, group] of report.groups.entries()) {
      for (const m of group.metrics.modules ?? []) rows.push(`| ${i + 1} | ${m.module} | ${m.selected} | ${m.passed} |`);
    }
  }
  if (report.dataset.suite === 'decision') {
    rows.push('', '## 决策与默认选图', '', '| 组 | 数值图 | 图解 | 直接回答 | 澄清 | 符合偏好 / 可评 | 未纳入偏好 |', '| --- | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const [i, group] of report.groups.entries()) {
      const { intents, preference: p } = group.metrics.decision!;
      rows.push(`| ${i + 1} | ${intents.map((s) => s.passed + ' / ' + s.attempted).join(' | ')} | ${p.matched} / ${p.evaluated} | ${p.eligible - p.evaluated} |`);
    }
    rows.push('', '只在通过硬性要求且标有默认偏好的题上统计选图。未通过的偏好题单列，选择其他合法图形不扣分。');
    for (const [i, group] of report.groups.entries()) {
      for (const r of group.results) {
        if (preferenceMatch(r) === false) rows.push(`- 第 ${i + 1} 组 · ${key(r)} · 实际 ${r.preference!.actual} · 偏好 ${r.preference!.preferred.join(' / ')}`);
      }
    }
  }
  if (report.price) rows.push(`每百万 token 的输入单价为 ${report.price.input}，输出单价为 ${report.price.output}。估算费用与单价同币种。`);
  const comparisons = report.comparisons ?? (report.comparison ? [{ from: 0, to: 1, ...report.comparison }] : []);
  for (const p of comparisons) {
    const names = [p.from, p.to].map((i) => (p.variable === 'skill' ? skillName(report.groups[i]) : '第 ' + (i + 1) + ' 组'));
    rows.push('', `## ${p.variable} 对照 · ${names.join(' → ')}`, '', `仅比较请求中的历史和视图相同的轮次。两组都通过 ${p.bothPassed} 轮，都失败 ${p.bothFailed} 轮。另有 ${p.changedContext.length} 轮上下文不同，${p.onlyBefore.length + p.onlyAfter.length} 轮仅一组执行，${p.bothSkipped} 轮均跳过。`, '', `- 由失败变为通过的题目为 ${p.improved.join('、') || '无'}`, `- 由通过变为失败的题目为 ${p.regressed.join('、') || '无'}`);
    if (p.meanInputDelta !== undefined) rows.push(`- 相同输入下每轮平均输入 token 变化 ${p.meanInputDelta.toFixed(1)}`);
    if (p.preference) rows.push(`- 两组均可评偏好的 ${p.preference.bothEvaluated} 轮中，${p.preference.gained.length} 轮转为符合偏好，${p.preference.lost.length} 轮转为其他合法选择。`);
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
