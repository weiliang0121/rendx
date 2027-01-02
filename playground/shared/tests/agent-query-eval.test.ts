// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { gradeResponse } from '../../../bench/agent-visualization/answer';
import { checkSkillTrace, runAssessment, suites } from '../../../bench/agent-visualization/assess';
import baseline from '../../../bench/agent-visualization/baselines/dataset-v1.json';
import { dataset, digest } from '../../../bench/agent-visualization/catalog';
import { experiment, experimentPlan } from '../../../bench/agent-visualization/eval';
import { replay } from '../../../bench/agent-visualization/replay';
import { diff, markdown } from '../../../bench/agent-visualization/report';
import { runTurn } from '../../agent/server/repair';
import { DATASET_ID, datasetContext } from '../../agent/src/dataset';

import type { ChatEvent, ChatRequest } from '../../agent/src/protocol';

afterEach(() => vi.unstubAllGlobals());

const suite = ['--suite', 'dataset'];
const compare = [...suite, '--compare', 'dataset', '--context', 'fixed'];

it('冻结模拟表、独立答案和题目，单组默认只提供元数据', () => {
  const data = dataset('dataset');
  expect(data).toMatchObject({ version: 1, hash: '9c8d5195350f021efe329e0403bb9a634150e6a708de2770b9b4c7e6871ccf8e' });
  expect(data.cases).toHaveLength(10);
  expect(data.cases.every((c) => c.turns === 1)).toBe(true);
  const full = datasetContext(true);
  expect(full.rows).toHaveLength(1200);
  expect(digest([full.columns, full.rows])).toBe('90d5218ad704b84fa30cc232a7b6be93b1f2d15a06b5c2d5f247f020b2a623c7');
  expect(experimentPlan(suite).arms[0].dataset).toBe('schema');
  expect(experimentPlan([...suite, '--dataset', 'full']).arms[0].dataset).toBe('full');
  const plan = experimentPlan([...compare, '--live', '--plan', '--repeat', '2']);
  expect(plan.arms.map((arm) => arm.dataset)).toEqual(['full', 'schema']);
  expect(plan.order).toEqual([0, 1, 1, 0]);
  expect(plan.maxRequests).toBe(40);
  for (const args of [['--compare', 'dataset'], ['--dataset', 'full'], [...suite, '--dataset', 'unknown'], [...compare, '--dataset', 'schema'], ...['--calculate', '--transform', '--references', '--repair'].map((flag) => [...suite, flag])]) expect(() => experimentPlan(args)).toThrow();
});

it('每个请求只含本题，不附带表格或答案，查询结果与越界澄清分别计分', async () => {
  const plan = experimentPlan(compare);
  const { report } = await experiment(plan);
  expect(report.comparison).toMatchObject({ variable: 'dataset', bothPassed: 10, changedContext: [] });
  const [full, schema] = report.groups;
  expect(diff({ ...report, groups: [full] }, { ...report, groups: [schema] }).comparison).toEqual(report.comparison);
  expect(() => diff({ ...report, groups: [full] }, { ...report, groups: [{ ...schema, skill: false }] })).toThrow('多个变量');
  expect(markdown(report)).toContain('仅元数据');
  expect(JSON.stringify(report)).not.toMatch(/rows|datasetId|211248单/);
  for (const [i, arm] of plan.arms.entries()) {
    expect(report.groups[i].metrics.dataset).toEqual({ offered: 10, called: 9, passed: 9 });
    const { summary } = await runAssessment(arm, ({ request, events, sample }) => {
      expect(request.dataset).toBe(arm.dataset);
      expect(request.messages).toEqual([{ role: 'user', content: suites.dataset.find((c) => c.id === sample.id)!.turns[0].question }]);
      expect(request.view).toBeUndefined();
      expect(request.feedback).toBeUndefined();
      expect(JSON.stringify(request)).not.toMatch(/rows|datasetId|211248单/);
      expect(events.find((e) => e.type === 'trace')?.trace.dataset).toBe(arm.dataset);
      expect(sample.tool).toBe(sample.expected === 'clarify' ? 'ask_clarification' : 'query_dataset');
    });
    expect(summary).toMatchObject({ passed: 10, drawTurns: 5, passedRead: 4, passedClarify: 1 });
  }
});

it('拒绝偷换的输入模式、绘图工具和重复事件，数字及单位须精确一致', () => {
  const turn = suites.dataset.find((c) => c.id === 'dataset-orders')!.turns[0];
  const request: ChatRequest = { messages: [{ role: 'user', content: turn.question }], dataset: 'schema' };
  const call: ChatEvent = { type: 'trace', trace: { model: 'mock', skill: true, dataset: 'schema', tool: { name: 'query_dataset', arguments: JSON.stringify({ datasetId: DATASET_ID, metric: '订单量' }) } } };
  const text: ChatEvent = { type: 'text', text: '211248单' };
  const done: ChatEvent = { type: 'done' };
  expect(() => checkSkillTrace(request, [call, text, done])).not.toThrow();
  for (const dataset of ['full', undefined] as const) expect(() => checkSkillTrace({ ...request, dataset }, [call, text, done])).toThrow('实际设置');
  expect(() => checkSkillTrace(request, [call, call, text, done])).toThrow('实际设置');
  expect(() => checkSkillTrace(request, [{ type: 'trace', trace: { ...call.trace, tool: { name: 'draw_chart', arguments: '{}' } } }])).toThrow('实际设置');
  expect(gradeResponse(turn, [call, text, done]).failure).toBeNull();
  expect(gradeResponse(turn, [call, text, text, done]).failure).toBe('invalid-query');
  expect(gradeResponse(turn, [call, { ...text, text: '211248' }, done]).failure).toBe('answer-format');
  expect(gradeResponse(turn, [call, { ...text, text: '211247单' }, done]).failure).toBe('answer-values');
});

it('离线回放可复现拒绝、错误聚合和错误图表，两组按同题统计输入用量', async () => {
  const network = vi.fn(async (_url: URL, init: RequestInit) => {
    const request: ChatRequest = JSON.parse(String(init.body));
    const events: ChatEvent[] = [];
    const id = suites.dataset.find((c) => c.turns[0].question === request.messages[0].content)!.id;
    const args = { datasetId: DATASET_ID, metric: id === 'dataset-cities' ? '失效指标' : '实收', ...(id === 'dataset-half-year' ? { groupBy: '月份' } : {}) };
    const input = request.dataset === 'full' ? 5000 : 500;
    await runTurn(
      request,
      {
        model: 'mock',
        signal: new AbortController().signal,
        async generate({ onUsage }) {
          onUsage?.({ input, output: 50, total: input + 50 });
          return { tool: { name: 'query_dataset', arguments: JSON.stringify(args) }, args };
        },
      },
      (event) => events.push(event),
    );
    return new Response(events.map((event) => JSON.stringify(event)).join('\n'));
  });
  vi.stubGlobal('fetch', network);
  const { report, records } = await experiment(experimentPlan([...compare, '--live', '--save', 'mock']));
  expect(report.comparison?.meanInputDelta).toBe(-4500);
  expect(report.groups.map((g) => g.metrics.tokens?.input)).toEqual([50000, 5000]);
  expect(records).toHaveLength(20);
  const results = await replay(report, records);
  expect(network).toHaveBeenCalledTimes(20);
  expect(results.every((r) => r.mode === 'host' && !r.changed)).toBe(true);
  expect(results[0].diagnosis).toMatchObject({ stage: 'validation', resolution: 'reproduced' });
  expect(results[1].diagnosis).toMatchObject({ stage: 'chart', resolution: 'reproduced' });
  expect(results.find((r) => r.key === '1/dataset-orders/1')).toMatchObject({ sameAnswer: true, diagnosis: { stage: 'read', resolution: 'reproduced' } });
  const changed = structuredClone(records);
  changed[0].request.dataset = 'schema';
  await expect(replay(report, changed)).rejects.toThrow('模式与原实验不一致');
  delete report.groups[0].results[0].dataset;
  await expect(replay(report, records)).rejects.toThrow('模式与原实验不一致');
});

it('全量与字段对照、字段下的 Skill 对照分别核对行表、调用次数和输入差', () => {
  const data = dataset('dataset');
  const { columns, rows } = datasetContext(true);
  expect(data).toMatchObject(baseline.dataset);
  expect(baseline.table).toEqual({ datasetId: DATASET_ID, rows: rows.length, hash: digest([columns, rows]) });
  expect(baseline.experiments.map(({ variable, groups }) => [variable, ...groups.map((g) => [g.mode, g.skill])])).toEqual([
    ['dataset', ['full', 'full'], ['schema', 'full']],
    ['skill', ['schema', 'off'], ['schema', 'full']],
  ]);
  for (const { comparison, repeat, groups, order } of baseline.experiments) {
    const planned = data.cases.length * repeat;
    expect(order).toEqual([0, 1, 1, 0]);
    for (const group of groups) {
      expect(group).toMatchObject({ planned, attempted: planned, usageReports: planned });
      expect(group.tokens.total).toBe(group.tokens.input + group.tokens.output);
      expect(group.queries).toEqual({ offered: planned, called: planned - repeat, passed: planned - repeat });
    }
    const [before, after] = groups;
    expect(comparison.bothPassed + comparison.improved).toBe(after.passed);
    expect(comparison.bothPassed + comparison.regressed).toBe(before.passed);
    expect(comparison.meanInputDelta * planned).toBe(after.tokens.input - before.tokens.input);
  }
});
