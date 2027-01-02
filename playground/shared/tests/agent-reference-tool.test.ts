// @vitest-environment node
import { expect, it, vi } from 'vitest';

import { modelMessages, readRequest } from '../../agent/server/intent';
import { runTurn } from '../../agent/server/repair';
import { calculationAnswer } from '../../agent/src/calculation';
import { ChartActionError, orderChart } from '../../agent/src/protocol';
import { ReferenceError as DataReferenceError, decodeReferences, encodeReferences, referenceCatalog } from '../../agent/src/references';
import { resolveTransform } from '../../agent/src/transform';

import type { ChatEvent, ChatRequest, ModelTool, View } from '../../agent/src/protocol';

const view: View = {
  source: 'custom',
  chart: {
    title: '染料库存',
    unit: '克',
    mark: 'line',
    labels: ['靛蓝', '靓蓝', '蓝灰', 'L000001'],
    series: [
      { name: '余量', values: [1789.125, 4, 63, 15] },
      { name: 'S000123', values: [1, 2, 3, 4] },
    ],
  },
  selection: ['L000001', '靛蓝', '靓蓝'],
};
const request: ChatRequest = { view, messages: [{ role: 'user', content: '按选区汇总，画柱状图' }], transform: true, references: true, skill: false };
const plan = {
  scope: 'selection',
  mark: 'bar',
  title: 'S000123',
  series: ['余量'],
  labels: ['靛蓝', '靓蓝', 'L000001'],
  filter: { series: '余量', op: 'gte', value: 4 },
  groups: [
    { name: 'L000001', labels: ['靛蓝', '靓蓝'] },
    { name: '剩余', labels: ['L000001'] },
  ],
  aggregate: 'sum',
  sort: { series: '余量', order: 'asc' },
};

async function turn(args: unknown, input = request) {
  const events: ChatEvent[] = [];
  const tool: ModelTool = { name: input.transform ? 'transform_chart' : 'calculate_chart', arguments: JSON.stringify(args) };
  const generate = vi.fn<Parameters<typeof runTurn>[1]['generate']>(async () => ({ tool, args }));
  await runTurn(input, { model: 'test', signal: new AbortController().signal, generate }, (event) => events.push(event));
  expect(generate).toHaveBeenCalledOnce();
  return { events, options: generate.mock.calls[0][0] };
}

it('只映射引用，保留组名、标题、阈值和原数据，重名外观的分类可以分别定位', () => {
  const original = structuredClone({ view, plan });
  const catalog = referenceCatalog(view);
  const [first, second, , last] = Object.keys(catalog.labels);
  const [series] = Object.keys(catalog.series);
  const args = encodeReferences('transform_chart', plan, view);
  expect(args).toEqual({
    ...plan,
    datasetId: catalog.datasetId,
    series: [series],
    labels: [first, second, last],
    filter: { ...plan.filter, series },
    groups: [
      { name: 'L000001', labels: [first, second] },
      { name: '剩余', labels: [last] },
    ],
    sort: { ...plan.sort, series },
  });
  expect(decodeReferences('transform_chart', args, view)).toEqual(plan);
  expect(resolveTransform(args, view, true)).toEqual(resolveTransform(plan, view));
  expect(resolveTransform(args, view, true).view.chart).toMatchObject({ title: 'S000123', labels: ['剩余', 'L000001'], series: [{ name: '余量', values: [15, 1793.125] }] });
  expect({ view, plan }).toEqual(original);
});

it('拒绝过期或错域 ID，不把 ID 当原文，不移除额外字段', () => {
  const args = encodeReferences('transform_chart', plan, view);
  const { labels, series } = referenceCatalog(view);
  const [first, , , last] = Object.keys(labels);
  for (const change of [{ datasetId: undefined }, { labels: [first, '靛蓝'] }, { labels: [Object.keys(series)[0]] }, { series: [last] }, { groups: plan.groups }, { filter: plan.filter }, { sort: plan.sort }]) {
    expect(() => resolveTransform({ ...args, ...change }, view, true)).toThrow(DataReferenceError);
  }
  for (const chart of [
    { ...view.chart, unit: '斤' },
    { ...view.chart, labels: [...view.chart.labels].reverse() },
    { ...view.chart, series: [{ name: '余量', values: [1, 2, 3, 4] }] },
  ]) {
    expect(() => resolveTransform(args, { ...view, chart }, true)).toThrow(DataReferenceError);
  }
  expect(() => resolveTransform({ ...args, values: [1] }, view, true)).toThrow(ChartActionError);
  expect(() => resolveTransform(args, view)).toThrow(ChartActionError);
  expect(() => resolveTransform({ scope: 'visible', labels: ['靛蓝'] }, view, true)).toThrow(DataReferenceError);
});

it('变换上文只传字典和选区，模型可见的可选数据集与执行快照一致', async () => {
  const original = structuredClone(request);
  const args = encodeReferences('transform_chart', plan, view);
  const { options, events } = await turn(args);
  const system = options.messages[0].content;
  expect(system).toContain(String(args.datasetId));
  expect(system).toContain('靛蓝');
  expect(system).not.toContain('1789.125');
  expect(system).not.toContain('"values":');
  expect(options.tools[0]).toMatchObject({ function: { parameters: { required: expect.arrayContaining(['datasetId']), properties: { datasetId: { enum: [args.datasetId] } } } } });
  expect(events).toMatchObject([{ type: 'trace', trace: { transform: true, references: true } }, { type: 'chart', ...resolveTransform(plan, view) }, { type: 'done' }]);
  expect(request).toEqual(original);
});

it('计算时主副图分别使用自己的数据集，按正确系列和标签输出原名', async () => {
  const linked: View = { source: 'daily', chart: orderChart('daily', ['周一', '周二'], 'line'), detail: { type: 'linked', focus: 'related' }, selection: ['周二'] };
  const query = { scope: 'visible', panel: 'related', operation: 'difference', series: 'App', from: '周一', to: '周二' };
  const args = encodeReferences('calculate_chart', query, linked);
  const main = referenceCatalog(linked);
  const related = referenceCatalog(linked, true, true);
  expect(args.datasetId).toBe(related.datasetId);
  expect(args.datasetId).not.toBe(main.datasetId);
  const input: ChatRequest = { ...request, view: linked, transform: undefined, calculate: true, messages: [{ role: 'user', content: '副图 App 周二减去周一是多少？' }] };
  const { options, events } = await turn(args, input);
  expect(options.messages[0].content).toContain(related.datasetId);
  const label = { pattern: '^L[0-9]{6,}$', description: expect.stringContaining('分类 ID') };
  const series = { pattern: '^S[0-9]{6,}$', description: expect.stringContaining('系列 ID') };
  expect(options.tools[0]).toMatchObject({ function: { parameters: { properties: { label, from: label, to: label, series, other: series } } } });
  expect(events).toMatchObject([{ type: 'trace', trace: { calculate: true, references: true } }, { type: 'text', text: 'App从周一到周二的变化量为 28单。' }, { type: 'done' }]);
  const invalid = await turn({ ...args, panel: 'main' }, input);
  expect(invalid.events).toMatchObject([{ type: 'trace' }, { type: 'error', code: 'invalid-reference' }]);
  expect(modelMessages({ ...input, view })[0].content).toContain('1789.125');
});

it('逐分类差距、占比、求和、排名与名称路径输出一致', () => {
  for (const query of [{ operation: 'maxGap', other: 'S000123' }, { operation: 'share', label: '靛蓝' }, { operation: 'sum' }, { operation: 'rank', order: 'asc' }]) {
    const tool = (args: unknown): ModelTool => ({ name: 'calculate_chart', arguments: JSON.stringify(args) });
    const plan = { ...query, scope: 'selection', series: '余量' };
    const encoded = encodeReferences('calculate_chart', plan, view);
    expect(calculationAnswer(tool(encoded), view, true)).toEqual(calculationAnswer(tool(plan), view));
    expect(() => calculationAnswer(tool(encoded), view)).toThrow(ChartActionError);
  }
});

it('引用开关受请求约束，拒绝非法引用只返回受控提示', async () => {
  for (const change of [{ references: 'true' }, { view: undefined }, { transform: undefined }, { calculate: true }]) expect(() => readRequest({ ...request, ...change })).toThrow();
  expect(readRequest({ ...request, references: false }).references).toBeUndefined();
  expect(readRequest(request)).toMatchObject({ references: true, transform: true });
  const { events } = await turn({ scope: 'visible', datasetId: 'untrusted-fake', labels: ['靛蓝'] });
  expect(events).toMatchObject([
    { type: 'trace', trace: { references: true } },
    { type: 'error', code: 'invalid-reference' },
  ]);
  expect(JSON.stringify(events.at(-1))).not.toContain('untrusted-fake');
});
