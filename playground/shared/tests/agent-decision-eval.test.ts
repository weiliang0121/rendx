// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { assessmentPlan, runAssessment, suites } from '../../../bench/agent-visualization/assess';
import baseline from '../../../bench/agent-visualization/baselines/decision-v2.json';
import { dataset } from '../../../bench/agent-visualization/catalog';
import { experiment, experimentPlan } from '../../../bench/agent-visualization/eval';
import { contextHash, replay } from '../../../bench/agent-visualization/replay';
import { compare, diff, markdown, summarize } from '../../../bench/agent-visualization/report';

import type { Observation } from '../../../bench/agent-visualization/assess';
import type { ChatEvent, ChatRequest } from '../../agent/src/protocol';

afterEach(() => vi.unstubAllGlobals());

const THREE = ['--compare', 'skill', '--skills', 'off,full,compact'];
const DECISION = ['--suite', 'decision', '--context', 'fixed'];

it('固定决策题 v2 的内容和判分，旧三套题保持独立', () => {
  expect(dataset('decision')).toMatchObject({ version: 2, hash: '79400e7c84e69f5c0a42e451da593446b5c8018ceecdaec64cd79a52617f81a9' });
  expect(baseline.dataset).toEqual(dataset('decision'));
  for (const { metrics, review } of baseline.groups) {
    expect(metrics.planned).toBe(baseline.repeat * baseline.dataset.cases.length);
    expect(metrics.passed + review.length).toBe(metrics.attempted);
    expect(metrics.decision.intents.reduce((n, row) => n + row.passed, 0)).toBe(metrics.passed);
    expect(metrics.decision.preference.evaluated).toBe(metrics.decision.preference.matched + metrics.decision.preference.alternatives.length);
  }
  for (const pair of baseline.comparisons) {
    const from = baseline.groups[pair.from].metrics;
    const to = baseline.groups[pair.to].metrics;
    expect(pair.improved.length - pair.regressed.length).toBe(to.passed - from.passed);
    expect(pair.meanInputDelta * to.attempted).toBe(to.tokens.input - from.tokens.input);
  }
  const all = [...suites.basic, ...suites.complex, ...suites.holdout, ...suites.decision];
  expect(new Set(all.map((c) => c.id)).size).toBe(66);
  expect(all.flatMap((s) => s.turns)).toHaveLength(94);
});

it('对照只轮换所选版本，按所有轮次和最多一次纠错估算请求上限', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  const plan = experimentPlan([...DECISION, ...THREE, '--repeat', '3', '--repair', '--live', '--plan']);
  expect(plan.order).toEqual([0, 1, 2, 1, 2, 0, 2, 0, 1]);
  expect(plan.maxRequests).toBe(720);
  expect(plan.arms.map((arm) => [arm.skill, arm.skillVariant])).toEqual([
    [false, undefined],
    [true, undefined],
    [true, 'compact'],
  ]);
  expect(experimentPlan(['--skill', 'compact', '--compare', 'repair']).arms.map((a) => [a.skillVariant, a.repair])).toEqual([
    ['compact', false],
    ['compact', true],
  ]);
  for (const args of [
    ['--context', 'other'],
    ['--skill', 'other'],
    ['--skill', 'off', '--no-skill'],
    ['--skills', 'full,compact'],
    ['--compare', 'repair', '--skills', 'full,compact'],
    ['--compare', 'skill', '--skill', 'compact'],
    ['--compare', 'skill', '--skills', 'compact'],
    ['--compare', 'skill', '--skills', 'off,compact,off'],
    ['--compare', 'skill', '--skills', 'full,other'],
    ['--compare', 'skill', '--skills', 'off,'],
  ])
    expect(() => experimentPlan(args)).toThrow();
  const { report } = await experiment(experimentPlan([...DECISION, ...THREE]));
  expect(report.comparisons?.map((p) => [p.from, p.to, p.bothPassed, p.preference?.bothEvaluated])).toEqual([
    [0, 1, 40, 15],
    [0, 2, 40, 15],
    [1, 2, 40, 15],
  ]);
  expect(markdown(report)).toContain('full → compact');
  expect(network).not.toHaveBeenCalled();
});

function response(events: ChatEvent[]) {
  return new Response(events.map((event) => JSON.stringify(event)).join('\n'));
}

it('固定上文独立核对追问，失败后照常执行，切回旧图仍使用标准视图，报告不把末轮通过算作场景通过', async () => {
  const fixtures: Observation[] = [];
  await runAssessment(assessmentPlan(['--suite', 'complex']), (record) => fixtures.push(record));
  const sent: ChatRequest[] = [];
  vi.stubGlobal('fetch', async (_url: URL, init: RequestInit) => {
    const request: ChatRequest = JSON.parse(String(init.body));
    sent.push(request);
    const record = fixtures[sent.length - 1];
    expect(contextHash(request)).toBe(contextHash(record.request));
    expect(Object.keys(request).every((k) => ['messages', 'view', 'skill', 'repair'].includes(k))).toBe(true);
    if (record.sample.turn === 1 && ['selection-dates', 'focus-history', 'missing-value'].includes(record.sample.id)) {
      return response([{ type: 'text', text: '上一轮模型答错了' }, { type: 'trace', trace: { skill: true, model: 'offline' } }, { type: 'done' }]);
    }
    const events = structuredClone(record.events);
    for (const event of events) if (event.type === 'chart') event.caption = '本组独有图注';
    return response(events);
  });
  const { report, records } = await experiment(experimentPlan(['--suite', 'complex', '--context', 'fixed', '--live', '--save', 'local']));
  expect(sent).toHaveLength(27);
  expect(JSON.stringify(sent)).not.toMatch(/上一轮模型答错了|本组独有图注/);
  expect(report.groups[0].metrics).toMatchObject({ passed: 24, skipped: 0, completed: 9, scenarios: 12 });
  expect(records).toHaveLength(3);
  expect(markdown(report)).toContain('固定上文');
});

it('偏好仅比较双方都答对的题。保留合法替代方案，排除未通过和上下文有差异的轮次', async () => {
  const { report } = await experiment(experimentPlan(DECISION));
  const a = report.groups[0],
    b = structuredClone(a);
  for (const row of a.results) row.usage = { input: 20, output: 5, total: 25 };
  for (const row of b.results) row.usage = { input: 22, output: 5, total: 27 };
  const [trend, compareChannels, volume] = b.results;
  trend.preference!.actual = 'bar';
  compareChannels.failure = 'values';
  volume.context = 'different';
  volume.usage = null;
  b.metrics = summarize(report.dataset, 1, b.results, null);
  expect(b.metrics).toMatchObject({ passed: 39, decision: { preference: { eligible: 15, evaluated: 14, matched: 13, alternatives: ['1/decision-channel-trend/1'] } } });
  const pair = () => compare(report.dataset, 1, a, b, 'skill');
  expect(pair()).toMatchObject({ meanInputDelta: 2, regressed: ['1/decision-channel-compare/1'], changedContext: ['1/decision-solar-volume/1'], preference: { bothEvaluated: 13, lost: ['1/decision-channel-trend/1'] } });
  trend.usage = null;
  expect(pair().meanInputDelta).toBeUndefined();
  expect(markdown({ ...report, groups: [b] })).toContain('实际 bar');
});

it('不同上下文模式不能混比，跨批次仅比较启用版本的指纹，回放拒绝调换 Skill', async () => {
  const { report, records } = await experiment(experimentPlan(['--skill', 'compact', '--save', 'local', '--inject-errors']));
  const other = structuredClone(report);
  other.sources.skill = 'unused';
  expect(diff(report, other).comparison.variable).toBe('repeat');
  other.sources.compact = 'changed';
  expect(diff(report, other).comparison.variable).toBe('skill');
  other.context = 'fixed';
  expect(() => diff(report, other)).toThrow('上下文');
  expect((await replay(report, records)).every((r) => !r.changed)).toBe(true);
  delete records[0].request.skillVariant;
  await expect(replay(report, records)).rejects.toThrow('不一致');
});

it('精简组遇到仍然注入全文的旧服务就停止', async () => {
  const network = vi.fn(() => response([{ type: 'trace', trace: { model: 'stub', skill: true } }, { type: 'done' }]));
  vi.stubGlobal('fetch', network);
  await expect(experiment(experimentPlan(['--skill', 'compact', '--live']))).rejects.toThrow('实际设置');
  expect(network).toHaveBeenCalledOnce();
});
