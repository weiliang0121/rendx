// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import { evaluatePatterns } from '../../../bench/agent-visualization/patterns';
import * as host from '../../agent/src/hourly-answer';
import * as figure from '../../agent/src/pattern-figure';

import type { HourlyContext } from '../../agent/src/hourly-transport';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('五组十四轮有独立指纹，计划和离线重复均不发送请求', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluatePatterns(['--plan', '--live', '--repeat', '3']);
  expect(plan).toMatchObject({ suite: 'patterns', version: 1, dataVersion: '1', hash: offline.suites.patterns.hash, chains: 5, maxRequests: 42 });
  expect(plan).not.toHaveProperty('attempted');
  expect(new Set(plan.cases).size).toBe(14);
  expect(await evaluatePatterns(['--repeat', '2'])).toMatchObject({ attempted: 28, passed: 28, maxRequests: 0, misses: [], tokens: null, p50Ms: null, p95Ms: null });
  await expect(evaluatePatterns(['--live', '--url', 'https://example.org/agent/'])).rejects.toThrow();
  await expect(evaluatePatterns(['--live', '--repeat', '6'])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

const replies = [{ plan: { intent: 'patterns' } }, { plan: { intent: 'isolated', hour: 18, mark: 'bar' } }, { plan: { intent: 'evidence' } }, { plan: { intent: 'isolated', hour: 18, mark: 'area' } }, { plan: { intent: 'isolated', hour: 18 } }, { plan: { intent: 'recurring', hour: 18, mark: 'area' } }, { plan: { intent: 'sustained', hour: 18, mark: 'line' } }, { question: '单看温度记录无法判断原因。' }, { plan: { intent: 'recurring', hour: 13, mark: 'bar' } }, { plan: { intent: 'recurring', hour: 13, mark: 'line' } }, { plan: { intent: 'sustained', hour: 13, mark: 'bar' } }, { plan: { intent: 'recurring', hour: 9 } }, { plan: { intent: 'isolated' } }, { question: '跨日重复至少需要 3 天的记录。请先在页面选择全部日期。' }];

function mockService(overrides: Record<number, object | null> = {}) {
  const contexts: HourlyContext[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://127.0.0.1:5174/api/rendx-agent/hourly');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['context', 'question']);
    expect(Object.keys(body.context).every((key) => ['day', 'intent', 'hour', 'other', 'mark'].includes(key))).toBe(true);
    const index = contexts.length;
    contexts.push(body.context);
    const response = index in overrides ? overrides[index] : replies[index];
    return response === null ? Response.json({ model: 'mock' }, { status: 422 }) : Response.json({ model: 'mock', usage: { input: 10, output: 2, total: 12 }, ...response });
  });
  return contexts;
}

it('换图和追问原始记录都沿用实际焦点，各组从对应日期概览开始，报告省略问题和读数', async () => {
  const contexts = mockService();
  const report = await evaluatePatterns(['--live']);
  expect(report).toMatchObject({ attempted: 14, passed: 14, misses: [], model: 'mock', usageReports: 14, tokens: { input: 140, output: 28, total: 168 }, p50Ms: expect.any(Number), p95Ms: expect.any(Number) });
  expect(JSON.stringify(report)).not.toMatch(/冷库|温度|原始|孤立|测温/);
  const isolated = { day: 'all', intent: 'isolated', hour: 18, mark: 'bar' };
  expect(contexts.slice(1, 4)).toEqual([{ ...isolated, mark: 'line' }, isolated, isolated]);
  expect(contexts[4]).toEqual({ day: 'all', intent: 'overview', hour: 14, other: 9 });
  expect(contexts[6]).toEqual({ day: 'all', intent: 'recurring', hour: 18, mark: 'area' });
  expect(contexts[10]).toEqual({ day: 'all', intent: 'recurring', hour: 13, mark: 'line' });
  expect(contexts.slice(12)).toEqual([
    { day: '2026-06-02', intent: 'overview', hour: 15, other: 10 },
    { day: '2026-06-02', intent: 'isolated', hour: 4, mark: 'line' },
  ]);
});

it('错误图型与小时传给下一轮，归因区分上文、目标、意图、非法计划和错误澄清', async () => {
  const contexts = mockService({
    1: { plan: { intent: 'isolated', hour: 18, mark: 'area' } },
    4: { plan: { intent: 'isolated', hour: 4 } },
    7: { question: '您要看哪个小时？' },
    10: { plan: { intent: 'recurring', hour: 13, mark: 'bar' } },
    11: null,
    13: { question: '想看全天吗？' },
  });
  const report = await evaluatePatterns(['--live']);
  expect(contexts[2].mark).toBe('area');
  expect(contexts[5].hour).toBe(4);
  expect(report).toMatchObject({
    tokens: null,
    usageReports: 13,
    misses: [
      { id: 'bar', failure: 'mark' },
      { id: 'basis', failure: 'context' },
      { id: 'area', failure: 'context' },
      { id: 'spikes', failure: 'target' },
      { id: 'repeat-18', failure: 'context' },
      { id: 'cause', failure: 'reason' },
      { id: 'run-13', failure: 'intent' },
      { id: 'none-09', failure: 'invalid-plan' },
      { id: 'need-days', failure: 'reason' },
    ],
  });
});

it('核对原始序列、证据状态、界限和全部区间，包含非首段', async () => {
  const answer = host.answerHourly;
  vi.spyOn(host, 'answerHourly').mockImplementation((...args) => {
    const result = answer(...args);
    if (result.evidence) result.evidence = false;
    const traces = result.pattern?.traces;
    if (!traces) return result;
    if (result.plan.intent === 'sustained') traces[8].span.end++;
    if (result.plan.intent === 'recurring' && result.plan.hour === 18) traces[1].plot.values[0]++;
    if (result.plan.intent === 'recurring' && result.plan.hour === 13) traces[2].plot.boundary++;
    if (result.plan.hour === 4) result.headline = '';
    return result;
  });
  expect(await evaluatePatterns([])).toMatchObject({
    misses: [
      { id: 'basis', failure: 'evidence' },
      { id: 'repeat-18', failure: 'records' },
      { id: 'run-18', failure: 'window' },
      { id: 'repeat-13', failure: 'boundary' },
      { id: 'line', failure: 'boundary' },
      { id: 'run-13', failure: 'window' },
      { id: 'single', failure: 'readout' },
    ],
  });
});

it('每次都交叉检查三种明细图，能发现区间错位、读数错误、点位偏移和基准线错误', async () => {
  const render = figure.patternFigure;
  vi.spyOn(figure, 'patternFigure').mockImplementation((plot, mark, ...args) => {
    const svg = render(plot, mark, ...args);
    if (mark === 'bar' && plot.boundary === 4.09) return svg.replace(/data-pattern-end="\d+"/, 'data-pattern-end="99"');
    if (mark === 'area' && plot.boundary === 4.3) return svg.replace(/data-reading="[^"]+"/, 'data-reading="0"');
    if (mark === 'line' && plot.boundary === 4.29) return svg.replace(/cy="[^"]+"/, 'cy="0"');
    if (mark === 'area' && plot.boundary === 3.3975) return svg.replace('data-boundary="3.3975"', 'data-boundary="3.40"');
    return svg;
  });
  expect(await evaluatePatterns([])).toMatchObject({
    misses: [
      { id: 'repeat-18', failure: 'line-figure-position' },
      { id: 'run-18', failure: 'bar-figure-window' },
      { id: 'run-13', failure: 'area-figure-reading' },
      { id: 'single', failure: 'area-figure-boundary' },
    ],
  });
});
