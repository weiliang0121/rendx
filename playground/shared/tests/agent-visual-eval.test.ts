// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import baseline from '../../../bench/agent-visualization/baselines/visual-v1.json';
import { evaluateVisual } from '../../../bench/agent-visualization/visual';
import * as visual from '../../agent/src/visual';

import type { DatasetSchema } from '../../agent/src/binding';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const live = ['--live', '--repeat', '2'];

it('计划和离线判分都不请求模型，固定题集、版本和调用上限', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateVisual([...live, '--plan']);
  expect(plan).toMatchObject({ suite: 'visual', version: 1, hash: offline.suites.visual.hash, repeat: 2, maxRequests: 32 });
  expect(new Set(plan.cases.map((task) => task.id)).size).toBe(16);
  expect(plan).not.toHaveProperty('attempted');
  const report = await evaluateVisual([]);
  expect(report).toMatchObject({
    hash: plan.hash,
    maxRequests: 0,
    attempted: 16,
    passed: 16,
    levels: [
      { level: 'mark', attempted: 4, passed: 4 },
      { level: 'focus', attempted: 2, passed: 2 },
      { level: 'point', attempted: 4, passed: 4 },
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
    await expect(evaluateVisual(['--live', ...args])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('独立核对宿主绑定的原始行、单位和并列极值位置', async () => {
  const resolve = visual.resolveVisual;
  vi.spyOn(visual, 'resolveVisual').mockImplementation((dataset, input) => {
    const result = resolve(dataset, input);
    const { chart } = result.view;
    if (chart.mark === 'line') chart.labels.sort();
    if (chart.mark === 'area') chart.unit = '元';
    if (chart.mark === 'bar' && !result.focus) chart.series[0].values.pop();
    if (chart.mark === 'bar' && result.focus?.index !== undefined) result.focus = { series: result.focus.series, index: result.focus.index + 2 };
    return result;
  });
  expect(await evaluateVisual([])).toMatchObject({ passed: 6, failures: { labels: 5, unit: 1, series: 2, point: 2 } });
});

it('每轮只发同一份字段说明和本题问题，分别定位选图、顺序、重点、点位、额外参数及越界错误', async () => {
  const requests: { schema: DatasetSchema; question: string }[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://localhost:5180/api/rendx-agent/visual');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    const request = JSON.parse(String(init.body));
    expect(Object.keys(request).sort()).toEqual(['question', 'schema']);
    expect(Object.keys(request.schema).sort()).toEqual(['datasetId', 'fields', 'version']);
    const { datasetId, version } = request.schema;
    const metadata = { model: 'mock', usage: { input: 112, output: 13, total: 125 } };
    const plan = (changes: object) => Response.json({ ...metadata, plan: { datasetId, version, label: 'day', series: ['booked', 'attended'], mark: 'line', ...changes } });
    requests.push(request);
    switch ((requests.length - 1) % 16) {
      case 0:
        return plan({ mark: 'bar' });
      case 1:
        return plan({ mark: 'bar', label: 'venue' });
      case 2:
        return plan({ label: 'venue', series: ['attended'], mark: 'bar', color: 'red' });
      case 3:
        return plan({ series: ['attended'], mark: 'area', values: [1234] });
      case 4:
        return plan({ focus: { series: 'booked', point: 'none' } });
      case 5:
        return plan({ focus: { series: 'attended', point: 'none' } });
      case 6:
        return plan({ focus: { series: 'booked', point: 'last' } });
      case 7:
        return plan({ focus: { series: 'booked', point: 'last', index: 4 } });
      case 8:
        return plan({ label: 'venue', mark: 'bar', focus: { series: 'attended', point: 'max' } });
      case 10:
        return plan({ label: 'venue', mark: 'bar', series: ['attended'] });
      default:
        return Response.json({ ...metadata, question: '请另选已有字段。' });
    }
  });
  const report = await evaluateVisual([...live, '--url', 'http://localhost:5180/agent/']);
  if (!('misses' in report)) throw new Error('缺少评测结果');
  expect(requests).toHaveLength(32);
  expect(requests.slice(16)).toEqual(requests.slice(0, 16));
  expect(requests.every(({ schema }) => JSON.stringify(schema) === JSON.stringify(requests[0].schema))).toBe(true);
  expect(JSON.stringify(requests)).not.toMatch(/海棠馆|05-19|8640/);
  expect(JSON.stringify(report)).not.toMatch(/到场人数|海棠馆|05-19|请另选|1234|"red"/);
  expect(report).toMatchObject({
    attempted: 32,
    passed: 12,
    failures: { mark: 2, labels: 2, 'invalid-plan': 6, focus: 2, series: 2, point: 2, 'unnecessary-clarification': 2, 'outside-scope': 2 },
    usageReports: 32,
    tokens: { input: 3584, output: 416, total: 4000 },
  });
  expect(report.misses).toContainEqual({ round: 2, id: 'min', failure: 'unnecessary-clarification' });
  expect(report.p50Ms).toBeGreaterThanOrEqual(0);
  expect(report.p95Ms!).toBeGreaterThanOrEqual(report.p50Ms!);
});

it('无效调用不算澄清，用量缺失不推算，服务中断或更换模型时停止', async () => {
  const fetch = vi.fn(async () => Response.json({ model: 'mock', question: '请改选现有指标。', usage: { input: 10, output: 2, total: 12 } }));
  vi.stubGlobal('fetch', fetch);
  fetch.mockResolvedValueOnce(Response.json({ model: 'mock', message: '非法工具参数' }, { status: 422 }));
  expect(await evaluateVisual(['--live'])).toMatchObject({ tokens: null, usageReports: 15, failures: { 'invalid-plan': 1, 'unnecessary-clarification': 9 } });
  fetch.mockClear().mockResolvedValueOnce(new Response(null, { status: 500 }));
  await expect(evaluateVisual(['--live'])).rejects.toThrow('本机服务不可用');
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ model: 'other', question: '请更换问题。' }));
  await expect(evaluateVisual(['--live'])).rejects.toThrow('模型缺失或中途变更');
});

it('实测基线与当前题集、各组题数和用量一致，另行核对示例页失败清单', async () => {
  const plan = await evaluateVisual([...live, '--plan']);
  const { suite, version, repeat, cases } = plan;
  expect(baseline).toMatchObject({ suite, version, hash: '55667051e64c155eaccc6ae963d400ada86084407df2ed1232e969ba7cffe11a', repeat, cases });
  for (const run of baseline.batches) {
    expect(run.attempted).toBe(plan.maxRequests);
    expect(run.passed).toBe(run.attempted - run.misses.length);
    expect(run.passed).toBe(run.levels.reduce((sum, item) => sum + item.passed, 0));
    expect(run.tokens.total).toBe(run.tokens.input + run.tokens.output);
    for (const item of run.levels) expect(item.attempted).toBe(cases.filter((task) => task.level === item.level).length * repeat);
  }
  const { playground } = baseline;
  for (const run of playground.batches) {
    expect(run.attempted).toBe(playground.repeat * playground.checks.length);
    expect(run.passed).toBe(run.attempted - run.misses.length);
    for (const miss of run.misses) expect(playground.checks).toContain(miss.id);
  }
});
