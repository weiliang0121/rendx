import { TEMPERATURE_DAYS } from './hourly-calendar.ts';
import { API_PATH, ChartActionError, MAX_PROMPT } from './protocol.ts';

export const HOURLY_PATH = API_PATH + '/hourly';
const PATTERN_INTENTS = ['patterns', 'isolated', 'sustained', 'recurring'] as const;
export const HOURLY_INTENTS = ['overview', 'median', 'spread', 'outliers', 'explain', 'compare', 'evidence', 'guide', ...PATTERN_INTENTS] as const;
export const HOURLY_MARKS = ['line', 'bar', 'area'] as const;
export const HOURLY_SIDES = ['high', 'low'] as const;
export type HourlyIntent = (typeof HOURLY_INTENTS)[number];

export function isPatternIntent(intent: HourlyIntent): intent is (typeof PATTERN_INTENTS)[number] {
  return PATTERN_INTENTS.some((candidate) => candidate === intent);
}

export interface HourlyPlan {
  intent: HourlyIntent;
  hour?: number;
  other?: number;
  mark?: (typeof HOURLY_MARKS)[number];
  /** 仅在提问明确限定单一方向时保留，不从实际命中的读数推断。 */
  side?: (typeof HOURLY_SIDES)[number];
}

export interface HourlyContext extends HourlyPlan {
  day: string;
}

type HourlyReply = { plan: HourlyPlan } | { question: string };

function only(input: unknown, keys: string[]): input is Record<string, unknown> {
  return !!input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every((key) => keys.includes(key));
}

function readHour(value: unknown) {
  if (value === undefined) return;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 23) return value;
  throw new ChartActionError('请用 0 到 23 的整数指定小时。');
}

function readIntent(value: unknown): HourlyIntent {
  const intent = HOURLY_INTENTS.find((candidate) => candidate === value);
  if (!intent) throw new ChartActionError('请选择支持的箱线图读法。');
  return intent;
}

function patternOptions(intent: HourlyIntent, input: Record<string, unknown>) {
  const options: Pick<HourlyPlan, 'mark' | 'side'> = {};
  if (input.mark !== undefined) {
    const mark = HOURLY_MARKS.find((candidate) => candidate === input.mark);
    if (!isPatternIntent(intent) || !mark) throw new ChartActionError('只有标注温度模式时才能选择折线图、柱状图或面积图。');
    options.mark = mark;
  }
  if (input.side !== undefined) {
    const side = HOURLY_SIDES.find((candidate) => candidate === input.side);
    if (!isPatternIntent(intent) || !side) throw new ChartActionError('只有标注温度模式时才能指定偏高或偏低。');
    options.side = side;
  }
  return options;
}

// 只复制页面可公开的选区，禁止连同原始记录、计算结果或历史问题一起发送。
export function hourlyRequest(input: unknown): { question: string; context: HourlyContext } {
  if (!only(input, ['question', 'context']) || typeof input.question !== 'string' || !input.question.trim() || input.question.length > MAX_PROMPT) throw new ChartActionError('请提供一个完整的冷库温度问题。');
  const { context } = input;
  if (!only(context, ['day', 'intent', 'hour', 'other', 'mark', 'side']) || typeof context.day !== 'string' || (context.day !== 'all' && !TEMPERATURE_DAYS.includes(context.day))) throw new ChartActionError('请使用页面提供的日期范围。');
  const selected: HourlyContext = { day: context.day, intent: readIntent(context.intent) };
  const hour = readHour(context.hour);
  const other = readHour(context.other);
  if (other !== undefined && isPatternIntent(selected.intent)) throw new ChartActionError('标注温度模式时无需指定参照小时。');
  if (other !== undefined && (hour === undefined || hour === other)) throw new ChartActionError('请选中两个不同的小时。');
  if (hour !== undefined) selected.hour = hour;
  if (other !== undefined) selected.other = other;
  return { question: input.question.trim(), context: { ...selected, ...patternOptions(selected.intent, context) } };
}

// 模型有时自行把「前一个小时」补成 23 时。已识别为比较后，时间关系由宿主求值。
// 如果一句话还给了多个钟点，不能确定哪一个才是基准，保留原图等待澄清。
function comparisonHours(question: string, context: HourlyContext, hour?: number, other?: number) {
  const source = question.normalize('NFKC');
  const relative = /(?:前[一1]个?|上(?:[一1]个?|个)?)\s*(?:小时|钟头)|\b(?:previous|preceding|prior) hour\b/i;
  if (!relative.test(source)) {
    // 只有两个明确的 24 小时制钟点和唯一的参照声明时，才按原文锁定比较方向。
    const references = [...source.matchAll(/(?:以|将|拿|用)\s*(\d{1,2})\s*(?:点|时|:00)\s*(?:作|做)?为(?:参照|基准|对照)/g)];
    if (references.length === 1 && !/不|别|排除|中午|午后|下午|晚上|凌晨|早上|上午|午夜/.test(source)) {
      const times = new Set([...source.matchAll(/\d+\s*(?:点|时|:00)/g)].map((m) => parseInt(m[0], 10)));
      const baseline = Number(references[0][1]);
      if (times.size === 2 && times.delete(baseline)) return { hour: readHour([...times][0]), other: readHour(baseline) };
    }
    return { hour: hour ?? context.hour, other };
  }
  const clocks = source.replace(relative, '').match(/(?:[0-9]{1,2}|[零〇一二两三四五六七八九十]+)\s*(?:点|时|:00)|\b\d{1,2}\s*(?:am|pm)\b/gi);
  if (clocks && clocks.length > 1) return {};
  return { hour: clocks ? hour : context.hour, other: undefined };
}

export function hourlyReply(input: unknown, context: HourlyContext, question = ''): HourlyReply {
  if (!only(input, ['plan', 'question', 'model', 'usage'])) throw new ChartActionError('请返回一份读图计划或澄清问题。');
  if (!('plan' in input) && typeof input.question === 'string' && input.question.trim() && input.question.length <= 300 && !/[\r\n]/.test(input.question)) return { question: input.question.trim() };
  if ('question' in input || !only(input.plan, ['intent', 'hour', 'other', 'mark', 'side'])) throw new ChartActionError('请只指定读图方式、所需小时、图形和偏离方向。');
  const intent = readIntent(input.plan.intent);
  const hour = readHour(input.plan.hour);
  const other = readHour(input.plan.other);
  const options = patternOptions(intent, input.plan);
  if (intent !== 'compare' && other !== undefined) throw new ChartActionError('只有比较两个小时才能指定参照小时。');
  if (intent === 'recurring' && context.day !== 'all') return { question: '跨日重复至少需要 3 天的记录。请先在页面选择全部日期。' };
  if (intent === 'overview' || intent === 'guide' || intent === 'evidence') {
    if (hour !== undefined) throw new ChartActionError('概览、读图说明和当前依据无需指定小时。');
    if (intent === 'evidence' && context.hour === undefined) return { question: '请先在图上选中要核对记录的小时。' };
    return { plan: { intent } };
  }
  // 问题明确回指所选小时，工具却省略了小时，不能悄悄改为查找全天。
  if (isPatternIntent(intent) && hour === undefined && /这个小时|该小时|当前小时|选中的?小时|这个时段|这里/.test(question) && !/全天|全部小时|所有小时|哪个小时/.test(question)) {
    if (context.hour === undefined) return { question: '要看哪个小时？请先在图上选择一个箱体。' };
    return { plan: { intent, hour: context.hour, ...options } };
  }
  // 没有指定小时和回指时，在全天查找。
  if (intent !== 'explain' && intent !== 'compare') return { plan: { intent, ...(hour !== undefined && { hour }), ...options } };
  const { hour: target, other: baseline } = intent === 'compare' ? comparisonHours(question, context, hour, other) : { hour: hour ?? readHour(context.hour), other: undefined };
  if (target === undefined) return { question: '想看哪个小时？可以在图上选择，也可以直接告诉我。' };
  if (intent === 'explain') return { plan: { intent, hour: target } };
  if (baseline === target) throw new ChartActionError('请比较两个不同的小时。');
  if (baseline === undefined && target === 0) return { question: '当天 0 时没有前一小时，想和几点比较？' };
  return { plan: { intent, hour: target, other: baseline ?? target - 1 } };
}

export async function requestHourly(question: string, context: HourlyContext, signal: AbortSignal): Promise<HourlyReply> {
  const request = hourlyRequest({ question, context });
  const response = await fetch(HOURLY_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal });
  const result: unknown = await response.json();
  signal.throwIfAborted();
  if (!response.ok) throw new Error(result && typeof result === 'object' && 'message' in result && typeof result.message === 'string' ? result.message : '无法读取冷库温度问题，请重试。');
  return hourlyReply(result, request.context, request.question);
}
