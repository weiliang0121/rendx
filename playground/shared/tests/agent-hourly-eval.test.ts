// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import { evaluateHourly } from '../../../bench/agent-visualization/hourly';
import * as host from '../../agent/src/hourly-answer';
import * as data from '../../agent/src/hourly-data';
import * as figure from '../../agent/src/hourly-figure';

import type { HourlyContext } from '../../agent/src/hourly-transport';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('计划和离线评测不发请求，五条链每轮各重置一次', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateHourly(['--plan', '--live', '--repeat', '2']);
  expect(plan).toMatchObject({ suite: 'hourly', version: 1, dataVersion: '1', hash: offline.suites.hourly.hash, chains: 5, maxRequests: 30 });
  expect(new Set(plan.cases).size).toBe(15);
  expect(plan).not.toHaveProperty('attempted');
  expect(await evaluateHourly(['--repeat', '2'])).toMatchObject({ attempted: 30, passed: 30, maxRequests: 0, misses: [], tokens: null, p50Ms: null, p95Ms: null });
  await expect(evaluateHourly(['--live', '--url', 'https://example.org/agent/'])).rejects.toThrow();
  await expect(evaluateHourly(['--live', '--repeat', '0'])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('从真实回答提取下轮选区，保留比较方向和证据，单日重算，0 时不跨日', async () => {
  const replies = [{ plan: { intent: 'overview' } }, { plan: { intent: 'compare' } }, { plan: { intent: 'evidence' } }, { plan: { intent: 'explain' } }, { plan: { intent: 'spread' } }, { plan: { intent: 'compare', hour: 9, other: 14 } }, { plan: { intent: 'guide' } }, { plan: { intent: 'outliers' } }, { plan: { intent: 'evidence' } }, { question: '无法判断原因，请改看原始读数。' }, { plan: { intent: 'median' } }, { plan: { intent: 'spread' } }, { plan: { intent: 'outliers' } }, { plan: { intent: 'explain', hour: 0 } }, { question: '0 时没有前一小时，想跟哪个小时比较？' }];
  const contexts: HourlyContext[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://localhost:5180/api/rendx-agent/hourly');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['context', 'question']);
    expect(Object.keys(body.context).every((key) => ['day', 'intent', 'hour', 'other'].includes(key))).toBe(true);
    contexts.push(body.context);
    return Response.json({ model: 'mock', usage: { input: 10, output: 2, total: 12 }, ...replies.shift() });
  });
  const report = await evaluateHourly(['--live', '--url', 'http://localhost:5180/agent/']);
  expect(report).toMatchObject({ attempted: 15, passed: 15, misses: [], usageReports: 15, tokens: { input: 150, output: 30, total: 180 } });
  expect(JSON.stringify(report)).not.toMatch(/冷库|离群|读数|原始/);
  expect(contexts).toHaveLength(15);
  const compare = { day: 'all', intent: 'compare', hour: 14, other: 13 };
  expect(contexts.slice(1, 4)).toEqual([{ day: 'all', intent: 'overview', hour: 14, other: 9 }, compare, compare]);
  expect(contexts[6]).toEqual({ day: 'all', intent: 'compare', hour: 9, other: 14 });
  expect(contexts[9]).toEqual({ day: 'all', intent: 'outliers', hour: 18 });
  expect(contexts[10]).toEqual({ day: '2026-06-02', intent: 'overview', hour: 15, other: 10 });
  expect(contexts[14]).toEqual({ day: 'all', intent: 'explain', hour: 0 });
});

it('真实错选区传给追问，下一条独立链重新开始，不把任意反问当作有效澄清', async () => {
  const contexts: HourlyContext[] = [];
  vi.stubGlobal('fetch', async (_: URL, init: RequestInit) => {
    contexts.push(JSON.parse(String(init.body)).context);
    const meta = { model: 'mock' };
    if (contexts.length === 1) return Response.json({ ...meta, plan: { intent: 'median', hour: 7 } });
    if (contexts.length === 2) return Response.json({ ...meta, plan: { intent: 'compare' } });
    if (contexts.length === 5) return Response.json({ ...meta, plan: { intent: 'spread' } });
    if (contexts.length === 6) return Response.json({ ...meta, plan: { intent: 'compare', hour: 14, other: 9 } });
    if (contexts.length === 8) return Response.json({ ...meta, plan: { intent: 'outliers' } });
    if (contexts.length === 11) return Response.json(meta, { status: 422 });
    if (contexts.length === 12) return Response.json({ ...meta, plan: { intent: 'spread', iqr: 3 } });
    if (contexts.length === 14) return Response.json({ ...meta, plan: { intent: 'explain', hour: 0 } });
    return Response.json({ ...meta, question: '随便看看？' });
  });
  const report = await evaluateHourly(['--live']);
  if (!('misses' in report)) throw new Error('缺少逐轮报告');
  expect(contexts[1]).toEqual({ day: 'all', intent: 'median', hour: 7 });
  expect(contexts[2]).toEqual({ day: 'all', intent: 'compare', hour: 7, other: 6 });
  expect(contexts[4]).toEqual({ day: 'all', intent: 'overview', hour: 14, other: 9 });
  expect(report.tokens).toBeNull();
  expect(report.misses).toEqual(
    expect.arrayContaining([
      { round: 1, id: 'overview', failure: 'intent' },
      { round: 1, id: 'previous', failure: 'context' },
      { round: 1, id: 'pair', failure: 'target' },
      { round: 1, id: 'cause', failure: 'reason' },
      { round: 1, id: 'day-median', failure: 'invalid-plan' },
      { round: 1, id: 'day-spread', failure: 'invalid-plan' },
      { round: 1, id: 'no-previous', failure: 'reason' },
    ]),
  );
  expect(report.misses.some(({ id }) => id === 'spread')).toBe(false);
});

it('核对宿主读数、原始离群记录和证据状态，即使意图正确也不能跳过', async () => {
  const answer = host.answerHourly;
  vi.spyOn(host, 'answerHourly').mockImplementation((...args) => {
    const result = answer(...args);
    if (result.evidence) result.evidence = false;
    if (result.plan.intent === 'spread') result.headline = '读数错误';
    return result;
  });
  const boxes = data.hourlyBoxes;
  vi.spyOn(data, 'hourlyBoxes').mockImplementation((rows) => {
    const result = boxes(rows);
    if (rows.length === 288) {
      const box = result[4];
      const wrong = { ...box.unusual[0], time: '04:16' };
      box.rows = box.rows.map((row) => (row === box.unusual[0] ? wrong : row));
      box.unusual = [wrong];
    }
    return result;
  });
  expect(await evaluateHourly([])).toMatchObject({
    misses: [
      { id: 'basis', failure: 'evidence' },
      { id: 'spread', failure: 'readout' },
      { id: 'timestamps', failure: 'evidence' },
      { id: 'day-median', failure: 'timestamps' },
      { id: 'day-spread', failure: 'readout' },
      { id: 'day-outliers', failure: 'timestamps' },
    ],
  });
});

it('图中离群点、引线终点、目标小时和标签文字分别校验', async () => {
  const render = figure.hourlyFigure;
  vi.spyOn(figure, 'hourlyFigure').mockImplementation((...args) => {
    const svg = render(...args);
    switch (args[1].intent) {
      case 'outliers':
        return svg.replace('<circle cx="', '<circle cx="-');
      case 'explain':
        return svg.replace(/(data-annotation="explain"[^]*?)V[\d.]+H/, '$1V0H');
      case 'median':
        return svg.replace('data-target="15"', 'data-target="14"');
      case 'guide':
        return svg.replaceAll('中位数 3.89', '中位数 3.88');
      default:
        return svg;
    }
  });
  expect(await evaluateHourly([])).toMatchObject({
    misses: [
      { id: 'here', failure: 'annotation-position' },
      { id: 'guide', failure: 'annotation-text' },
      { id: 'outliers', failure: 'outlier-position' },
      { id: 'timestamps', failure: 'outlier-position' },
      { id: 'day-median', failure: 'annotation-target' },
      { id: 'day-outliers', failure: 'outlier-position' },
      { id: 'midnight', failure: 'annotation-position' },
    ],
  });
});
