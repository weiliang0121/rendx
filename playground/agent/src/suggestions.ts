import { orders } from './protocol';
import type { ChartData, View } from './protocol';

const week = orders.map((row) => row.day);

export function promptsFor(view?: View) {
  if (!view) return ['画出本周订单趋势', '对比 App 和 Web 订单', '用柱图比较春季 32、夏季 45、秋季 38、冬季 22'];
  const selected = view.selection.length > 0;
  const change = view.chart.mark === 'bar' ? '改成折线图' : '改成柱状图';
  if (view.source === 'custom') return [selected ? '只画选中的数据' : '分析这组数据', change, '回到本周订单'];
  if (view.detail?.type === 'dispatch') return ['两个仓各分到多少单？', view.detail.percent === 70 ? '把一号仓调整到 50%' : '把一号仓调整到 70%', '恢复双图联动'];
  if (view.detail?.type === 'linked') return ['比较两渠道的订单量', '打开分流模拟', selected ? '只看选中日期' : '改成单图'];
  const split = selected ? '选中这几天按渠道拆分' : '按渠道拆分订单';
  const compare = view.chart.labels.length < week.length ? '恢复整周数据' : '哪天增长最多？';
  return [view.source === 'daily' ? split : '查看每日总量', selected ? '分析选中部分' : compare, change];
}

export interface ExampleAction {
  source: 'daily' | 'channel' | 'current';
  mark: ChartData['mark'];
  scope: 'all' | 'current' | 'selection';
  mode?: 'single';
  days?: string[];
}

interface Example {
  text: string;
  action: ExampleAction;
}

// 离线示例与在线工具共用数据解析、版本判定和回放路径。
export function examples(view?: View): Example[] {
  if (!view)
    return [
      { text: '整周趋势', action: { source: 'daily', mark: 'area', scope: 'all', mode: 'single' } },
      { text: '分渠道对比', action: { source: 'channel', mark: 'bar', scope: 'all', mode: 'single' } },
      { text: '周末订单', action: { source: 'daily', mark: 'area', scope: 'all', days: week.slice(5), mode: 'single' } },
    ];
  const { mark } = view.chart;
  const changes: Example[] = [
    { text: '改成柱状图', action: { source: 'current', mark: 'bar', scope: 'current' } },
    { text: '改成折线图', action: { source: 'current', mark: 'line', scope: 'current' } },
    { text: '改成面积图', action: { source: 'current', mark: 'area', scope: 'current' } },
  ];
  const switches = changes.filter((choice) => choice.action.mark !== mark);
  if (view.selection.length) switches.push({ text: '只看选中项', action: { source: 'current', mark, scope: 'selection' } });
  else if (view.source !== 'custom') switches.push(view.source === 'daily' ? { text: '按渠道拆分', action: { source: 'channel', mark: 'bar', scope: 'current' } } : { text: '查看每日总量', action: { source: 'daily', mark: 'line', scope: 'current' } });
  return switches;
}
