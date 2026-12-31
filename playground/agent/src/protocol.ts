// 模型和浏览器都只传数据。绘图声明、颜色、事件和导出由本地代码生成。
export interface ChartData {
  title: string;
  unit: string;
  mark: 'bar' | 'line' | 'area';
  labels: string[];
  series: { name: string; values: number[] }[];
}

export interface View {
  source: 'daily' | 'channel' | 'custom';
  chart: ChartData;
  selection: string[];
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  view?: View;
  skill?: boolean;
  feedback?: { question: string; reason: string };
}

export interface ModelTrace {
  model: string;
  skill: boolean;
  tool?: { name: 'draw_chart'; arguments: string };
  usage?: { input: number; output: number; total: number };
}

export type ChatEvent = { type: 'text'; text: string } | { type: 'chart'; view: View; caption: string } | { type: 'trace'; trace: ModelTrace } | { type: 'error'; message: string; feedback?: string } | { type: 'done' };

export const API_PATH = '/api/rendx-agent';
export const MAX_HISTORY = 12;
export const MAX_PROMPT = 2400;
export const MAX_BODY_BYTES = 64000;

export const orders = [
  { day: '周一', total: 78, App: 40, Web: 38 },
  { day: '周二', total: 112, App: 68, Web: 44 },
  { day: '周三', total: 96, App: 50, Web: 46 },
  { day: '周四', total: 135, App: 70, Web: 65 },
  { day: '周五', total: 111, App: 90, Web: 21 },
  { day: '周六', total: 123, App: 71, Web: 52 },
  { day: '周日', total: 109, App: 54, Web: 55 },
];

export function orderChart(source: 'daily' | 'channel', labels: string[], mark: ChartData['mark']): ChartData {
  const rows = orders.filter((row) => labels.includes(row.day));
  if (!rows.length || rows.length !== labels.length || rows.some((row) => row.App + row.Web !== row.total)) throw new Error('订单日期或渠道合计有误');
  const names = ['App', 'Web'] as const;
  return {
    title: source === 'channel' ? '分渠道订单' : '每日订单',
    unit: '单',
    mark,
    labels: rows.map((row) => row.day),
    series: source === 'daily' ? [{ name: '订单量', values: rows.map((row) => row.total) }] : names.map((name) => ({ name, values: rows.map((row) => row[name]) })),
  };
}
