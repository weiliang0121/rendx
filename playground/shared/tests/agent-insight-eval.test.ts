// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import baseline from '../../../bench/agent-visualization/baselines/insight-v1.json';
import { evaluateInsight } from '../../../bench/agent-visualization/insight';
import * as insight from '../../agent/src/insight';

import type { DatasetSchema } from '../../agent/src/binding';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const live = ['--live', '--repeat', '2'];

it('计划固定题集和调用上限，离线逐题验证宿主，不发请求', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateInsight([...live, '--plan']);
  expect(plan).toMatchObject({ suite: 'insight', version: 1, hash: offline.suites.insight.hash, repeat: 2, maxRequests: 32 });
  expect(new Set(plan.cases.map(({ id }) => id)).size).toBe(16);
  expect(plan).not.toHaveProperty('attempted');
  expect(await evaluateInsight([])).toMatchObject({
    hash: plan.hash,
    maxRequests: 0,
    attempted: 16,
    passed: 16,
    levels: [
      { level: 'explicit', attempted: 6, passed: 6 },
      { level: 'auto', attempted: 3, passed: 3 },
      { level: 'boundary', attempted: 7, passed: 7 },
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
    await expect(evaluateInsight(['--live', ...args])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('独立检出宿主选错并列行、基准系列、差值符号、原值和自动解读方式', async () => {
  const resolve = insight.resolveInsight;
  vi.spyOn(insight, 'resolveInsight').mockImplementation((dataset, input) => {
    const result = resolve(dataset, input);
    const { focus, insight: reading } = result;
    if (reading.kind === 'change') reading.delta *= -1;
    if (reading.kind === 'swing') focus.reference.index += 2;
    if (reading.kind === 'range' && reading.delta === 61) focus.index += 2;
    if (reading.kind === 'range' && reading.delta === 20) reading.base++;
    if (reading.kind === 'gap') {
      if (result.view.chart.mark === 'line') reading.kind = 'swing';
      else focus.reference.series = 0;
    }
    return result;
  });
  expect(await evaluateInsight([])).toMatchObject({ passed: 7, failures: { delta: 1, reference: 4, target: 2, values: 1, reading: 1 } });
});

it('每轮仅传字段说明和问题，区分选择错误、非法参数、越界与多余澄清', async () => {
  const requests: { schema: DatasetSchema; question: string }[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://localhost:5180/api/rendx-agent/insight');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    const request = JSON.parse(String(init.body));
    expect(Object.keys(request).sort()).toEqual(['question', 'schema']);
    expect(Object.keys(request.schema).sort()).toEqual(['datasetId', 'fields', 'version']);
    const { datasetId, version } = request.schema;
    const metadata = { model: 'mock', usage: { input: 100, output: 12, total: 112 } };
    const plan = (changes: object) => Response.json({ ...metadata, plan: { datasetId, version, label: 'week', series: ['pickup'], mark: 'line', reading: 'auto', ...changes } });
    requests.push(request);
    switch ((requests.length - 1) % 16) {
      case 0:
        return plan({ reading: 'range' });
      case 1:
        return plan({}); // 自动解读恰好也是相邻变化，仍须响应明确要求。
      case 2:
        return plan({ reading: 'range', delta: 1234 });
      case 3:
        return plan({ label: 'store', mark: 'bar', series: ['delivery'], reading: 'range' });
      case 4:
        return plan({ label: 'store', mark: 'bar', series: ['delivery', 'pickup'], reading: 'gap' });
      case 5:
        return plan({ mark: 'bar', series: ['delivery', 'pickup'], reading: 'gap' });
      case 6:
        return plan({ reading: 'swing' });
      case 7:
        return plan({ label: 'store' });
      case 9:
        return plan({ reading: 'swing' });
      case 10:
        return Response.json({ ...metadata, message: '工具参数错误' }, { status: 422 });
      default:
        return Response.json({ ...metadata, question: '可以换个问题吗？' });
    }
  });
  const report = await evaluateInsight([...live, '--url', 'http://localhost:5180/agent/']);
  if (!('misses' in report)) throw new Error('缺少评测结果');
  expect(requests).toHaveLength(32);
  expect(requests.slice(16)).toEqual(requests.slice(0, 16));
  expect(new Set(requests.map(({ schema }) => JSON.stringify(schema))).size).toBe(1);
  expect(JSON.stringify(requests)).not.toMatch(/云松店|第8周|7540/);
  expect(JSON.stringify(report)).not.toMatch(/自提单量|云松店|换个问题|1234|工具参数错误/);
  expect(report).toMatchObject({
    attempted: 32,
    passed: 12,
    failures: { reading: 6, 'invalid-plan': 4, series: 2, labels: 2, mark: 2, 'unnecessary-clarification': 2, 'outside-scope': 2 },
    usageReports: 32,
    tokens: { input: 3200, output: 384, total: 3584 },
  });
  expect(report.misses).toContainEqual({ round: 2, id: 'cause', failure: 'outside-scope' });
  expect(report.p50Ms).toBeGreaterThanOrEqual(0);
  expect(report.p95Ms!).toBeGreaterThanOrEqual(report.p50Ms!);
});

it('用量不完整时不推算总数，服务中断或变更模型时停止', async () => {
  const fetch = vi.fn(async () => Response.json({ model: 'mock', question: '请改选现有指标。' }));
  vi.stubGlobal('fetch', fetch);
  fetch.mockResolvedValueOnce(Response.json({ model: 'mock', question: '请改选现有指标。', usage: { input: 10, output: 2, total: 12 } }));
  expect(await evaluateInsight(['--live'])).toMatchObject({ tokens: null, usageReports: 1 });
  fetch.mockClear().mockResolvedValueOnce(new Response(null, { status: 500 }));
  await expect(evaluateInsight(['--live'])).rejects.toThrow('本机服务不可用');
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ model: 'other', question: '请更换问题。' }));
  await expect(evaluateInsight(['--live'])).rejects.toThrow('模型缺失或中途变更');
});

it('真实评测基线和同一题集的各组轮次、失败记录与模型用量相符', async () => {
  const { suite, version, cases, repeat, maxRequests } = await evaluateInsight([...live, '--plan']);
  expect(baseline).toMatchObject({ suite, version, hash: 'bc19d5e7168e7d9038ae322760d9b8b3de6eb606a43802d8c946c301d17983da', cases, repeat });
  for (const batch of baseline.batches) {
    expect(batch.attempted).toBe(maxRequests);
    expect(batch.passed).toBe(batch.attempted - batch.misses.length);
    expect(batch.levels.reduce((n, l) => n + l.passed, 0)).toBe(batch.passed);
    expect(batch.tokens.total).toBe(batch.tokens.input + batch.tokens.output);
    for (const item of batch.levels) expect(item.attempted).toBe(cases.filter((c) => c.level === item.level).length * repeat);
  }
});
