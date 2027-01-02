// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import { evaluateComposition } from '../../../bench/agent-visualization/composition';
import * as host from '../../agent/src/composition';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('锁定三张表、四段对话及判分逻辑，预览和离线复算不调用模型', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateComposition(['--plan', '--live', '--repeat', '3']);
  expect(plan).toMatchObject({ suite: 'composition', version: 1, hash: offline.suites.composition.hash, chains: 4, maxRequests: 45 });
  expect(new Set(plan.cases).size).toBe(15);
  expect(plan).not.toHaveProperty('attempted');
  expect(await evaluateComposition(['--repeat', '2'])).toMatchObject({
    attempted: 30,
    passed: 30,
    batches: [
      { round: 1, passed: 15 },
      { round: 2, passed: 15 },
    ],
    misses: [],
    tokens: null,
    p50Ms: null,
  });
  await expect(evaluateComposition(['--live', '--url', 'https://example.org/agent/'])).rejects.toThrow();
  await expect(evaluateComposition(['--live', '--repeat', '6'])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('独立判分能检出其余项合计、百分点、排名和周峰位置错误', async () => {
  const resolve = host.resolveComposition;
  vi.spyOn(host, 'resolveComposition').mockImplementation((...args) => {
    const answer = resolve(...args);
    const { plan, parts, plot } = answer;
    if (plan.reading === 'part' && plan.part === 0) parts[0].othersBefore++;
    if (plan.reading === 'volume') answer.winners = [0];
    if (plan.reading === 'repeat') plot.hits = [7, 14, 21];
    if (plan.reading === 'largest') parts[0].points *= -1;
    return answer;
  });
  expect(await evaluateComposition([])).toMatchObject({
    misses: [
      { id: 'driver', failure: 'values' },
      { id: 'volume', failure: 'ranking' },
      { id: 'weekday', failure: 'weekly-peaks' },
      { id: 'largest', failure: 'shares' },
    ],
  });
});

it('真实模式按上一轮实际突出项追问，记录连带错误和无效计划，服务中断时保留进度', async () => {
  const reply = (body: object) => Response.json({ model: 'deepseek-chat', usage: { input: 10, output: 3, total: 13 }, ...body });
  const pair = { from: 26, to: 27 };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(reply({ plan: { ...pair, reading: 'volume' } }))
    .mockResolvedValueOnce(reply({ plan: { ...pair, reading: 'part', part: 0 } }))
    .mockResolvedValueOnce(reply({ plan: { ...pair, reading: 'volume', rows: [] } }))
    .mockResolvedValueOnce(new Response('服务暂不可用', { status: 503 }));
  vi.stubGlobal('fetch', fetch);
  const report = await evaluateComposition(['--live', '--repeat', '2']);
  expect(report).toMatchObject({
    interrupted: true,
    attempted: 4,
    passed: 0,
    usageReports: 3,
    tokens: null,
    p95Ms: expect.any(Number),
    misses: [
      { id: 'share', failure: 'reading' },
      { id: 'driver', failure: 'context' },
      { id: 'volume', failure: 'invalid-plan' },
      { id: 'refer', failure: 'service' },
    ],
  });
  expect(fetch).toHaveBeenCalledTimes(4);
  const [url, init] = fetch.mock.calls[1];
  expect(url.href).toBe('http://127.0.0.1:5174/api/rendx-agent/composition');
  expect(init).toMatchObject({ redirect: 'error', method: 'POST', headers: { origin: url.origin } });
  expect(JSON.parse(init.body)).toEqual({ context: { ...pair, reading: 'volume', focus: 1 }, schema: { count: 28, fields: expect.arrayContaining(['制冷', '照明']) }, question: expect.any(String) });
  expect(JSON.stringify(report)).not.toMatch(/制冷|其他分项|用电|服务暂不可用/);
});
