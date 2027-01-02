// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import baseline from '../../../bench/agent-visualization/baselines/brief-v1.json';
import { evaluateBrief } from '../../../bench/agent-visualization/brief';
import * as brief from '../../agent/src/brief';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const twice = ['--live', '--repeat', '2'];

it('计划与离线回归均不访问服务，按独立答案核对两图和关键数字', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateBrief([...twice, '--plan']);
  expect(plan).toMatchObject({ suite: 'brief', version: 1, hash: offline.suites.brief.hash, repeat: 2, maxRequests: 28 });
  expect(plan).not.toHaveProperty('attempted');
  expect(new Set(plan.cases.map(({ id }) => id)).size).toBe(14);
  expect(await evaluateBrief([])).toMatchObject({
    maxRequests: 0,
    attempted: 14,
    passed: 14,
    levels: [
      { level: 'trend', attempted: 4, passed: 4 },
      { level: 'gap', attempted: 3, passed: 3 },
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
    ['--url', 'http://example.org/agent/'],
    ['--url', 'http://localhost/other/'],
  ])
    await expect(evaluateBrief(['--live', ...args])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('即使主图正确，首期补零、差值反号、标注错位或摘要单位丢失也会判错', async () => {
  const resolve = brief.resolveBrief;
  let call = 0;
  vi.spyOn(brief, 'resolveBrief').mockImplementation((dataset, input) => {
    const result = resolve(dataset, input);
    switch (call++) {
      case 0:
        result.companion.labels.unshift(result.primary.view.chart.labels[0]);
        result.companion.series[0].values.unshift(0);
        break;
      case 1:
        result.metrics[2].value++;
        break;
      case 2:
        result.highlights.pop();
        break;
      case 3:
        result.primary.focus.reference.index++;
        break;
      case 4:
        result.metrics[0].unit = '册';
        break;
      case 5:
        result.primary.view.chart.series.reverse();
        break;
      case 6:
        result.companion.series[0].values[0] *= -1;
        break;
    }
    return result;
  });
  expect(await evaluateBrief([])).toMatchObject({ passed: 7, failures: { 'companion-labels': 1, metrics: 1, 'companion-focus': 1, 'primary-focus': 1, 'metric-format': 1, 'primary-values': 1, 'companion-values': 1 } });
});

it('按轮区分选图、阅读角度、列顺序、范围外请求与无效计划，汇总不包含原始问答及原表', async () => {
  const bodies: string[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://localhost:5180/api/rendx-agent/brief');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    bodies.push(String(init.body));
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['question', 'schema']);
    expect(Object.keys(body.schema).sort()).toEqual(['datasetId', 'fields', 'version']);
    const { datasetId, version } = body.schema;
    const meta = { model: 'mock', usage: { input: 100, output: 12, total: 112 } };
    const plan = (extra: object) => Response.json({ ...meta, plan: { datasetId, version, label: 'week', series: ['lent'], mark: 'line', reading: 'change', ...extra } });
    switch ((bodies.length - 1) % 14) {
      case 0:
        return plan({});
      case 1:
        return plan({ series: ['wait'], reading: 'swing' });
      case 2:
        return plan({ reading: 'swing' });
      case 3:
        return plan({ reading: 'streak', metrics: [] });
      case 4:
        return plan({ series: ['lent', 'back'], label: 'stop', reading: 'gap' });
      case 5:
        return plan({ series: ['back', 'lent'], label: 'stop', mark: 'bar', reading: 'gap' });
      case 7:
        return plan({});
      case 8:
        return Response.json({ ...meta, message: '计划非法' }, { status: 422 });
      default:
        return Response.json({ ...meta, question: '改看每周走势吗？' });
    }
  });
  const report = await evaluateBrief([...twice, '--url', 'http://localhost:5180/agent/']);
  expect(bodies).toHaveLength(28);
  expect(bodies.slice(0, 14)).toEqual(bodies.slice(14));
  expect(JSON.stringify(bodies)).not.toMatch(/山茶站|第12周|152/);
  expect(JSON.stringify(report)).not.toMatch(/山茶站|第12周|借出册数|计划非法|改看每周走势/);
  expect(report).toMatchObject({ attempted: 28, passed: 12, failures: { mark: 2, reading: 2, 'invalid-plan': 4, axis: 2, series: 2, 'unnecessary-clarification': 2, 'outside-scope': 2 }, usageReports: 28, tokens: { input: 2800, output: 336, total: 3136 } });
  if (!('misses' in report)) throw new Error('缺少实测报告');
  expect(report.misses).toContainEqual({ round: 2, id: 'reversed', failure: 'unnecessary-clarification' });
  expect(report.p95Ms!).toBeGreaterThanOrEqual(report.p50Ms!);
});

it('不估算缺失的用量，模型变更和服务错误会中止', async () => {
  const fetch = vi.fn(async () => Response.json({ model: 'mock', question: '换一种比较方式吗？' }));
  vi.stubGlobal('fetch', fetch);
  fetch.mockResolvedValueOnce(Response.json({ model: 'mock', question: '选择时间轴吗？', usage: { input: 20, output: 10, total: 30 } }));
  expect(await evaluateBrief(['--live'])).toMatchObject({ tokens: null, usageReports: 1 });
  fetch.mockClear().mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(evaluateBrief(['--live'])).rejects.toThrow('本机服务不可用');
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ model: 'other', question: '可以换轴吗？' }));
  await expect(evaluateBrief(['--live'])).rejects.toThrow('模型缺失或中途变更');
});

it('实测基线与当前题集一致，分组、错题和用量可回算', async () => {
  const { suite, version, cases } = await evaluateBrief(['--plan']);
  expect(baseline).toMatchObject({ suite, version, hash: '6532609624541541aa9fcb66bce837998eb1a58f1a870cd99925b0d8a48d948c', cases });
  for (const batch of baseline.batches) {
    expect(batch.attempted).toBe(batch.repeat * cases.length);
    expect(batch.passed).toBe(batch.attempted - batch.misses.length);
    expect(batch.usageReports).toBe(batch.attempted);
    expect(batch.tokens.total).toBe(batch.tokens.input + batch.tokens.output);
    for (const group of batch.levels) {
      const ids = cases.filter(({ level }) => level === group.level).map(({ id }) => id);
      expect(group.attempted).toBe(ids.length * batch.repeat);
      expect(group.passed).toBe(group.attempted - batch.misses.filter(({ id }) => ids.includes(id)).length);
    }
  }
});
