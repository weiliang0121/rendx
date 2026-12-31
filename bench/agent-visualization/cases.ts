import type { DiagramSpec, FigureView, View } from '../../playground/agent/src/protocol.ts';

export interface CaseTurn {
  question: string;
  tool: 'draw_chart' | 'draw_diagram';
  /** 仅供离线模拟，不能放进模型上下文或作为判分依据。 */
  args: Record<string, unknown>;
  check: (view: FigureView) => string | null;
}

export interface Scenario {
  id: string;
  initial?: View;
  turns: CaseTurn[];
}

// 独立保存订单快照。判分不调用受测的订单、分流或配图转换函数。
export const WEEK = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function checkChart(view: FigureView, source: View['source'], labels: string[], series: Record<string, number[]>, unit = '单') {
  if (view.source !== source) return 'source';
  const chart = view.chart;
  if (chart.unit !== unit) return 'unit';
  const indexes = labels.map((label) => chart.labels.indexOf(label));
  if (chart.labels.length !== labels.length || indexes.includes(-1)) return 'labels';
  if (chart.series.length !== Object.keys(series).length) return 'series';
  for (const [name, expected] of Object.entries(series)) {
    const row = chart.series.find((item) => item.name === name);
    if (!row) return 'series';
    if (row.values.length !== labels.length || indexes.some((index, i) => row.values[index] !== expected[i])) return 'values';
  }
  return null;
}

type Connection = [from: string, to: string, label?: string];

export function checkDiagram(kind: DiagramSpec['kind'], expected: Connection[]): CaseTurn['check'] {
  const names = new Set(expected.flatMap(([from, to]) => [from, to]));
  return (view) => {
    if (view.source !== 'diagram' || view.diagram.kind !== kind) return 'kind';
    const { nodes, edges } = view.diagram;
    const labels = new Map(nodes.map(({ id, label }) => [id, label]));
    if (labels.size !== names.size || new Set(labels.values()).size !== names.size || nodes.some(({ label }) => !names.has(label))) return 'nodes';
    if (edges.length !== expected.length) return 'connections';
    // 逐条消耗匹配的边，避免重复边掩盖遗漏。时序图只能匹配下一条消息。
    const remaining = [...expected];
    for (const edge of edges) {
      const index = remaining.findIndex(([from, to, label]) => from === labels.get(edge.from) && to === labels.get(edge.to) && label === edge.label);
      if (index < 0) return 'connections';
      if (kind === 'sequence' && index !== 0) return 'order';
      remaining.splice(index, 1);
    }
    return null;
  };
}

const MESSAGES: Connection[] = [
  ['客户端', '订单服务', '提交订单'],
  ['订单服务', '库存服务', '预留库存'],
  ['库存服务', '订单服务', '预留成功'],
];

const sequence = {
  kind: 'sequence',
  title: '下单',
  nodes: [
    { id: 'app', label: '客户端' },
    { id: 'order', label: '订单服务' },
    { id: 'stock', label: '库存服务' },
  ],
  edges: [
    { from: 'app', to: 'order', label: '提交订单' },
    { from: 'order', to: 'stock', label: '预留库存' },
    { from: 'stock', to: 'order', label: '预留成功' },
  ],
};

export const selectedOrders: View = {
  source: 'daily',
  chart: { title: '每日订单', mark: 'area', unit: '单', labels: [...WEEK], series: [{ name: '订单量', values: [78, 112, 96, 135, 111, 123, 109] }] },
  selection: ['周三', '周四', '周五'],
};

export const cases: Scenario[] = [
  {
    id: 'selection',
    initial: selectedOrders,
    turns: [
      {
        question: '这几天按渠道拆开看',
        tool: 'draw_chart',
        args: { source: 'channel', mark: 'bar', scope: 'selection' },
        check: (view) => checkChart(view, 'channel', WEEK.slice(2, 5), { App: [50, 70, 90], Web: [46, 65, 21] }),
      },
      {
        question: '把范围恢复到整周，保持渠道对比',
        tool: 'draw_chart',
        args: { source: 'current', mark: 'bar', scope: 'all' },
        check: (view) => checkChart(view, 'channel', WEEK, { App: [40, 68, 50, 70, 90, 71, 54], Web: [38, 44, 46, 65, 21, 52, 55] }),
      },
    ],
  },
  {
    id: 'custom',
    turns: [
      {
        question: '三家门店本月净利润分别是东店 -2.5 万元、西店 0 万元、南店 3.75 万元。画一张柱状图，系列名用“净利润”，单位用“万元”。',
        tool: 'draw_chart',
        args: { source: 'custom', mark: 'bar', scope: 'all', title: '门店本月净利润', unit: '万元', labels: ['东店', '西店', '南店'], series: [{ name: '净利润', values: [-2.5, 0, 3.75] }] },
        check(view) {
          if (view.source !== 'diagram' && view.chart.mark !== 'bar') return 'mark';
          return checkChart(view, 'custom', ['东店', '西店', '南店'], { 净利润: [-2.5, 0, 3.75] }, '万元');
        },
      },
    ],
  },
  {
    id: 'dispatch',
    turns: [
      {
        question: '只看内置订单里周六和周日的每日总量，帮我模拟两仓分流。一号仓先分 35%，我想在图上调整比例。',
        tool: 'draw_chart',
        args: { source: 'daily', mark: 'bar', scope: 'all', days: ['周六', '周日'], mode: 'dispatch', percent: 35 },
        check(view) {
          if (view.source !== 'daily' || view.detail?.type !== 'dispatch') return 'mode';
          if (view.detail.percent !== 35) return 'percent';
          if (view.selection.length && view.selection.length !== 2) return 'selection';
          return checkChart(view, 'daily', ['周六', '周日'], { 订单量: [123, 109] });
        },
      },
    ],
  },
  {
    id: 'flowchart',
    turns: [
      {
        question: '画一张请假流程图。“提交申请”连到“主管审批”，这条线不写字。从“主管审批”分两支，标“通过”指向“登记休假”，标“驳回”指向“退回修改”。节点名和连线文字用引号里的原文。',
        tool: 'draw_diagram',
        args: {
          kind: 'flowchart',
          title: '请假流程',
          nodes: [
            { id: 'apply', label: '提交申请' },
            { id: 'review', label: '主管审批' },
            { id: 'record', label: '登记休假' },
            { id: 'revise', label: '退回修改' },
          ],
          edges: [
            { from: 'apply', to: 'review' },
            { from: 'review', to: 'record', label: '通过' },
            { from: 'review', to: 'revise', label: '驳回' },
          ],
        },
        check: checkDiagram('flowchart', [
          ['提交申请', '主管审批'],
          ['主管审批', '登记休假', '通过'],
          ['主管审批', '退回修改', '驳回'],
        ]),
      },
    ],
  },
  {
    id: 'architecture',
    turns: [
      {
        question: '帮我画服务架构图。网关分别调用订单服务和商品服务，订单服务也会调用商品服务，还会访问订单库。只画这四条依赖，节点名照原文，箭头指向被调用方，连线上不用写字。',
        tool: 'draw_diagram',
        args: {
          kind: 'architecture',
          title: '服务依赖',
          nodes: [
            { id: 'gateway', label: '网关' },
            { id: 'order', label: '订单服务' },
            { id: 'product', label: '商品服务' },
            { id: 'db', label: '订单库' },
          ],
          edges: [
            { from: 'gateway', to: 'order' },
            { from: 'gateway', to: 'product' },
            { from: 'order', to: 'product' },
            { from: 'order', to: 'db' },
          ],
        },
        check: checkDiagram('architecture', [
          ['网关', '订单服务'],
          ['网关', '商品服务'],
          ['订单服务', '商品服务'],
          ['订单服务', '订单库'],
        ]),
      },
    ],
  },
  {
    id: 'sequence',
    turns: [
      {
        question: '画一张下单时序图，参与者名字照原文，按这个顺序只画三条消息。客户端向订单服务发送“提交订单”，订单服务向库存服务发送“预留库存”，库存服务向订单服务回复“预留成功”。消息用引号里的原文。',
        tool: 'draw_diagram',
        args: sequence,
        check: checkDiagram('sequence', MESSAGES),
      },
      {
        question: '前三条消息保持不变，最后再加一条应答，由订单服务向客户端回复“下单成功”。',
        tool: 'draw_diagram',
        args: { ...sequence, edges: [...sequence.edges, { from: 'order', to: 'app', label: '下单成功' }] },
        check: checkDiagram('sequence', [...MESSAGES, ['订单服务', '客户端', '下单成功']]),
      },
    ],
  },
];
