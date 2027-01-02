// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import { evaluateRelation } from '../../../bench/agent-visualization/relation';
import * as host from '../../agent/src/relation';
import * as figure from '../../agent/src/relation-figure';

import type { RelationPlan } from '../../agent/src/relation-transport';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('固定三张表、四组对话和判分指纹，计划和离线复算都不访问模型', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateRelation(['--plan', '--live', '--repeat', '3']);
  expect(plan).toMatchObject({ suite: 'relation', version: 1, hash: offline.suites.relation.hash, chains: 4, maxRequests: 45 });
  expect(new Set(plan.cases).size).toBe(15);
  expect(plan).not.toHaveProperty('attempted');
  expect(await evaluateRelation(['--repeat', '2'])).toMatchObject({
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
  await expect(evaluateRelation(['--live', '--url', 'https://example.org/agent/'])).rejects.toThrow();
  await expect(evaluateRelation(['--live', '--repeat', '6'])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

const sites = { x: 'f3', y: 'f4', group: 'f2', reading: 'groups' };
const replies = [{ plan: { x: 'f3', y: 'f4', reading: 'overall' } }, { plan: sites }, { plan: { ...sites, reading: 'deviation' } }, { plan: { ...sites, x: 'f4', y: 'f3', reading: 'deviation' } }, { question: '无法判断因果。' }, { plan: { ...sites, x: 'f5' } }, { plan: { x: 'f5', y: 'f4', reading: 'deviation' } }, { question: '不支持筛选。' }, { plan: { x: 'f2', y: 'f4', reading: 'overall' } }, { plan: { x: 'f4', y: 'f2', reading: 'overall' } }, { plan: { x: 'f4', y: 'f2', reading: 'deviation' } }, { question: '缺少类别字段。' }, { plan: { x: 'f2', y: 'f3', reading: 'overall' } }, { plan: { x: 'f2', y: 'f3', reading: 'deviation' } }, { question: '无法预测。' }];
function mockService(overrides: Record<number, object | null> = {}) {
  const contexts: RelationPlan[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://127.0.0.1:5174/api/rendx-agent/relation');
    expect(init).toMatchObject({ redirect: 'error', method: 'POST', headers: { origin: url.origin } });
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['context', 'question', 'schema']);
    expect(Object.keys(body.schema)).toEqual(['fields']);
    for (const field of body.schema.fields) expect(Object.keys(field).sort()).toEqual(['id', 'name', 'type']);
    expect(JSON.stringify(body)).not.toMatch(/西库|W06|06-09|49509/);
    const i = contexts.length;
    contexts.push(body.context);
    const reply = i in overrides ? overrides[i] : replies[i];
    return reply === null ? Response.json({ model: 'mock' }, { status: 422 }) : Response.json({ model: 'mock', usage: { input: 10, output: 3, total: 13 }, ...reply });
  });
  return contexts;
}

it('换轴后仍基于实际分组，换表重置，报告不写入问题或原始观测', async () => {
  const contexts = mockService();
  const report = await evaluateRelation(['--live']);
  expect(report).toMatchObject({ attempted: 15, passed: 15, misses: [], model: 'mock', usageReports: 15, tokens: { input: 150, output: 45, total: 195 }, p95Ms: expect.any(Number) });
  expect(contexts[4]).toEqual(replies[3].plan);
  expect(contexts[5]).toEqual(sites);
  expect(contexts[8]).toEqual({ x: 'f2', y: 'f3', reading: 'overall' });
  expect(contexts[12]).toEqual(contexts[8]);
  expect(JSON.stringify(report)).not.toMatch(/焦距|订单|气温|06-09|站点|西库|原因|无法/);
});

it('字段与分组错误会延续到下一问，区别于意图、澄清及无效计划', async () => {
  const contexts = mockService({
    0: { plan: { x: 'f4', y: 'f3', reading: 'overall' } },
    2: { plan: { x: 'f3', y: 'f4', reading: 'deviation' } },
    4: { question: '要换轴吗？' },
    6: { plan: { x: 'f5', y: 'f4', reading: 'overall' } },
    10: null,
    14: { plan: sites },
  });
  expect(await evaluateRelation(['--live'])).toMatchObject({
    usageReports: 14,
    tokens: null,
    misses: [
      { id: 'pooled', failure: 'axes' },
      { id: 'split', failure: 'context' },
      { id: 'within', failure: 'group' },
      { id: 'swap-sites', failure: 'context' },
      { id: 'cause', failure: 'reason' },
      { id: 'global-gap', failure: 'reading' },
      { id: 'filter', failure: 'context' },
      { id: 'week-gap', failure: 'invalid-plan' },
      { id: 'missing-group', failure: 'context' },
      { id: 'predict', failure: 'invalid-plan' },
    ],
  });
  expect(contexts[1].x).toEqual('f4');
  expect(contexts[3].group).toBeUndefined();
});

it('独立预期可检出相关系数、组名、拟合值以及缺测后行号漂移', async () => {
  const resolve = host.resolveRelation;
  vi.spyOn(host, 'resolveRelation').mockImplementation((...args) => {
    const answer = resolve(...args);
    const { stats, plot, plan } = answer;
    if (plan.x === 'f5' && plan.group) stats.groups[1].name = '其他';
    if (plot.focus?.id === 23) plot.focus.expected = 0;
    if (plot.points.length === 5) plot.points[2].id = 3;
    if (plot.points.length === 12 && plan.x === 'f2') stats.overall.r = -1;
    return answer;
  });
  expect(await evaluateRelation([])).toMatchObject({
    misses: [
      { id: 'within', failure: 'focus' },
      { id: 'swap-sites', failure: 'focus' },
      { id: 'openings', failure: 'groups' },
      { id: 'income', failure: 'correlation' },
      { id: 'nonlinear', failure: 'records' },
      { id: 'missing-row', failure: 'records' },
    ],
  });
});

it('SVG 判分核对拟合线方向、选中标记和偏离线末端', async () => {
  const render = figure.relationFigure;
  vi.spyOn(figure, 'relationFigure').mockImplementation((plot, ...args) => {
    const svg = render(plot, ...args);
    if (plot.focus?.id === 23) return svg.replace(/(data-deviation="23"[^>]* y2=")([^"]+)/, (_, prefix, y) => prefix + (Number(y) + 1));
    if (plot.focus?.id === 4) return svg.replace('data-focus="4"', 'data-focus="3"');
    if (plot.points.length === 12) return svg.replace(/(data-fit="overall"[^>]* y2=")([^"]+)/, '$1' + '999');
    return svg;
  });
  expect(await evaluateRelation([])).toMatchObject({
    misses: [
      { id: 'within', failure: 'figure-deviation' },
      { id: 'swap-sites', failure: 'figure-deviation' },
      { id: 'income', failure: 'figure-fits' },
      { id: 'swap-pay', failure: 'figure-fits' },
      { id: 'week-gap', failure: 'figure-fits' },
      { id: 'missing-row', failure: 'figure-focus' },
    ],
  });
});
