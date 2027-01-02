// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { runAssessment } from '../../../bench/agent-visualization/assess';
import baseline from '../../../bench/agent-visualization/baselines/holdout-v1.json';
import { dataset } from '../../../bench/agent-visualization/catalog';
import { execute, experiment, experimentPlan } from '../../../bench/agent-visualization/eval';
import { compare, diff, summarize } from '../../../bench/agent-visualization/report';
import { replay } from '../../../bench/agent-visualization/replay';

import type { Capture } from '../../../bench/agent-visualization/replay';

afterEach(() => vi.unstubAllGlobals());

// 题目、快照或判分规则变化时，显式升级受影响的版本，保留旧结果的身份。
it('题集 v1 版本与判分指纹固定，场景编号无重叠', () => {
  const all = (['basic', 'complex', 'holdout'] as const).map(dataset);
  expect(all.map(({ suite, version, hash }) => [suite, version, hash])).toEqual([
    ['basic', 1, '2d54735b5d7f9066829351acc54f6fd7cd5f6bb414b0e44f1b7178f44914bbb1'],
    ['complex', 1, '7ec0a73eeb27a0eb16fc927a2b66dbf2259506f87e583d43667f1cd38f2bee98'],
    ['holdout', 1, 'a4e31adc4552d43fa7464c512d8206a31629cc370904c4bd235b8e97b00e1d59'],
  ]);
  const cases = all.flatMap((g) => g.cases);
  expect(new Set(cases.map((c) => c.id)).size).toBe(26);
  expect(cases.reduce((n, c) => n + c.turns, 0)).toBe(54);
  expect(baseline.dataset).toEqual(all[2]);
  for (const { review, metrics } of baseline.groups) {
    expect(review).toHaveLength(metrics.attempted - metrics.passed);
    expect(metrics.attempted + metrics.skipped).toBe(metrics.planned);
  }
});

it('重放旧版忽略新值的行为，当前宿主拒绝冲突时不虚构第二次输出', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  const plan = experimentPlan(['--suite', 'holdout', '--repair']);
  const { report } = await experiment(plan);
  const records: Capture[] = [];
  await runAssessment(plan.arms[0], ({ sample, request }) => {
    if (sample.id !== 'rehearsal-takes' || sample.turn !== 4 || request.view?.source !== 'custom') return;
    // 按 v1 首次实测的矛盾字段重构旧调用，旧宿主返回了未改动的图。
    const tool = { name: 'draw_chart' as const, arguments: JSON.stringify({ source: 'current', mark: 'line', scope: 'current', series: [{ name: '偏移', values: [0.25, 1, 3.5] }] }) };
    records.push({ group: 0, key: '1/rehearsal-takes/4', request, events: [{ type: 'trace', trace: { model: 'offline', skill: true, tool } }, { type: 'chart', view: request.view, caption: '复测' }, { type: 'done' }] });
  });
  const old = report.groups[0].results.find((r) => r.id === 'rehearsal-takes' && r.turn === 4)!;
  old.failure = 'values';
  expect(await replay(report, records)).toMatchObject([{ mode: 'host', original: 'values', current: 'rejected', changed: true, diagnosis: { stage: 'validation', resolution: 'reproduced', candidates: ['protocol', 'runtime'] } }]);
  expect(network).not.toHaveBeenCalled();
});

it('先预览调用上限，单变量交替次序，不发送请求', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  expect(await execute(['--suite', 'holdout', '--compare', 'skill', '--repeat', '2', '--repair', '--live', '--plan'])).toMatchObject({
    exit: 0,
    value: {
      maxRequests: 152,
      order: [0, 1, 1, 0],
      arms: [
        { skill: false, repair: true },
        { skill: true, repair: true },
      ],
    },
  });
  expect(experimentPlan(['--suite', 'complex', '--compare', 'repair', '--live']).maxRequests).toBe(81);
  for (const args of [
    ['--compare', 'repair', '--repair'],
    ['--compare', 'other'],
    ['--compare', 'skill', '--no-skill'],
    ['--repeat', '6'],
    ['--price', '-1,2'],
    ['--price', '2,3,4'],
    ['--url', 'https://example.com/agent/'],
    ['--live', '--inject-errors'],
    ['--live', '--save', '../invalid'],
    ['--replay', 'local', '--live'],
  ]) {
    await expect(execute(args)).rejects.toThrow();
  }
  expect(network).not.toHaveBeenCalled();
});

it('离线错误注入、纠错对照、失败重放和脱敏报告使用相同记录', async ({ onTestFinished }) => {
  const folder = mkdtempSync(join(tmpdir(), 'rendx-eval-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  const args = ['--inject-errors', '--compare', 'repair', '--save', 'run'];
  const result = await execute(args, folder);
  expect(result.exit).toBe(1);
  expect(result.value).toMatchObject({ groups: [{ metrics: { passed: 6, skipped: 0 } }, { metrics: { passed: 8, recovered: 2 } }], comparison: { improved: ['1/custom/1', '1/flowchart/1'], bothPassed: 6 } });
  const local = (file: string) => readFileSync(join(folder, 'run', file), 'utf8');
  expect(local('captures.json')).toContain('净利润');
  for (const file of ['report.json', 'report.md']) {
    expect(local(file)).not.toContain('净利润');
    expect(local(file)).not.toContain('arguments');
    expect(local(file)).toContain('reproduced');
  }
  expect(await execute(['--replay', 'run'], folder)).toMatchObject({ exit: 0, value: Array.from({ length: 4 }, () => ({ mode: 'host', changed: false })) });
  await expect(execute([...args.slice(2), '--live'], folder)).rejects.toThrow();
  await execute(['--inject-errors', '--save', 'before'], folder);
  await execute(['--inject-errors', '--repair', '--save', 'after'], folder);
  expect(await execute(['--diff', 'before', 'after'], folder)).toMatchObject({ value: { comparison: { variable: 'repair', improved: ['1/custom/1', '1/flowchart/1'] } } });
  expect(network).not.toHaveBeenCalled();
});

it('不能混入版本、重复样本、漏题或偷换问题', async () => {
  const { report, records } = await experiment(experimentPlan(['--inject-errors', '--save', 'run']));
  await expect(replay(report, records.slice(1))).rejects.toThrow();
  await expect(replay(report, [...records, records[0]])).rejects.toThrow();
  const changed = structuredClone(report);
  changed.dataset.version++;
  await expect(replay(changed, records)).rejects.toThrow();
  expect(() => diff(changed, report)).toThrow();
  records[0].request.messages[0].content = '完全不同的问题';
  await expect(replay(report, records)).rejects.toThrow();
});

it('上文有差异和只执行一侧的轮次不进入同输入比较，不接受两种设置同时变化', async () => {
  const { report } = await experiment(experimentPlan([]));
  const base = report.groups[0];
  const changed = structuredClone(base);
  changed.results[0].failure = 'values';
  changed.results.splice(1, 1);
  changed.results[1].context = 'different';
  changed.results[1].failure = 'values';
  expect(compare(report.dataset, 1, base, changed, 'skill')).toEqual({
    variable: 'skill',
    regressed: ['1/selection/1'],
    onlyBefore: ['1/selection/2'],
    changedContext: ['1/custom/1'],
    onlyAfter: [],
    improved: [],
    bothPassed: 5,
    bothFailed: 0,
    bothSkipped: 0,
  });
  const after = structuredClone(report);
  after.sources.runtime = 'changed';
  expect(diff(report, after).comparison.variable).toBe('runtime');
  after.groups[0].repair = true;
  expect(() => diff(report, after)).toThrow();
  after.sources.runtime = report.sources.runtime;
  after.sources.evaluator = 'changed';
  expect(() => diff(report, after)).toThrow();
});

it('使用逐轮总用量，配合手动输入的单价估算费用。缺报时不外推，p50 和 p95 取最近秩', async () => {
  const { report } = await experiment(experimentPlan([]));
  const results = report.groups[0].results;
  for (const [i, row] of results.entries()) {
    row.elapsedMs = (i + 1) * 10;
    row.usage = { input: 100, output: 50, total: 150 };
  }
  const price = { input: 2, output: 4 };
  const totals = (rate: typeof price | null) => summarize(report.dataset, 1, results, rate);
  expect(totals(price)).toMatchObject({ estimatedCost: 0.0032, p50Ms: 40, p95Ms: 80, tokens: { input: 800, output: 400, total: 1200 } });
  expect(totals(null).estimatedCost).toBeNull();
  results[4].usage = null;
  expect(totals(price)).toMatchObject({ tokens: null, usageReports: 7, estimatedCost: null });
});

it('纯文字失败只重判事件，不会假造工具或访问模型。模型中途变化会停止调用', async () => {
  const fixture = (model: string) => new Response([{ type: 'text', text: '只说成功、没改图' }, { type: 'trace', trace: { model, skill: true } }, { type: 'done' }].map((e) => JSON.stringify(e)).join('\n'));
  const network = vi.fn().mockImplementation(() => fixture('first'));
  vi.stubGlobal('fetch', network);
  const plan = experimentPlan(['--live', '--save', 'run']);
  const { report, records } = await experiment(plan);
  expect(report.groups[0].metrics).toMatchObject({ attempted: 6, skipped: 2, failures: { 'no-tool': 6 } });
  expect(JSON.stringify(report)).not.toContain('只说成功');
  network.mockClear();
  const repeated = await replay(report, records);
  expect(repeated.every((r) => r.mode === 'events' && r.current === 'no-tool' && !r.changed)).toBe(true);
  expect(network).not.toHaveBeenCalled();
  network.mockReturnValueOnce(fixture('first')).mockReturnValueOnce(fixture('second'));
  await expect(experiment(plan)).rejects.toThrow('模型发生变化');
  expect(network).toHaveBeenCalledTimes(2);
  network.mockClear();
  await expect(experiment(experimentPlan(['--compare', 'skill', '--live']))).rejects.toThrow('实际设置');
  expect(network).toHaveBeenCalledOnce();
});
