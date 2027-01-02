// @vitest-environment node

import { expect, it } from 'vitest';

import { cases } from '../../../bench/agent-visualization/cases.ts';
import { resolveDiagram } from '../../agent/src/diagram-spec.ts';
import { readRequest, resolveChart } from '../../agent/src/resolve-chart.ts';

import type { FigureView } from '../../agent/src/protocol.ts';

const [selection, custom, dispatch, flowchart, architecture, sequence] = cases;

it('固定六个场景八轮，离线工具参数经实际解析后逐轮判分', () => {
  expect(cases.map(({ id, turns }) => [id, turns.length])).toEqual([
    ['selection', 2],
    ['custom', 1],
    ['dispatch', 1],
    ['flowchart', 1],
    ['architecture', 1],
    ['sequence', 2],
  ]);
  for (const scenario of cases) {
    let view: FigureView | undefined = scenario.initial;
    for (const { question, tool, args, check } of scenario.turns) {
      const request = readRequest({ view, messages: [{ role: 'user', content: question }] });
      expect(request.view).toEqual(view);
      view = tool === 'draw_diagram' ? resolveDiagram(args).view : resolveChart(args, request.view?.source === 'diagram' ? undefined : request.view).view;
      expect(check(view), question).toBeNull();
    }
  }
});

it('按日期和渠道找数值，拒绝范围错误、同总量错拆和错误的数据源', () => {
  const [split, restore] = selection.turns;
  const selected = resolveChart(split.args, selection.initial).view;
  const week = resolveChart(restore.args, selected).view;
  expect(split.check(week)).toBe('labels');
  expect(restore.check(selected)).toBe('labels');
  expect(split.check({ ...selected, source: 'custom' })).toBe('source');
  const { chart } = selected;
  chart.series.reverse();
  chart.labels.reverse();
  for (const row of chart.series) row.values.reverse();
  expect(split.check(selected)).toBeNull();
  chart.series[0].values[0]++;
  chart.series[1].values[0]--;
  expect(split.check(selected)).toBe('values');
  chart.series.pop();
  expect(split.check(selected)).toBe('series');
});

it('自定义柱状图保留门店与损益的对应关系、精度和单位', () => {
  const { args, check } = custom.turns[0];
  const view = resolveChart(structuredClone(args)).view;
  const { chart } = view;
  expect(check({ ...view, chart: { ...chart, mark: 'line' } })).toBe('mark');
  expect(check({ ...view, chart: { ...chart, unit: '元' } })).toBe('unit');
  chart.labels.reverse();
  expect(check(view)).toBe('values');
  chart.series[0].values.reverse();
  expect(check(view)).toBeNull();
  for (const values of [
    [3.75, 0, 2.5],
    [3.75, 1, -2.5],
    [3.8, 0, -2.5],
  ]) {
    chart.series[0].values = values;
    expect(check(view)).toBe('values');
  }
});

it('周末两天的订单都参与分流，检查实际模式和一号仓比例', () => {
  const { args, check } = dispatch.turns[0];
  const view = resolveChart(args).view;
  expect(check({ ...view, detail: undefined })).toBe('mode');
  expect(check({ ...view, detail: { type: 'dispatch', percent: 65 } })).toBe('percent');
  expect(check({ ...view, selection: ['周日'] })).toBe('selection');
  expect(check(resolveChart({ ...args, days: ['周五', '周六'] }).view)).toBe('labels');
  view.chart.series[0].values.reverse();
  expect(check(view)).toBe('values');
});

it('配图按名称比对节点，不依赖模型生成的 id、节点排列或非时序连线排列', () => {
  for (const { args, check } of [...flowchart.turns, ...architecture.turns, ...sequence.turns]) {
    const { diagram } = resolveDiagram(args).view;
    const nodes = diagram.nodes.map(({ id, label }) => ({ id: 'new_' + id, label })).reverse();
    const edges = diagram.edges.map((edge) => ({ ...edge, from: 'new_' + edge.from, to: 'new_' + edge.to }));
    if (diagram.kind !== 'sequence') edges.reverse();
    const view = resolveDiagram({ ...diagram, nodes, edges }).view;
    expect(check(view)).toBeNull();
    view.diagram.nodes[0].label = view.diagram.nodes[1].label;
    expect(check(view)).toBe('nodes');
  }
});

it('分支标签互换、依赖反向、重复边和图种不符都失败', () => {
  const [flow] = flowchart.turns;
  const approval = resolveDiagram(flow.args).view;
  const [, yes, no] = approval.diagram.edges;
  [yes.label, no.label] = [no.label, yes.label];
  expect(flow.check(approval)).toBe('connections');
  const [services] = architecture.turns;
  const view = resolveDiagram(services.args).view;
  expect(flow.check(view)).toBe('kind');
  const edges = view.diagram.edges;
  const first = edges[0];
  [first.from, first.to] = [first.to, first.from];
  expect(services.check(view)).toBe('connections');
  edges[0] = edges[1];
  expect(services.check(view)).toBe('connections');
});

it('时序图必须保留前三条消息并在末尾追加应答', () => {
  const [start, finish] = sequence.turns;
  const before = resolveDiagram(start.args).view;
  const after = resolveDiagram(finish.args).view;
  expect(start.check(after)).toBe('connections');
  expect(finish.check(before)).toBe('connections');
  before.diagram.edges.reverse();
  expect(start.check(before)).toBe('order');
  const messages = after.diagram.edges;
  messages.unshift(messages.pop()!);
  expect(finish.check(after)).toBe('order');
  messages.push(messages.shift()!);
  messages[1].label = '取消预留';
  expect(finish.check(after)).toBe('connections');
});
