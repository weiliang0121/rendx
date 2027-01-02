// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import { evaluateAnalysis } from '../../../bench/agent-visualization/analysis';
import * as host from '../../agent/src/analysis';
import * as protocol from '../../agent/src/analysis-transport';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('锁定四张表和跨图判分，预览和离线复算不请求模型', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateAnalysis(['--live', '--plan', '--repeat', '3']);
  expect(plan).toMatchObject({ suite: 'analysis', version: 1, hash: offline.suites.analysis.hash, chains: 4, maxRequests: 60 });
  expect(new Set(plan.cases).size).toBe(20);
  expect(plan).not.toHaveProperty('attempted');
  const requests = vi.spyOn(protocol, 'analysisRequest');
  expect(await evaluateAnalysis(['--repeat', '2'])).toMatchObject({
    attempted: 40,
    passed: 40,
    misses: [],
    tokens: null,
    p50Ms: null,
    batches: [
      { round: 1, passedChains: 4, passed: 20 },
      { round: 2, passedChains: 4, passed: 20 },
    ],
  });
  // 排名在手动改区间后重算。首尾比较和两次澄清都保留新焦点及区间。
  const contexts = requests.mock.results.map(({ value }) => value.context);
  expect(contexts[16]).toEqual({ reading: 'largest', focus: 1, start: 1, end: 4 });
  expect(contexts.slice(17, 20)).toEqual(Array(3).fill({ reading: 'change', focus: 1, start: 1, end: 4 }));
  await expect(evaluateAnalysis(['--live', '--url', 'https://example.org/agent/'])).rejects.toThrow();
  await expect(evaluateAnalysis(['--live', '--repeat', '6'])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('检出错位、漏行、拟合偏差、分布与构成错误，逐组计分', async () => {
  const resolve = host.resolveAnalysis;
  vi.spyOn(host, 'resolveAnalysis').mockImplementation((...args) => {
    const answer = resolve(...args);
    const { reading } = answer.plan;
    if (answer.kind === 'trend' && reading === 'swing') answer.result.focus.index--;
    if (answer.kind === 'relation' && reading === 'deviation') answer.result.plot.focus!.expected = 25;
    if (answer.kind === 'distribution' && answer.context.start === 1 && answer.context.end === 4) answer.result.median++;
    if (answer.kind === 'composition' && reading === 'loss') answer.result.parts[2].points *= -1;
    if (answer.kind === 'relation' && answer.context.focus === 2) answer.result.plot.points = answer.result.plot.points.slice(1);
    return answer;
  });
  expect(await evaluateAnalysis([])).toMatchObject({
    passed: 15,
    batches: [{ passedChains: 0 }],
    misses: [
      { id: 'swing', failure: 'evidence' },
      { id: 'deviation', failure: 'fit' },
      { id: 'subset', failure: 'median' },
      { id: 'loss', failure: 'shares' },
      { id: 'resume', failure: 'records' },
    ],
  });
});

const reply = (body: object, status = 200) => Response.json({ model: 'deepseek-chat', usage: { input: 10, output: 3, total: 13 }, ...body }, { status });

it('沿用实际焦点，区分图形、上文、字段、读法、无效计划与服务中断', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(reply({ plan: { reading: 'box', field: 2 } }))
    .mockResolvedValueOnce(reply({ plan: { reading: 'overall', field: 0, other: 1 } }))
    .mockResolvedValueOnce(reply({ plan: { reading: 'box', field: 1 } }))
    .mockResolvedValueOnce(reply({ plan: { reading: 'part', field: 0 } }))
    .mockResolvedValueOnce(reply({ question: '请确认是否需要筛选。' }))
    .mockResolvedValueOnce(reply({ plan: { reading: 'overall', field: 0, other: 1 } }))
    .mockResolvedValueOnce(reply({ plan: { reading: 'overall', field: 1, other: 0 } }))
    .mockResolvedValueOnce(reply({ message: '计划不可用' }, 422))
    .mockResolvedValueOnce(new Response('服务不可用', { status: 503 }));
  vi.stubGlobal('fetch', fetch);
  const report = await evaluateAnalysis(['--live', '--repeat', '2']);
  expect(report).toMatchObject({
    interrupted: true,
    attempted: 9,
    passed: 0,
    usageReports: 8,
    tokens: null,
    p95Ms: expect.any(Number),
    misses: [
      { id: 'swing', failure: 'chart' },
      { id: 'pair', failure: 'context' },
      { id: 'box', failure: 'field' },
      { id: 'part', failure: 'context' },
      { id: 'date', failure: 'reason' },
      { id: 'deviation', failure: 'reading' },
      { id: 'swap', failure: 'context' },
      { id: 'median', failure: 'invalid-plan' },
      { id: 'units', failure: 'service' },
    ],
  });
  expect(fetch).toHaveBeenCalledTimes(9);
  const [url, init] = fetch.mock.calls[1];
  expect(url.href).toBe('http://127.0.0.1:5174/api/rendx-agent/analysis');
  expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
  expect(JSON.parse(init.body)).toEqual({ schema: { fields: ['地铁', '公交', '轮渡'], count: 7, composition: true }, context: { reading: 'box', focus: 2, start: 1, end: 5 }, question: expect.any(String) });
  expect(JSON.stringify(report)).not.toMatch(/地铁|周六|筛选|计划不可用|服务不可用|横轴/);
});
