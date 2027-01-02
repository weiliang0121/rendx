// @vitest-environment node
import { expect, it, vi } from 'vitest';

import { gradeResponse } from '../../../bench/agent-visualization/answer';
import { checkSkillTrace, suites } from '../../../bench/agent-visualization/assess';
import baseline from '../../../bench/agent-visualization/baselines/transforms-v1.json';
import { dataset } from '../../../bench/agent-visualization/catalog';
import { experiment, experimentPlan } from '../../../bench/agent-visualization/eval';
import { replay } from '../../../bench/agent-visualization/replay';
import { diff, markdown } from '../../../bench/agent-visualization/report';
import { runTurn } from '../../agent/server/repair';
import { resolveTransform } from '../../agent/src/transform';

import type { ChatEvent, ChatRequest, ModelTrace } from '../../agent/src/protocol';

const suite = ['--suite', 'transforms'];
const pair = [...suite, '--compare', 'transform'];

it('只在变换题集允许变换开关，拒绝固定对照变量、叠加计算或纠错', () => {
  expect(experimentPlan(suite).arms[0].transform).toBe(false);
  const plan = experimentPlan([...pair, '--repeat', '2', '--live', '--plan']);
  expect(plan.order).toEqual([0, 1, 1, 0]);
  expect(plan.maxRequests).toBe(56);
  for (const args of [['--transform'], ['--compare', 'transform'], [...pair, '--transform'], [...pair, '--repair'], [...pair, '--calculate'], [...suite, '--transform', '--compare', 'repair'], [...suite, '--transform', '--compare', 'calculate']]) {
    expect(() => experimentPlan(args)).toThrow();
  }
});

it('普通绘图和变换共用图表断言，固定上文时也能逐题比较两轮追问', async () => {
  const { report } = await experiment(experimentPlan([...pair, '--context', 'fixed']));
  expect(report.comparison).toMatchObject({ variable: 'transform', bothPassed: 14, changedContext: [] });
  const [direct, derived] = report.groups;
  expect(direct.results.every((r) => !r.transform && r.tool === 'draw_chart')).toBe(true);
  expect(derived.results.every((r) => r.transform && r.tool === 'transform_chart')).toBe(true);
  expect(direct.metrics.transform).toBeUndefined();
  expect(derived.metrics.transform).toEqual({ offered: 14, called: 14, passed: 14 });
  expect(markdown(report)).toContain('## 数据变换');
  const ordinary = await experiment(experimentPlan(suite));
  const transformed = await experiment(experimentPlan([...suite, '--transform']));
  expect(diff(ordinary.report, transformed.report).comparison).toMatchObject({ variable: 'transform', bothPassed: 12, changedContext: ['1/transform-camping/2', '1/transform-recycling/2'] });
});

it('核对开关、工具和事件顺序，不把草稿或重复图表用于判分', () => {
  const {
    initial,
    turns: [turn],
  } = suites.transforms[0];
  const request: ChatRequest = { messages: [{ role: 'user', content: turn.question }], transform: true, view: initial };
  const trace: ModelTrace = { model: 'mock', skill: true, transform: true, tool: { name: 'transform_chart', arguments: JSON.stringify(turn.transform) } };
  const call: ChatEvent = { type: 'trace', trace };
  const chart: ChatEvent = { type: 'chart', ...resolveTransform(turn.transform, initial) };
  const draft: ChatEvent = { type: 'text', text: '临时草稿' };
  const done: ChatEvent = { type: 'done' };
  expect(gradeResponse(turn, [draft, call, chart, done])).toMatchObject({ failure: null, answer: chart.caption });
  for (const events of [
    [chart, call, done],
    [call, chart, chart, done],
    [call, draft, done],
  ])
    expect(gradeResponse(turn, events).failure).toBe('invalid-transform');
  expect(() => checkSkillTrace(request, [done])).toThrow('实际设置');
  expect(() => checkSkillTrace(request, [{ type: 'trace', trace: { ...trace, transform: undefined } }])).toThrow('实际设置');
  expect(() => checkSkillTrace(request, [{ type: 'trace', trace: { ...trace, tool: { name: 'draw_chart', arguments: '{}' } } }])).toThrow('实际设置');
  expect(() => checkSkillTrace({ ...request, transform: false }, [call])).toThrow('实际设置');
});

it('分别重放变换拒绝、澄清和结果错误，并核对请求、报告与事件中的开关', async () => {
  let index = 0;
  const network = vi.fn(async (_url: URL, init: RequestInit) => {
    const request: ChatRequest = JSON.parse(String(init.body));
    const events: ChatEvent[] = [];
    const i = index++;
    const args = i === 0 ? { scope: 'visible', series: ['未知'] } : i === 1 ? { question: '按哪个系列排序？' } : { scope: 'visible', limit: 1 };
    await runTurn(
      request,
      {
        model: 'mock',
        signal: new AbortController().signal,
        async generate() {
          return { tool: { name: i === 1 ? 'ask_clarification' : 'transform_chart', arguments: JSON.stringify(args) }, args };
        },
      },
      (event) => events.push(event),
    );
    return new Response(events.map((event) => JSON.stringify(event)).join('\n'));
  });
  vi.stubGlobal('fetch', network);
  try {
    const { report, records } = await experiment(experimentPlan([...suite, '--transform', '--context', 'fixed', '--live', '--save', 'trial']));
    expect(report.groups[0].metrics.transform).toEqual({ offered: 14, called: 13, passed: 0 });
    const results = await replay(report, records);
    expect(network).toHaveBeenCalledTimes(14);
    expect(results.every((r) => !r.changed && r.mode === 'host')).toBe(true);
    expect(results[0].diagnosis).toMatchObject({ stage: 'validation', resolution: 'reproduced' });
    expect(results[1].diagnosis?.stage).toBe('tool-choice');
    expect(results[2].diagnosis).toMatchObject({ stage: 'chart', resolution: 'reproduced' });
    const changed = structuredClone(records);
    delete changed[0].request.transform;
    await expect(replay(report, changed)).rejects.toThrow('不一致');
    delete report.groups[0].results[0].transform;
    await expect(replay(report, records)).rejects.toThrow('不一致');
  } finally {
    vi.unstubAllGlobals();
  }
});

it('变换实测摘要绑定原题集，按实际执行与同上文配对分别核对计数', () => {
  const data = dataset('transforms');
  const rounds = data.cases.reduce((total, item) => total + item.turns, 0);
  expect(baseline.experiments.map((item) => item.version)).toEqual(['initial', 'chronological', 'current-scope']);
  for (const trial of baseline.experiments) {
    expect(trial.runs.map((run) => run.context)).toEqual(['fixed', 'conversation']);
    for (const { dataset: snapshot, repeat, groups, comparison, context } of trial.runs) {
      expect(data).toMatchObject(snapshot);
      const [before, after] = groups;
      const planned = rounds * repeat;
      expect(groups.map((group) => group.enabled)).toEqual([false, true]);
      for (const group of groups) {
        expect(group.planned).toBe(planned);
        expect(group.attempted).toBeLessThanOrEqual(planned);
        expect(group.scenarios).toBe(data.cases.length * repeat);
        expect(group.tokens === null).toBe(group.usageReports !== group.attempted);
        const misses: Record<string, number> = {};
        for (const [key, errors] of Object.entries(group.misses)) {
          const [id, turn] = key.split('/');
          expect(data.cases.some((item) => item.id === id && Number(turn) > 0 && Number(turn) <= item.turns)).toBe(true);
          for (const [reason, count] of Object.entries(errors)) {
            if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) throw new Error('失败记录计数无效');
            misses[reason] = (misses[reason] ?? 0) + count;
          }
        }
        expect(misses).toEqual(group.failures);
        expect(group.passed + Object.values(misses).reduce((n, count) => n + count, 0)).toBe(group.attempted);
      }
      expect(after.transform?.offered).toBe(after.attempted);
      expect(after.transform?.called).toBeLessThanOrEqual(after.attempted);
      expect(after.transform?.passed).toBe(after.passed);
      const { improved, regressed, bothPassed, bothFailed, changedContext, onlyBefore, onlyAfter, bothSkipped } = comparison;
      expect(improved + regressed + bothPassed + bothFailed + changedContext + onlyBefore + onlyAfter + bothSkipped).toBe(planned);
      if (context === 'fixed') expect(improved - regressed).toBe(after.passed - before.passed);
    }
  }
});
