// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { readRequest } from '../../agent/server/intent';
import { runTurn } from '../../agent/server/repair';
import { ChartActionError, orderChart } from '../../agent/src/protocol';
import { resolveTransform } from '../../agent/src/transform';

import type { ChatEvent, ChatRequest, DiagramView, ModelTool, View } from '../../agent/src/protocol';

const view: View = {
  source: 'custom',
  chart: {
    title: '每月采样量',
    mark: 'area',
    unit: '升',
    labels: ['2024-12', '2025-01', '2025-03', '2025-04', '2025-12'],
    series: [
      { name: '上游', values: [3, 4, 2, 1, 1.5] },
      { name: '下游', values: [7, 9, 1, 5, 0] },
    ],
  },
  selection: ['2025-03', '2025-01', '2024-12'],
};
const diagram: DiagramView = {
  source: 'diagram',
  diagram: {
    title: '采样',
    kind: 'flowchart',
    nodes: [
      { id: 'a', label: '采集' },
      { id: 'b', label: '检测' },
    ],
    edges: [{ from: 'a', to: 'b' }],
  },
};
const input: ChatRequest = { messages: [{ role: 'user', content: '选区只保留上游，另画一张图。' }], skill: false, transform: true, view };
const plan = { scope: 'selection', series: ['上游'] };
const expected: View = { source: 'custom', chart: { title: '每月采样量', mark: 'area', unit: '升', labels: ['2024-12', '2025-01', '2025-03'], series: [{ name: '上游', values: [3, 4, 2] }] }, selection: [] };

function call(args: unknown, name: ModelTool['name'] = 'transform_chart') {
  return { tool: { name, arguments: JSON.stringify(args) }, args };
}

async function turn(output: ReturnType<typeof call> | undefined, request = input) {
  const events: ChatEvent[] = [];
  const generate = vi.fn<Parameters<typeof runTurn>[1]['generate']>(async () => output);
  await runTurn(request, { model: 'mock', signal: new AbortController().signal, generate }, (event) => events.push(event));
  expect(generate).toHaveBeenCalledOnce();
  return { events, options: generate.mock.calls[0][0] };
}

describe('主图数据变换', () => {
  it('同比和环比先按完整精度排序，展示时正负半分点均向远离零的方向舍入', () => {
    const chart = { ...view.chart, labels: ['2025-01', '2025-02', '2025-03', '2026-01', '2026-02', '2026-03'], series: [{ name: '上游', values: [20000, 100000, 20000, 20201, 101006, 19799] }] };
    const result = resolveTransform({ scope: 'visible', change: 'year', sort: { series: '上游', order: 'desc' } }, { ...view, chart, selection: [] });
    expect(result.view.chart.labels).toEqual(['2026-02', '2026-01', '2026-03']);
    expect(result.view.chart.series[0].values).toEqual([1.01, 1.01, -1.01]);
  });

  it('同比显示值相同仍按精确比值截取第一名', () => {
    const chart = { ...view.chart, labels: ['2024-01', '2024-02', '2025-01', '2025-02'], series: [{ name: '上游', values: [500000000, 499999999, 1000000001, 999999999] }] };
    const result = resolveTransform({ scope: 'visible', change: 'year', sort: { series: '上游', order: 'desc' }, limit: 1 }, { ...view, chart, selection: [] });
    expect(result.view.chart.labels).toEqual(['2025-02']);
    expect(result.view.chart.series[0].values).toEqual([100]);
    expect(result.caption).toContain('2024-01、2024-02');
  });

  it('按提问时的选区取数，保留原图标题、图形和单位，清空新图选区', () => {
    const before = structuredClone(view);
    const result = resolveTransform(plan, view);
    expect(result.view).toEqual(expected);
    expect(result.caption).toContain('选区');
    expect(result.caption).toContain('上游');
    result.view.chart.series[0].values[0] = 999;
    expect(view).toStrictEqual(before);
  });

  it('按可见范围计算变化率，百分数最多保留两位小数，说明缺少基期的日期', () => {
    const change = { scope: 'visible', change: 'previous', title: '环比', mark: 'bar' };
    const { view: output, caption } = resolveTransform(change, view);
    expect(output.chart).toEqual({
      title: '环比',
      mark: 'bar',
      unit: '%',
      labels: ['2025-01', '2025-04'],
      series: [
        { name: '上游', values: [33.33, -50] },
        { name: '下游', values: [28.57, 400] },
      ],
    });
    expect(caption).toContain('环比');
    for (const date of ['2024-12', '2025-03', '2025-12']) expect(caption).toContain(date);
    const annual = resolveTransform({ scope: 'visible', change: 'year', series: ['上游'] }, view);
    expect(annual.caption).toContain('同比');
    expect(annual.view.chart).toMatchObject({ unit: '%', labels: ['2025-12'], series: [{ name: '上游', values: [-50] }] });
  });

  it('内置订单先从本地恢复，按主图数据分组并排序，结果不携带联动状态', () => {
    const orders: View = { source: 'daily', chart: orderChart('daily', ['周一', '周二', '周三'], 'line'), selection: ['周二'], detail: { type: 'linked', focus: 'related' } };
    orders.chart.series[0].values[1] = 999;
    const snapshot = readRequest({ ...input, view: orders });
    const groups = [
      { name: '甲', labels: ['周一', '周三'] },
      { name: '乙', labels: ['周二'] },
    ];
    const result = resolveTransform({ scope: 'visible', groups, aggregate: 'mean', sort: { series: '订单量', order: 'desc' }, limit: 1 }, snapshot.view);
    expect(result.view).toEqual({ source: 'custom', selection: [], chart: { title: '每日订单', mark: 'line', unit: '单', labels: ['乙'], series: [{ name: '订单量', values: [112] }] } });
  });

  it('拒绝空操作、伪造值、越过选区、空结果和超出图表上限的变换', () => {
    const invalid = [null, {}, { scope: 'visible' }, { scope: 'selection', title: '只改标题', mark: 'bar' }, { ...plan, scope: 'all' }, { ...plan, labels: ['2025-04'] }, { ...plan, series: ['缺失'] }, { ...plan, values: [8] }, { ...plan, series: [{ name: '上游', values: [8] }] }, { ...plan, target: 1 }, { ...plan, unit: '吨' }, { ...plan, expression: '1 + 2' }, { ...plan, mark: 'pie' }, { ...plan, title: '甲'.repeat(61) }, { ...plan, filter: { series: '上游', op: 'gt', value: 5 } }, { ...plan, groups: [{ name: '甲', labels: ['2025-01'] }], aggregate: 'sum' }, { ...plan, groups: [{ name: '甲'.repeat(33), labels: view.selection }], aggregate: 'mean' }];
    for (const args of invalid) expect(() => resolveTransform(args, view)).toThrow(ChartActionError);
    for (const source of [undefined, diagram, { ...view, selection: [] }]) expect(() => resolveTransform(plan, source)).toThrow(ChartActionError);
    const large = { ...view, chart: { ...view.chart, series: [{ name: '上游', values: [1e15, 1, 2, 3, 4] }] } };
    expect(() => resolveTransform({ ...plan, groups: [{ name: '总量', labels: view.selection }], aggregate: 'sum' }, large)).toThrow(ChartActionError);
  });
});

describe('变换工具开关与单次调用', () => {
  it('仅在数值图上单独开启，不接受计算和自动纠错', () => {
    expect(readRequest({ ...input, calculate: false, repair: false }).transform).toBe(true);
    expect(readRequest({ ...input, transform: false, calculate: true, repair: true }).transform).toBeFalsy();
    for (const patch of [{ transform: 'true' }, { transform: 1 }, { view: undefined }, { view: diagram }, { calculate: true }, { repair: true }]) {
      expect(() => readRequest({ ...input, ...patch })).toThrow('变换');
    }
  });

  it('只提供变换和澄清工具，按记录中的参数计算并交付一次新图', async () => {
    const { events, options } = await turn(call(plan));
    expect(options.tools.map((t) => t.function.name)).toEqual(['transform_chart', 'ask_clarification']);
    expect(options.messages[0].content).toContain(JSON.stringify(view));
    expect(options.messages[0].content).not.toContain('"orders":');
    expect(events).toEqual([{ type: 'trace', trace: { model: 'mock', skill: false, transform: true, tool: call(plan).tool } }, { type: 'chart', view: expected, caption: expect.stringContaining('选区') }, { type: 'done' }]);
  });

  it('信息不足可澄清，参数错误保留原调用和反馈，不补发请求', async () => {
    const question = '要按哪个系列排序？';
    const clarify = call({ question }, 'ask_clarification');
    expect((await turn(clarify)).events).toMatchObject([{ type: 'trace', trace: { transform: true, tool: clarify.tool } }, { type: 'text', text: question }, { type: 'done' }]);
    const bad = call({ ...plan, series: ['未知'] });
    expect((await turn(bad)).events).toMatchObject([
      { type: 'trace', trace: { transform: true, tool: bad.tool } },
      { type: 'error', feedback: expect.any(String) },
    ]);
  });

  it('新图不继承原图选区，工具的范围按本轮快照限制', async () => {
    const first = await turn(call(plan));
    const source = first.events.find((event) => event.type === 'chart')!;
    const next = await turn(call(plan), { ...input, view: source.view });
    const scopes = (values: string[]) => ({ function: { parameters: { properties: { scope: { enum: values } } } } });
    expect(first.options.tools[0]).toMatchObject(scopes(['visible', 'selection']));
    expect(next.options.tools[0]).toMatchObject(scopes(['visible']));
    expect(next.events.at(-1)).toMatchObject({ type: 'error', feedback: expect.stringContaining('选中') });
  });

  it('拒绝普通绘图、直接回复和未获允许的变换', async () => {
    for (const output of [undefined, call({ source: 'current', scope: 'current', mark: 'line' }, 'draw_chart'), call({}, 'calculate_chart')]) {
      expect((await turn(output)).events).toMatchObject([
        { type: 'trace', trace: { transform: true } },
        { type: 'error', code: 'invalid-tool' },
      ]);
    }
    const { events, options } = await turn(call(plan), { ...input, transform: false });
    expect(options.tools.map((item) => item.function.name)).not.toContain('transform_chart');
    expect(events).toEqual([expect.objectContaining({ type: 'error', code: 'invalid-tool' })]);
  });
});
