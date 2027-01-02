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

export type SkillVariant = 'compact' | 'routed' | 'examples';
/** schema 只向模型提供可查询的结构。full 仅用于内置模拟数据的对照实验。 */
export type DatasetMode = 'schema' | 'full';

export function isDatasetMode(mode: unknown): mode is DatasetMode {
  return mode === 'schema' || mode === 'full';
}

export const SKILL_MODULES = ['chart', 'diagram', 'interaction', 'data'] as const;
export type SkillModule = (typeof SKILL_MODULES)[number];

export function isSkillVariant(value: unknown): value is SkillVariant {
  return value === 'compact' || value === 'routed' || value === 'examples';
}

export interface ChatRequest {
  messages: ChatMessage[];
  view?: FigureView;
  /** 独立的数据源，不能同时携带当前图或启用其他数据工具。 */
  dataset?: DatasetMode;
  skill?: boolean;
  /** 评测可替换 Skill 正文。省略时沿用原开关，开启时加载全文。 */
  skillVariant?: SkillVariant;
  /** 仅在请求携带数值图时提供只读计算工具。 */
  calculate?: boolean;
  /** 只从当前主图生成派生图，不能同时启用读图计算或纠错。 */
  transform?: boolean;
  /** 数据工具使用当前快照的 ID 字典。未开启时保留按名称调用的协议。 */
  references?: boolean;
  /** 仅本轮允许在工具参数校验失败时补发一次模型请求。 */
  repair?: boolean;
  feedback?: { question: string; reason: string };
}

// 开关表示允许计算。明确的改图沿用原工具，明确只问计算结果时无需提供绘图能力。
export function calculationMode({ calculate, view, messages }: ChatRequest) {
  if (!calculate || !view || view.source === 'diagram') return 'off';
  const question = messages[messages.length - 1]?.content ?? '';
  const action = question.replace(/(?:不要|不用|无需|别)(?:画|绘制|改图)(?:图表?)?/g, '');
  if (/画|绘制|改成|改为|改图|改一下|切换|生成.{0,6}图|做[一张个]+图|替换|补上|加上.{0,4}(?:线|图)|开启|关闭|取消联动|保留.{0,4}图|draw|plot|redraw/i.test(action)) return 'off';
  const computation = /合计|求和|之和|总和|加起来|相差|差距|差值|绝对差|差得|减去|净变化|多出|排[名序]|排个序|从[大小高低多少快慢]到|百分之|占比|sum|rank|difference|gap|share|percent/i.test(question);
  if (computation && /只[回报答给要写]|仅[回报答给要写]|多少|几[个件度]|用顿号|列出|数字|number only/i.test(question)) return 'read';
  return 'auto';
}

export interface ModelTool {
  name: 'draw_chart' | 'draw_diagram' | 'ask_clarification' | 'calculate_chart' | 'transform_chart' | 'query_dataset';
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
  dataset?: DatasetMode;
  /** 本轮向模型提供了计算工具。实际调用由 tool 记录。 */
  calculate?: true;
  transform?: true;
  references?: true;
  skillVariant?: SkillVariant;
  /** 仅按需加载时记录实际选用的模块，不含用户文本或提示正文。 */
  skillModules?: SkillModule[];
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

export type ChatEvent = { type: 'text'; text: string } | { type: 'chart'; view: FigureView; caption: string } | { type: 'trace'; trace: ModelTrace } | { type: 'error'; message: string; feedback?: string; code?: 'multiple-tools' | 'invalid-tool' | 'invalid-reference' } | { type: 'done' };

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

// 裁剪、计算和变换共用原图行号。选区仅决定成员，不能改变行序或丢弃无效项。
export function scopedSeries(chart: ChartData, selection: string[], selected: boolean) {
  const members = selected ? new Set(selection) : undefined;
  const indices: number[] = [];
  for (const [i, label] of chart.labels.entries()) if (!members || members.has(label)) indices.push(i);
  if (!indices.length || (selected && indices.length !== selection.length)) throw new ChartActionError('请先在图上选中有效的分类。');
  const labels = indices.map((i) => chart.labels[i]);
  const series = chart.series.map(({ name, values }) => ({ name, values: indices.map((i) => values[i]) }));
  return { labels, series };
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
