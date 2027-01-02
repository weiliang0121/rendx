// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { evaluateAnalysis } from '../../../bench/agent-visualization/analysis';
import { evaluateComposition } from '../../../bench/agent-visualization/composition';
import { evaluateHourly } from '../../../bench/agent-visualization/hourly';
import { evaluatePatterns } from '../../../bench/agent-visualization/patterns';
import { evaluateRelation } from '../../../bench/agent-visualization/relation';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('读表和构成保留中断报告，模型校验失败的请求计入耗时，不计用量', async () => {
  const usage = { input: 8, output: 2, total: 10 };
  const fetch = vi.fn(async () => Response.json({ model: 'mock', usage }));
  vi.stubGlobal('fetch', fetch);
  for (const evaluate of [evaluateAnalysis, evaluateComposition]) {
    expect(await evaluate(['--live', '--repeat', '2'])).toMatchObject({
      model: null,
      interrupted: true,
      attempted: 1,
      passed: 0,
      batches: [{ round: 1, attempted: 1, passed: 0 }],
      misses: [{ round: 1, failure: 'service' }],
      usageReports: 0,
      tokens: null,
      p50Ms: expect.any(Number),
      p95Ms: expect.any(Number),
    });
  }
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('完成一组后中途换模型，只计完整通过的链，保留先前的判分和用量', async () => {
  const replies = [{ plan: { reading: 'swing', field: 0 } }, { plan: { reading: 'overall', field: 0, other: 1 } }, { plan: { reading: 'box', field: 0 } }, { plan: { reading: 'part', field: 0 } }, { question: '请选择日期。' }];
  const fetch = vi.fn(async () => Response.json({ model: replies.length ? 'deepseek-chat' : 'deepseek-flash', usage: { input: 8, output: 2, total: 10 }, ...replies.shift() }));
  vi.stubGlobal('fetch', fetch);
  expect(await evaluateAnalysis(['--live', '--repeat', '2'])).toMatchObject({
    model: 'deepseek-chat',
    interrupted: true,
    attempted: 6,
    passed: 5,
    batches: [{ round: 1, passedChains: 1, attempted: 6, passed: 5 }],
    misses: [{ round: 1, id: 'deviation', failure: 'service' }],
    usageReports: 5,
    tokens: null,
  });
  expect(fetch).toHaveBeenCalledTimes(6);
});

it('散点、小时和时段服务中断时拒绝整批，不继续后续问题', async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', fetch);
  for (const evaluate of [evaluateRelation, evaluateHourly, evaluatePatterns]) {
    await expect(evaluate(['--live', '--repeat', '2'])).rejects.toThrow('本机服务不可用');
  }
  expect(fetch).toHaveBeenCalledTimes(3);
});
