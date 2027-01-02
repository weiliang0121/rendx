// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { checkSkillTrace, suites } from '../../../bench/agent-visualization/assess';
import baseline from '../../../bench/agent-visualization/baselines/modules-v1.json';
import { dataset } from '../../../bench/agent-visualization/catalog';
import { experiment, experimentPlan } from '../../../bench/agent-visualization/eval';
import { replay } from '../../../bench/agent-visualization/replay';
import { diff, markdown } from '../../../bench/agent-visualization/report';
import { selectSkillModules } from '../../agent/server/skill';

import type { ChatRequest, ModelTrace } from '../../agent/src/protocol';

afterEach(() => vi.unstubAllGlobals());

const FIVE = ['--compare', 'skill', '--skills', 'off,full,compact,routed,examples'];

it('固定独立题 v1，核对原始判分、配对和宿主修复回放的计数', () => {
  const transfer = dataset('transfer');
  expect(transfer).toMatchObject({ version: 1, hash: 'c5063b856d4624f8dfae1755065121b2137263a99d588ae59d27aec51427a76e' });
  const failed = new Set<string>();
  for (const run of baseline.runs) {
    const data = dataset(run.dataset.suite as keyof typeof suites);
    expect(data).toMatchObject(run.dataset);
    const planned = run.repeat * data.cases.reduce((sum, c) => sum + c.turns, 0);
    for (const group of run.groups) {
      expect(group.planned).toBe(planned);
      expect(group.attempted + group.skipped).toBe(planned);
      expect(group.passed + group.failureKeys.length).toBe(group.attempted);
      for (const key of group.failureKeys) failed.add(group.variant + '/' + key);
    }
    expect(run.pairs).toHaveLength((run.groups.length * (run.groups.length - 1)) / 2);
    for (const pair of run.pairs) {
      const { bothPassed, bothFailed, improved, regressed, changedContext, onlyBefore, onlyAfter, bothSkipped } = pair;
      expect(bothPassed + bothFailed + improved + regressed + changedContext + onlyBefore + onlyAfter + bothSkipped).toBe(planned);
      if (run.context === 'fixed') {
        const from = run.groups[pair.from],
          to = run.groups[pair.to];
        expect(improved - regressed).toBe(to.passed - from.passed);
        expect(pair.meanInputDelta).toBeCloseTo((to.tokens.input - from.tokens.input) / planned, 3);
      }
    }
  }
  expect(failed.size).toBe(baseline.replay.checked);
  expect(baseline.replay.changes).toHaveLength(7);
  for (const change of baseline.replay.changes) {
    expect(failed.delete(change.variant + '/' + change.key)).toBe(true);
    expect(change).toMatchObject({ original: 'rejected', current: null });
  }
  const regression = baseline.regression;
  expect(transfer).toMatchObject(regression.dataset);
  expect(regression.sources.runtime).toBe(baseline.replay.runtime);
  for (const group of regression.groups) {
    expect(group.attempted).toBe(16 * regression.repeat);
    expect(group.passed + group.failureKeys.length).toBe(group.attempted);
    expect(group.radioDependenciesPassed).toBe(regression.repeat);
  }
});

it('新题集独立选择，五组各轮换一次起始位置，计划包含每轮至多一次纠错', () => {
  const plan = experimentPlan(['--suite', 'transfer', ...FIVE, '--repeat', '5', '--repair', '--live', '--plan']);
  expect(plan.data.version).toBe(1);
  expect(plan.data.cases.length).toBe(8);
  expect(plan.maxRequests).toBe(16 * 5 * 5 * 2);
  expect(plan.arms.map((a) => (a.skill ? (a.skillVariant ?? 'full') : 'off'))).toEqual(FIVE[3].split(','));
  for (let i = 0; i < 5; i++) expect(plan.order.slice(i * 5, i * 5 + 5)).toEqual([i, (i + 1) % 5, (i + 2) % 5, (i + 3) % 5, (i + 4) % 5]);
  const all = [suites.basic, suites.complex, suites.holdout, suites.decision, suites.transfer].flat();
  expect(new Set(all.map((c) => c.id)).size).toBe(74);
  expect(all.reduce((n, s) => n + s.turns.length, 0)).toBe(110);
});

it('五组在固定上文下逐对比较，只为按需加载的组记录所选模块', async () => {
  const { report } = await experiment(experimentPlan([...FIVE, '--context', 'fixed']));
  expect(report.comparisons).toHaveLength(10);
  for (const pair of report.comparisons!) {
    expect(pair.bothPassed).toBe(8);
    expect(pair.meanInputDelta).toBeUndefined();
  }
  for (const group of report.groups.slice(0, 3)) {
    expect(group.metrics.modules).toBeUndefined();
    expect(group.results.every((r) => !r.skillModules)).toBe(true);
  }
  const [routed, examples] = report.groups.slice(3);
  expect(routed.results.every((r) => Array.isArray(r.skillModules))).toBe(true);
  expect(routed.results.map((r) => r.skillModules)).toEqual(examples.results.map((r) => r.skillModules));
  expect(markdown(report)).toContain('routed → examples');
  expect(markdown(report)).toContain('选中轮次');
});

it('模块按轮汇总，纠错不重复计数，回放同时核对首条 trace 和报告', async () => {
  const { report, records } = await experiment(experimentPlan(['--skill', 'examples', '--inject-errors', '--compare', 'repair', '--save', 'local']));
  const [first, repaired] = report.groups;
  expect(first.metrics.passed).toBe(6);
  expect(repaired.metrics.recovered).toBe(2);
  expect(first.metrics.modules?.some((m) => m.passed < m.selected)).toBe(true);
  for (const group of report.groups) {
    expect(group.metrics.modules?.map((m) => m.module)).toEqual(['chart', 'diagram', 'interaction', 'data']);
    for (const { module, selected, passed } of group.metrics.modules!) {
      const matching = group.results.filter((r) => r.skillModules?.includes(module));
      expect(selected).toBe(matching.length);
      expect(passed).toBe(matching.filter((r) => !r.failure).length);
    }
  }
  const shared = JSON.stringify(report) + markdown(report);
  for (const { request } of records) expect(shared.includes(request.messages.at(-1)!.content)).toBe(false);
  expect(shared).not.toMatch(/arguments|messages|SKILL\.md/);
  expect((await replay(report, records)).every((r) => !r.changed)).toBe(true);
  const changed = structuredClone(records);
  const traces = changed.find((r) => r.group === 1)!.events.filter((e) => e.type === 'trace');
  expect(traces.length).toBe(2);
  delete traces[0].trace.skillModules;
  await expect(replay(report, changed)).rejects.toThrow('实际设置');
  delete first.results.find((r) => r.failure)!.skillModules;
  await expect(replay(report, records)).rejects.toThrow('模块记录');
});

it('路由升级后用旧记录复核每条事件，单独报告选材变化', async () => {
  const { report, records } = await experiment(experimentPlan(['--skill', 'examples', '--inject-errors', '--repair', '--save', 'local']));
  const record = records.find((r) => r.key === '1/flowchart/1')!;
  const row = report.groups[0].results.find((r) => r.id === 'flowchart')!;
  expect(row.skillModules).toEqual(['diagram']);
  row.skillModules = [];
  const traces = record.events.filter((e) => e.type === 'trace');
  for (const event of traces) event.trace.skillModules = [];
  await expect(replay(report, records)).rejects.toThrow('实际设置');
  report.sources.examples = 'previous';
  const item = (await replay(report, records)).find((r) => r.key === record.key);
  expect(item).toMatchObject({ changed: false, routing: { recorded: [], current: ['diagram'] } });
  traces[0].trace.skillModules = ['diagram'];
  await expect(replay(report, records)).rejects.toThrow('实际设置');
});

it.each(['routed', 'examples'] as const)('跨批次比较 %s 时只核对启用的 Skill 指纹', async (variant) => {
  const { report } = await experiment(experimentPlan(['--skill', variant]));
  const changed = structuredClone(report);
  expect(report.sources.routed).not.toBe(report.sources.examples);
  for (const name of ['skill', 'compact', 'routed', 'examples'] as const) {
    if (name !== variant) changed.sources[name] = 'unused';
  }
  expect(diff(report, changed).comparison.variable).toBe('repeat');
  changed.sources[variant] = 'changed';
  expect(diff(report, changed).comparison.variable).toBe('skill');
  changed.groups[0].repair = true;
  expect(() => diff(report, changed)).toThrow('多个变量');
});

it('未选择模块也应明确报告空数组，非路由组不接受模块字段', () => {
  const request: ChatRequest = { messages: [{ role: 'user', content: '只回答合计是多少' }], skill: true, skillVariant: 'examples' };
  const trace: ModelTrace = { model: 'stub', skill: true, skillVariant: 'examples' };
  expect(() => checkSkillTrace(request, [{ type: 'trace', trace }])).toThrow('实际设置');
  trace.skillModules = [];
  expect(checkSkillTrace(request, [{ type: 'trace', trace }])).toEqual([]);
  request.skillVariant = trace.skillVariant = 'compact';
  expect(() => checkSkillTrace(request, [{ type: 'trace', trace }])).toThrow('实际设置');
});

it('服务漏报或多报模块、纠错前后不一致时，首轮即停止', async () => {
  for (const mode of ['absent', 'missing', 'extra', 'repair']) {
    const network = vi.fn(async (_url: URL, init: RequestInit) => {
      const request: ChatRequest = JSON.parse(String(init.body));
      const trace: ModelTrace = { model: 'stub', skill: true, skillVariant: 'routed', skillModules: selectSkillModules(request) };
      const incorrect = { ...trace, skillModules: mode === 'missing' ? undefined : [...trace.skillModules!, 'chart', 'chart'] };
      const traces = mode === 'absent' ? [] : mode === 'repair' ? [incorrect, trace] : [incorrect];
      return new Response([...traces.map((trace) => ({ type: 'trace', trace })), { type: 'done' }].map((e) => JSON.stringify(e)).join('\n'));
    });
    vi.stubGlobal('fetch', network);
    await expect(experiment(experimentPlan(['--live', '--repair', '--skill', 'routed']))).rejects.toThrow('实际设置');
    expect(network).toHaveBeenCalledOnce();
  }
});
