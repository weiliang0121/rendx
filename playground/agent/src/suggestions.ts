import { orders } from './protocol';
import type { ChartData, DiagramSpec, FigureView } from './protocol';

const week = orders.map((row) => row.day);

const diagramPrompt = '画下单流程图，从提交订单到扣减库存再到支付';
export const DATASET_PROMPTS = ['画实收前五名城市的柱状图', '杭州线上订单量按月画折线图', '上海一季度退款合计多少元？'];

export function promptsFor(view?: FigureView, transform = false) {
  if (view?.source === 'diagram') {
    const spec = view.diagram;
    if (spec.kind === 'sequence') return ['把这段交互画成流程图', '画出这些参与者的系统架构', '第一条消息发给了谁？'];
    return [isVertical(spec) ? '改为横向排列' : '改为纵向排列', '解释图中的主要连接', '回到本周订单'];
  }
  if (!view) return ['画出本周订单趋势', '对比 App 和 Web 订单', '用柱图比较春季 32、夏季 45、秋季 38、冬季 22', diagramPrompt];
  const selected = view.selection.length > 0;
  if (transform) {
    const scope = selected ? '选区' : view.detail ? '主图' : '全图';
    const name = view.chart.series[0].name;
    const count = selected ? view.selection.length : view.chart.labels.length;
    if (count === 1) return [`只画${scope}中的「${name}」，用柱状图`];
    const order = count > 3 ? '从高到低取前三项' : '从高到低排序';
    return [`${scope}按「${name}」${order}，画柱状图`, `把${scope}归为一组，用柱状图展示各系列均值`];
  }
  const change = view.chart.mark === 'bar' ? '改成折线图' : '改成柱状图';
  if (view.source === 'custom') return [selected ? '只画选中的数据' : '分析这组数据', change, '回到本周订单'];
  if (view.detail?.type === 'dispatch') return ['两个仓各分到多少单？', view.detail.percent === 70 ? '把一号仓调整到 50%' : '把一号仓调整到 70%', '恢复双图联动'];
  if (view.detail?.type === 'linked') return ['比较两渠道的订单量', '打开分流模拟', selected ? '只看选中日期' : '改成单图'];
  const split = selected ? '选中这几天按渠道拆分' : '按渠道拆分订单';
  const compare = view.chart.labels.length < week.length ? '恢复整周数据' : '哪天增长最多？';
  return [view.source === 'daily' ? split : '查看每日总量', selected ? '分析选中部分' : compare, change, diagramPrompt];
}

interface ChartExample {
  source: 'daily' | 'channel' | 'current';
  mark: ChartData['mark'];
  scope: 'all' | 'current' | 'selection';
  mode?: 'single' | 'dispatch';
  days?: string[];
}

export type ExampleAction = ChartExample | DiagramSpec;

interface Example {
  text: string;
  action: ExampleAction;
}

// 离线示例与在线工具共用数据解析、版本判定和回放路径。
export function examples(view?: FigureView): Example[] {
  if (view?.source === 'diagram') return diagramChoices(view.diagram);
  if (!view) return [{ text: '整周趋势', action: { source: 'daily', mark: 'area', scope: 'all', mode: 'single' } }, ...diagramChoices(), { text: '分渠道对比', action: { source: 'channel', mark: 'bar', scope: 'all', mode: 'single' } }, { text: '周末订单', action: { source: 'daily', mark: 'area', scope: 'all', days: week.slice(5), mode: 'single' } }, { text: '分流模拟', action: { source: 'daily', mark: 'line', scope: 'all', mode: 'dispatch' } }];
  const { mark } = view.chart;
  const changes: { text: string; action: ChartExample }[] = [
    { text: '改成柱状图', action: { source: 'current', mark: 'bar', scope: 'current' } },
    { text: '改成折线图', action: { source: 'current', mark: 'line', scope: 'current' } },
    { text: '改成面积图', action: { source: 'current', mark: 'area', scope: 'current' } },
  ];
  const switches = changes.filter((choice) => choice.action.mark !== mark);
  if (view.selection.length) switches.push({ text: '只看选中项', action: { source: 'current', mark, scope: 'selection' } });
  else if (view.source !== 'custom') switches.push(view.source === 'daily' ? { text: '按渠道拆分', action: { source: 'channel', mark: 'bar', scope: 'current' } } : { text: '查看每日总量', action: { source: 'daily', mark: 'line', scope: 'current' } });
  return switches;
}

function isVertical(spec: DiagramSpec) {
  return spec.direction ? spec.direction === 'TD' : spec.kind === 'flowchart';
}

// 离线更新保留原始连线，避免把互斥的流程分支推断为按时间依次发生的消息。
function diagramChoices(current?: DiagramSpec): Example[] {
  if (!current)
    return [
      {
        text: '下单流程图',
        action: {
          kind: 'flowchart',
          title: '下单与支付',
          nodes: [
            { id: 'submit', label: '提交订单' },
            { id: 'wait', label: '等待支付' },
            { id: 'ready', label: '准备发货' },
            { id: 'cancel', label: '取消订单' },
          ],
          edges: [
            { from: 'submit', to: 'wait', label: '创建成功' },
            { from: 'wait', to: 'ready', label: '支付成功' },
            { from: 'wait', to: 'cancel', label: '超时未支付' },
          ],
        },
      },
      {
        text: '支付时序图',
        action: {
          kind: 'sequence',
          title: '在线支付',
          nodes: [
            { id: 'app', label: '用户端' },
            { id: 'orders', label: '订单服务' },
            { id: 'stock', label: '库存服务' },
            { id: 'pay', label: '支付服务' },
          ],
          edges: [
            { from: 'app', to: 'orders', label: '提交订单' },
            { from: 'orders', to: 'stock', label: '锁定库存' },
            { from: 'stock', to: 'orders', label: '确认可售' },
            { from: 'orders', to: 'pay', label: '发起支付' },
            { from: 'pay', to: 'orders', label: '通知结果' },
            { from: 'orders', to: 'app', label: '返回订单状态' },
          ],
        },
      },
      {
        text: '服务架构图',
        action: {
          kind: 'architecture',
          title: '订单系统',
          nodes: [
            { id: 'mobile', label: 'App' },
            { id: 'web', label: 'Web' },
            { id: 'api', label: 'API 网关' },
            { id: 'orders', label: '订单服务' },
            { id: 'pay', label: '支付服务' },
            { id: 'stock', label: '库存服务' },
          ],
          edges: [
            { from: 'mobile', to: 'api', label: '下单' },
            { from: 'web', to: 'api', label: '下单' },
            { from: 'api', to: 'orders', label: '创建订单' },
            { from: 'orders', to: 'pay', label: '收款' },
            { from: 'orders', to: 'stock', label: '锁定库存' },
          ],
        },
      },
    ];
  const { title, nodes, edges } = current;
  const choices: Example[] = [];
  if (current.kind !== 'sequence') {
    const vertical = isVertical(current);
    choices.push({ text: vertical ? '改为横向' : '改为纵向', action: { ...current, direction: vertical ? 'LR' : 'TD' } });
  }
  if (current.kind !== 'flowchart') choices.push({ text: '改成流程图', action: { title, kind: 'flowchart', nodes, edges } });
  if (current.kind !== 'sequence' && nodes.length <= 6 && edges.every((edge, i) => edge.label && (!i || edge.from === edges[i - 1].to))) choices.push({ text: '改成时序图', action: { title, kind: 'sequence', nodes, edges } });
  if (current.kind !== 'architecture') choices.push({ text: '改成架构图', action: { title, kind: 'architecture', nodes, edges } });
  return choices;
}
