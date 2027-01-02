// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import baseline from '../../../bench/agent-visualization/baselines/narrative-v1.json';
import { evaluateInsight } from '../../../bench/agent-visualization/insight';
import { evaluateNarrative } from '../../../bench/agent-visualization/narrative';
import * as insight from '../../agent/src/insight';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const live = ['--live', '--repeat', '2'];

it('固定题集和调用上限，离线核对实际图表、锚点和区间', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateNarrative([...live, '--plan']);
  expect(plan).toMatchObject({ suite: 'narrative', version: 1, hash: offline.suites.narrative.hash, repeat: 2, maxRequests: 24 });
  expect(plan).not.toHaveProperty('attempted');
  expect(new Set(plan.cases.map(({ id }) => id)).size).toBe(12);
  expect(await evaluateNarrative([])).toMatchObject({
    maxRequests: 0,
    attempted: 12,
    passed: 12,
    levels: [
      { level: 'turn', attempted: 3, passed: 3 },
      { level: 'streak', attempted: 3, passed: 3 },
      { level: 'boundary', attempted: 6, passed: 6 },
    ],
    misses: [],
    tokens: null,
    p50Ms: null,
    p95Ms: null,
  });
  for (const args of [
    ['--repeat', '0'],
    ['--repeat', '6'],
    ['--url', 'http://example.com/agent/'],
    ['--url', 'http://localhost/other/'],
  ])
    await expect(evaluateNarrative(['--live', ...args])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('预期独立于宿主实现，转折点正确但少标后一周也不能通过', async () => {
  const resolve = insight.resolveInsight;
  vi.spyOn(insight, 'resolveInsight').mockImplementation((dataset, input) => {
    const result = resolve(dataset, input);
    const { focus, insight: reading } = result;
    if (reading.kind === 'turn') {
      if (reading.delta === -29) focus.span!.to--;
      else if (reading.delta === 17) focus.index += 4;
      else reading.delta *= -1;
    } else {
      if (reading.delta === 41) focus.reference.index++;
      else if (reading.delta === -39) reading.value++;
      else result.view.chart.labels.reverse();
    }
    return result;
  });
  const report = await evaluateNarrative([]);
  expect(report).toMatchObject({ passed: 6, failures: { span: 1, target: 1, delta: 1, reference: 1, values: 1, labels: 1 } });
});

it('仅发送字段和问题，不在汇总中留原文，区分越界、无效回复和多余澄清', async () => {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://localhost:5180/api/rendx-agent/insight');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    requests.push(String(init.body));
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['question', 'schema']);
    expect(Object.keys(body.schema).sort()).toEqual(['datasetId', 'fields', 'version']);
    const { datasetId, version } = body.schema;
    const meta = { model: 'mock', usage: { input: 100, output: 15, total: 115 } };
    const plan = (changes: object) => Response.json({ ...meta, plan: { datasetId, version, label: 'week', series: ['adults'], mark: 'line', reading: 'turn', ...changes } });
    switch ((requests.length - 1) % 12) {
      case 0:
        return plan({});
      case 1:
        return plan({ mark: 'bar', series: ['kids'], reading: 'swing' });
      case 2:
        return plan({ mark: 'area' });
      case 3:
        return plan({ mark: 'area', reading: 'streak' });
      case 4:
        return plan({ reading: 'streak', span: { from: 6, to: 9 } });
      case 6:
        return plan({});
      case 8:
        return Response.json({ ...meta, message: '工具参数错误' }, { status: 422 });
      default:
        return Response.json({ ...meta, question: '能否改选其他指标？' });
    }
  });
  const report = await evaluateNarrative([...live, '--url', 'http://localhost:5180/agent/']);
  expect(requests).toHaveLength(24);
  expect(requests.slice(12)).toEqual(requests.slice(0, 12));
  expect(JSON.stringify(requests)).not.toMatch(/春江馆|第8周|137/);
  expect(JSON.stringify(report)).not.toMatch(/成人观众|春江馆|能否改选|工具参数错误/);
  expect(report).toMatchObject({
    attempted: 24,
    passed: 10,
    failures: { reading: 2, series: 2, mark: 2, 'invalid-plan': 4, 'unnecessary-clarification': 2, 'outside-scope': 2 },
    usageReports: 24,
    tokens: { input: 2400, output: 360, total: 2760 },
  });
  if (!('misses' in report)) throw new Error('缺少评测结果');
  expect(report.misses).toContainEqual({ round: 2, id: 'goal', failure: 'invalid-plan' });
  expect(report.p95Ms!).toBeGreaterThanOrEqual(report.p50Ms!);
});

it('用量不完整时不估算总数，服务中断或模型变更时停止', async () => {
  const fetch = vi.fn(async () => Response.json({ model: 'mock', question: '请改选现有指标。' }));
  vi.stubGlobal('fetch', fetch);
  fetch.mockResolvedValueOnce(Response.json({ model: 'mock', question: '请改选现有指标。', usage: { input: 10, output: 2, total: 12 } }));
  expect(await evaluateNarrative(['--live'])).toMatchObject({ tokens: null, usageReports: 1 });
  fetch.mockClear().mockResolvedValueOnce(new Response(null, { status: 500 }));
  await expect(evaluateNarrative(['--live'])).rejects.toThrow('本机服务不可用');
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ model: 'other', question: '请更换问题。' }));
  await expect(evaluateNarrative(['--live'])).rejects.toThrow('模型缺失或中途变更');
});

it('迭代记录同时核对新旧题的指纹、通过数、失败原因与用量', async () => {
  const { suite, version, cases } = await evaluateNarrative(['--plan']);
  const previous = await evaluateInsight(['--plan']);
  expect(baseline).toMatchObject({ suite, version, hash: 'd3edfc5b2c26832a4399b72dee0c0196958217da6cedb0ac3e29237f2a38f686', cases, insightHash: 'bc19d5e7168e7d9038ae322760d9b8b3de6eb606a43802d8c946c301d17983da' });
  for (const batch of baseline.batches) {
    for (const name of ['narrative', 'insight'] as const) {
      const tasks = name === 'narrative' ? cases : previous.cases;
      const run = batch[name];
      expect(run.attempted).toBe(tasks.length * run.repeat);
      expect(run.passed).toBe(run.attempted - run.misses.length);
      expect(run.tokens.total).toBe(run.tokens.input + run.tokens.output);
      for (const group of run.levels) expect(group.attempted).toBe(tasks.filter((task) => task.level === group.level).length * run.repeat);
      for (const miss of run.misses) expect(tasks.map((task) => task.id)).toContain(miss.id);
    }
  }
});
