// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import baseline from '../../../bench/agent-visualization/baselines/binding-v1.json';
import { evaluateBindings } from '../../../bench/agent-visualization/binding';

import type { DatasetSchema } from '../../agent/src/binding';

afterEach(() => vi.unstubAllGlobals());

const live = ['--live', '--repeat', '2'];

it('两次实测使用同一题集和顺序，按难度、失败清单和用量复核分组结果', async () => {
  const { suite, version, cases, order, repeat } = await evaluateBindings([...live, '--plan']);
  expect(baseline).toMatchObject({ suite, version, hash: '39ae7225f5f2685aac56023c4c2cf4732f7189ce5c44712ccd0e99632c80b42c', cases, order, repeat });
  expect(baseline.batches.map((b) => b.clarification)).toEqual(['general', 'binding']);
  for (const batch of baseline.batches) {
    expect(batch.groups.map((g) => g.variant)).toEqual(order[0]);
    for (const group of batch.groups) {
      expect(group.attempted).toBe(cases.length * repeat);
      expect(group.passed).toBe(group.attempted - group.misses.length);
      expect(group.levels.reduce((sum, item) => sum + item.passed, 0)).toBe(group.passed);
      for (const item of group.levels) {
        const ids = cases.filter((c) => c.level === item.level).map((c) => c.id);
        expect(item.attempted).toBe(ids.length * repeat);
        expect(item.passed).toBe(item.attempted - group.misses.filter((miss) => ids.includes(miss.id)).length);
      }
      expect(group.tokens.total).toBe(group.tokens.input + group.tokens.output);
    }
  }
});

it('离线逐题验证两套字段，计划只输出题号、难度、版本与请求上限', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateBindings([...live, '--plan']);
  expect(plan).toMatchObject({
    suite: 'binding',
    version: 1,
    hash: offline.suites.binding.hash,
    order: [
      ['original', 'renamed'],
      ['renamed', 'original'],
    ],
    maxRequests: 48,
  });
  expect(plan.cases).toHaveLength(12);
  expect(plan).not.toHaveProperty('groups');
  const report = await evaluateBindings([]);
  if (!('groups' in report)) throw new Error('缺少离线结果');
  expect(report.maxRequests).toBe(0);
  expect(report.hash).toBe(plan.hash);
  expect(report.groups.map((group) => group.variant)).toEqual(['original', 'renamed']);
  for (const group of report.groups) {
    expect(group).toMatchObject({ attempted: 12, passed: 12, tokens: null, p50Ms: null, p95Ms: null, misses: [] });
    expect(group.levels.map(({ level, passed }) => [level, passed])).toEqual([
      ['basic', 3],
      ['ordered', 2],
      ['boundary', 7],
    ]);
  }
  for (const args of [
    ['--repeat', '0'],
    ['--repeat', '6'],
    ['--url', 'http://example.com/agent/'],
    ['--url', 'http://127.0.0.1:5174/other/'],
  ])
    await expect(evaluateBindings(['--live', ...args])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('模拟真实请求，只有字段 ID 改变。未知 ID、顺序错误、越界绘图和多余追问分别统计', async () => {
  let i = 0;
  const inputs: { schema: DatasetSchema; question: string }[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://127.0.0.1:5174/api/rendx-agent/binding');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    const body = JSON.parse(String(init.body));
    inputs.push(body);
    expect(Object.keys(body).sort()).toEqual(['question', 'schema']);
    const { datasetId, version, fields } = body.schema as DatasetSchema;
    const [day, route, booked, boarded, , wait] = fields.map((f) => f.id);
    const input = day === 'day' ? 150 : 180;
    const metadata = { model: 'mock', usage: { input, output: 11, total: input + 11 } };
    const reply = (label: string, series: string[], mark = 'bar') => Response.json({ ...metadata, plan: { datasetId, version, mark, label, series } });
    switch (i++ % 12) {
      case 0:
        return reply(route, [boarded]);
      case 1:
        return reply(day, [booked], 'area');
      case 2:
        return reply(route, [wait]);
      case 3:
        return reply(day, [booked, boarded], 'line');
      case 4:
        return reply(route, ['unknown']);
      case 5:
        return reply(route, [boarded]);
      default:
        return Response.json({ ...metadata, question: '请补充已筛选好的结果表。' });
    }
  });
  const report = await evaluateBindings(live);
  if (!('groups' in report)) throw new Error('缺少分组结果');
  expect(inputs).toHaveLength(48);
  const names = inputs.slice(0, 12);
  const opaque = inputs.slice(12, 24);
  expect(inputs.slice(24)).toEqual([...opaque, ...names]);
  const strip = ({ schema, question }: (typeof inputs)[number]) => ({ question, schema: { ...schema, fields: schema.fields.map((f) => ({ ...f, id: '' })) } });
  expect(names.map(strip)).toEqual(opaque.map(strip));
  expect(names[0].schema.fields.every(({ id }, index) => id !== opaque[0].schema.fields[index].id)).toBe(true);
  expect(JSON.stringify(inputs)).not.toMatch(/587|北岸|04-17/);
  expect(JSON.stringify(report)).not.toMatch(/预订人数|北岸|请补充|04-17|unknown/);
  expect(report.meanInputDelta).toBe(30);
  for (const [index, group] of report.groups.entries()) {
    expect(group).toMatchObject({ attempted: 24, passed: 18, failures: { series: 2, 'invalid-binding': 2, 'outside-scope': 2 }, usageReports: 24, tokens: { input: index ? 4320 : 3600, output: 264 } });
    expect(group.p50Ms).toBeGreaterThanOrEqual(0);
    expect(group.p95Ms!).toBeGreaterThanOrEqual(group.p50Ms!);
  }
});

it('缺失用量时不推算整组总数，无效工具与服务不可用分别处理', async () => {
  const reply = () => Response.json({ model: 'mock', question: '请提供结果表。', usage: { input: 100, output: 10, total: 110 } });
  const fetch = vi.fn(async () => reply()).mockResolvedValueOnce(Response.json({ model: 'mock', message: '无效参数' }, { status: 422 }));
  vi.stubGlobal('fetch', fetch);
  const report = await evaluateBindings(['--live']);
  if (!('groups' in report)) throw new Error('缺少分组结果');
  expect(report.groups[0]).toMatchObject({ tokens: null, usageReports: 11, failures: { 'invalid-binding': 1, 'unnecessary-clarification': 4 } });
  expect(report.groups[1].tokens?.total).toBe(1320);
  expect(report.meanInputDelta).toBeNull();
  fetch.mockClear().mockResolvedValueOnce(new Response(null, { status: 500 }));
  await expect(evaluateBindings(['--live'])).rejects.toThrow('本机服务不可用');
  expect(fetch).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ model: 'changed', question: '请指定字段。' }));
  await expect(evaluateBindings(['--live'])).rejects.toThrow('模型缺失或中途变更');
});
