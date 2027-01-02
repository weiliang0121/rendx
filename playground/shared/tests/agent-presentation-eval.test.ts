// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import baseline from '../../../bench/agent-visualization/baselines/presentation-v1.json';
import { evaluatePresentation } from '../../../bench/agent-visualization/presentation';
import * as host from '../../agent/src/presentation';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('按需回答的计划和离线回归不访问模型，数字、单图、双图和澄清分别判分', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluatePresentation(['--live', '--repeat', '3', '--plan']);
  expect(plan).toMatchObject({ suite: 'presentation', version: 1, hash: offline.suites.presentation.hash, repeat: 3, maxRequests: 66 });
  expect(plan).not.toHaveProperty('attempted');
  expect(new Set(plan.cases.map((t) => t.id)).size).toBe(22);
  expect(await evaluatePresentation([])).toMatchObject({
    maxRequests: 0,
    attempted: 22,
    passed: 22,
    levels: [
      { level: 'number', attempted: 7, passed: 7 },
      { level: 'chart', attempted: 6, passed: 6 },
      { level: 'pair', attempted: 3, passed: 3 },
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
    ['--url', 'https://example.org/agent/'],
    ['--url', 'http://localhost/other/'],
  ])
    await expect(evaluatePresentation(['--live', ...args])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('计划正确仍检查宿主输出，漏报并列、反号、擅加图表或标注和副图偏移都会导致失败', async () => {
  const resolve = host.resolvePresentation;
  vi.spyOn(host, 'resolvePresentation').mockImplementation((dataset, input) => {
    const result = resolve(dataset, input);
    if (result.format === 'number') {
      if (result.amount.indices.length === 1) Object.assign(result, { chart: {} });
      else if (!result.amount.signed) result.amount.indices.pop();
      else result.amount.value *= -1;
    } else if (result.format === 'chart') {
      if (!result.focus) result.focus = { series: 0, index: 0 };
      else if (result.focus.span) result.focus.span.to--;
      else Object.assign(result, { brief: {} });
    } else if (result.brief.offset === 1) result.brief.offset = 0;
    else result.brief.companion.series[0].values[0] *= -1;
    return result;
  });
  expect(await evaluatePresentation([])).toMatchObject({
    passed: 6,
    failures: { 'unexpected-chart': 2, evidence: 3, amount: 2, annotation: 3, 'unexpected-companion': 3, companion: 3 },
  });
});

it('按轮次区分多画、少画、字段和解读选错。请求不含原表，报告不含原始问答', async () => {
  const bodies: string[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://localhost:5180/api/rendx-agent/presentation');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    bodies.push(String(init.body));
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['question', 'schema']);
    expect(Object.keys(body.schema).sort()).toEqual(['datasetId', 'fields', 'version']);
    const { datasetId, version } = body.schema;
    const meta = { model: 'mock', usage: { input: 50, output: 10, total: 60 } };
    const plan = (extra: object) => Response.json({ ...meta, plan: { datasetId, version, format: 'chart', label: 'week', series: ['booked'], mark: 'line', reading: 'change', ...extra } });
    switch ((bodies.length - 1) % 22) {
      case 0:
        return plan({});
      case 1:
        return plan({ format: 'number', mark: 'none' });
      case 2:
        return plan({});
      case 3:
        return plan({ format: 'number', mark: 'none', label: 'route', series: ['booked', 'arrived'], reading: 'gap' });
      case 4:
        return plan({ series: ['arrived', 'booked'], reading: 'gap', mark: 'bar' });
      case 5:
        return plan({ format: 'pair', label: 'route', series: ['arrived', 'booked'], reading: 'gap' });
      case 6:
        return plan({ format: 'number', mark: 'none', series: ['arrived'], reading: 'min' });
      case 7:
        return plan({ format: 'number', mark: 'none', label: 'route', reading: 'max' });
      case 8:
        return plan({ value: 1 });
      case 16:
        return plan({});
      case 17:
        return Response.json({ ...meta, message: '无效请求' }, { status: 422 });
      default:
        return Response.json({ ...meta, question: '改看全部路线吗？' });
    }
  });
  const report = await evaluatePresentation(['--live', '--repeat', '2', '--url', 'http://localhost:5180/agent/']);
  expect(bodies).toHaveLength(44);
  expect(bodies.slice(0, 22)).toEqual(bodies.slice(22));
  expect(JSON.stringify(bodies)).not.toMatch(/海棠路|第12周|137/);
  expect(JSON.stringify(report)).not.toMatch(/海棠路|第12周|报名人数|无效请求|改看全部路线/);
  expect(report).toMatchObject({ attempted: 44, passed: 10, failures: { 'too-many-charts': 2, 'too-few-charts': 4, axis: 2, series: 2, reading: 2, mark: 2, 'invalid-plan': 4, 'unnecessary-clarification': 14, 'outside-scope': 2 }, usageReports: 44, tokens: { input: 2200, output: 440, total: 2640 } });
  if (!('misses' in report)) throw new Error('缺少实测报告');
  expect(report.misses).toContainEqual({ round: 2, id: 'trend-and-deltas', failure: 'too-few-charts' });
  expect(report.p95Ms!).toBeGreaterThanOrEqual(report.p50Ms!);
});

it('用量缺失时不估算，模型改变或本地服务出错时停止', async () => {
  const fetch = vi.fn(async () => Response.json({ model: 'mock', question: '可以换个问题吗？' }));
  vi.stubGlobal('fetch', fetch);
  fetch.mockResolvedValueOnce(Response.json({ model: 'mock', question: '换一种比较方式吗？', usage: { input: 6, output: 2, total: 8 } }));
  expect(await evaluatePresentation(['--live'])).toMatchObject({ tokens: null, usageReports: 1 });
  fetch.mockClear().mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(evaluatePresentation(['--live'])).rejects.toThrow('本机服务不可用');
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ model: 'other', question: '换一种比较方式吗？' }));
  await expect(evaluatePresentation(['--live'])).rejects.toThrow('模型缺失或中途变更');
});

it('只汇总完整批次，按题型回算实测基线和错题数', async () => {
  const { suite, version, cases } = await evaluatePresentation(['--plan']);
  expect(baseline).toMatchObject({ suite, version, hash: 'eba26813e1ed4611519120505ace244d1160a79c1e7aa425b896260ed1045d44', cases });
  for (const batch of baseline.batches) {
    expect(batch.attempted).toBe(batch.repeat * cases.length);
    expect(batch.passed).toBe(batch.attempted - batch.misses.length);
    expect(batch.tokens.total).toBe(batch.tokens.input + batch.tokens.output);
    expect(batch.usageReports).toBe(batch.attempted);
    for (const group of batch.levels) {
      const ids = cases.filter((item) => item.level === group.level).map((item) => item.id);
      expect(group.attempted).toBe(ids.length * batch.repeat);
      expect(group.passed).toBe(group.attempted - batch.misses.filter((item) => ids.includes(item.id)).length);
    }
    for (const [cause, count] of Object.entries(batch.failures)) expect(batch.misses.filter((item) => item.failure === cause)).toHaveLength(count);
  }
  for (const row of baseline.incomplete) expect(row).not.toHaveProperty('passed');
});
