// 模型和浏览器都只传数据。绘图声明、颜色、事件和导出由本地代码生成。
export interface ChartData {
  title: string;
  unit: string;
  mark: 'bar' | 'line' | 'area';
  labels: string[];
  series: { name: string; values: number[] }[];
}

export type Detail = { type: 'linked'; focus: 'main' | 'related' } | { type: 'dispatch'; percent: number };

export interface DispatchData {
  total: number;
  percent: number;
  first: number;
  second: number;
}

export interface View {
  source: 'daily' | 'channel' | 'custom';
  chart: ChartData;
  selection: string[];
  detail?: Detail;
}

/** 模型只能描述参与者及其关系。宿主根据受限字段生成配图语法。 */
export interface DiagramSpec {
  title: string;
  kind: 'flowchart' | 'architecture' | 'sequence';
  direction?: 'LR' | 'TD';
  nodes: { id: string; label: string }[];
  edges: { from: string; to: string; label?: string }[];
}

export interface DiagramView {
  source: 'diagram';
  diagram: DiagramSpec;
}

export type FigureView = View | DiagramView;

export function figureTitle(view: FigureView) {
  return view.source === 'diagram' ? view.diagram.title : view.chart.title;
}

// 只有宿主编写的校验反馈可以提供给浏览器和下一轮对话。
export class ChartActionError extends Error {}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  view?: FigureView;
  skill?: boolean;
  /** 仅本轮允许在工具参数校验失败时补发一次模型请求。 */
  repair?: boolean;
  feedback?: { question: string; reason: string };
}

export interface ModelTool {
  name: 'draw_chart' | 'draw_diagram' | 'ask_clarification';
  arguments: string;
}

/** 澄清只允许一句简短的问题，不能夹带绘图指令或更新目标。 */
export function readClarification(tool: ModelTool): string | undefined {
  if (tool.name !== 'ask_clarification') return;
  try {
    const args = JSON.parse(tool.arguments);
    if (!args || typeof args.question !== 'string' || Object.keys(args).length !== 1) return;
    const question = args.question.trim();
    if (question && question.length <= 300 && !/[\r\n]/.test(question)) return question;
  } catch {
    return;
  }
}

export interface ModelUsage {
  input: number;
  output: number;
  total: number;
}

export interface ModelTrace {
  model: string;
  skill: boolean;
  tool?: ModelTool;
  usage?: ModelUsage;
  /** 记录触发纠错的首次调用。顶层保留最后一次调用，兼容已有会话。 */
  repair?: { tool: ModelTool; reason: string; usage?: ModelUsage };
}

/** 缺少任何一次用量时不把已知的部分当作整轮总计。 */
export function totalUsage({ usage, repair }: ModelTrace): ModelUsage | undefined {
  if (!repair) return usage;
  const first = repair.usage;
  if (!first || !usage) return;
  return { input: first.input + usage.input, output: first.output + usage.output, total: first.total + usage.total };
}

export type ChatEvent = { type: 'text'; text: string } | { type: 'chart'; view: FigureView; caption: string } | { type: 'trace'; trace: ModelTrace } | { type: 'error'; message: string; feedback?: string; code?: 'multiple-tools' | 'invalid-tool' } | { type: 'done' };

export const API_PATH = '/api/rendx-agent';
export const MAX_HISTORY = 12;
export const MAX_PROMPT = 2400;
export const MAX_BODY_BYTES = 64000;
export const DEFAULT_PERCENT = 60;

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

export function relatedChart(view: View): ChartData {
  if (view.source === 'custom') throw new Error('此图没有订单明细');
  return view.source === 'daily' ? orderChart('channel', view.chart.labels, 'bar') : orderChart('daily', view.chart.labels, 'line');
}

export function splitOrders(total: number, percent: number): DispatchData {
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isInteger(percent) || percent < 0 || percent > 100) throw new Error('订单总数或分流比例无效');
  const first = Math.round((total * percent) / 100);
  return { total, percent, first, second: total - first };
}

export function orderTotal(view: View) {
  if (view.source === 'custom') throw new Error('仅内置订单支持订单汇总');
  const days = view.selection.length ? view.selection : view.chart.labels;
  return orderChart('daily', days, 'line').series[0].values.reduce((sum, count) => sum + count, 0);
}

export function dispatchData(view: View, percent: number): DispatchData {
  return splitOrders(orderTotal(view), percent);
}
