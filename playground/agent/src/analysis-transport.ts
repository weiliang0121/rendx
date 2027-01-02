import { COMPOSITION_READINGS } from './composition-transport.ts';
import { API_PATH, ChartActionError, MAX_PROMPT } from './protocol.ts';
import { validCell } from './table-text.ts';

export const ANALYSIS_PATH = API_PATH + '/analysis';
export const ANALYSIS_READINGS = ['change', 'swing', 'range', 'streak', 'turn', 'overall', 'deviation', 'box', ...COMPOSITION_READINGS] as const;
export type AnalysisReading = (typeof ANALYSIS_READINGS)[number];

export interface AnalysisPlan {
  reading: AnalysisReading;
  field?: number;
  other?: number;
}

export interface AnalysisSchema {
  fields: string[];
  count: number;
  composition: boolean;
}

/** 焦点来自图上实际突出的一列。区间按原表行号计，从 0 开始，包含两端。 */
export interface AnalysisContext {
  reading: AnalysisReading;
  focus: number;
  other?: number;
  start: number;
  end: number;
}

type AnalysisReply = { plan: AnalysisPlan } | { question: string };

export function isCompositionReading(reading: AnalysisReading) {
  return COMPOSITION_READINGS.some((key) => key === reading);
}

export function isRankingReading(reading: AnalysisReading) {
  return isCompositionReading(reading) && reading !== 'part' && reading !== 'repeat';
}

export function isRelationReading(reading: AnalysisReading) {
  return reading === 'overall' || reading === 'deviation';
}

function only(input: unknown, keys: string[]): input is Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  if (keys.some((key) => key in input && !Object.prototype.hasOwnProperty.call(input, key))) return false;
  return Reflect.ownKeys(input).every((key) => typeof key === 'string' && keys.includes(key) && 'value' in Object.getOwnPropertyDescriptor(input, key)!);
}

function index(value: unknown, length: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;
}

function readSchema(input: unknown): AnalysisSchema {
  if (!only(input, ['fields', 'count', 'composition']) || !Array.isArray(input.fields) || input.fields.length < 1 || input.fields.length > 10 || !index(input.count, 61) || input.count < 3 || typeof input.composition !== 'boolean') throw new ChartActionError('请提供 1 至 10 个数值列名、3 至 60 行的总行数和是否可比较构成。');
  const fields: string[] = [];
  if (Reflect.ownKeys(input.fields).length !== input.fields.length + 1) throw new ChartActionError('列名列表只能包含数值列名。');
  for (let i = 0; i < input.fields.length; i++) {
    const name: unknown = Object.getOwnPropertyDescriptor(input.fields, i)?.value;
    if (typeof name !== 'string' || !name || name.trim() !== name || name.length > 40 || !validCell(name) || fields.includes(name)) throw new ChartActionError('请使用非空且不重复的列名，每项最多 40 字。');
    fields.push(name);
  }
  return { fields, count: input.count, composition: input.composition };
}

function readReading(input: unknown, schema: AnalysisSchema) {
  const reading = ANALYSIS_READINGS.find((key) => key === input);
  if (!reading) throw new ChartActionError('请选择已有的读图方式。');
  if (isCompositionReading(reading) && (!schema.composition || schema.fields.length < 2)) throw new ChartActionError('比较构成至少需要两个同单位、可相加的分项。');
  return reading;
}

function readOther(input: Record<string, unknown>, reading: AnalysisReading, field: number, schema: AnalysisSchema): { other?: number } {
  if (isRelationReading(reading)) {
    if (!index(input.other, schema.fields.length) || input.other === field) throw new ChartActionError('请选择两个不同的数值列作为横轴和纵轴。');
    return { other: input.other };
  }
  if ('other' in input) throw new ChartActionError('只有散点图可以指定第二列。');
  return {};
}

export function readAnalysisPlan(input: unknown, source: AnalysisSchema): AnalysisPlan {
  if (!only(input, ['reading', 'field', 'other'])) throw new ChartActionError('读图计划只能选择读法和字段。');
  const schema = readSchema(source);
  const reading = readReading(input.reading, schema);
  if (isRankingReading(reading)) {
    if ('field' in input || 'other' in input) throw new ChartActionError('跨分项比较不能预选字段。');
    return { reading };
  }
  if (!index(input.field, schema.fields.length)) throw new ChartActionError('请选择表中已有的数值列。');
  return { reading, field: input.field, ...readOther(input, reading, input.field, schema) };
}

// 仅发送字段说明、当前图的选择和问题。行标签、观测值和计算结果留在宿主。
export function analysisRequest(input: unknown) {
  if (!only(input, ['schema', 'context', 'question']) || typeof input.question !== 'string' || !input.question.trim() || input.question.length > MAX_PROMPT) throw new ChartActionError('请提供字段说明、当前选择和本轮问题。');
  const schema = readSchema(input.schema);
  const context = input.context;
  if (!only(context, ['reading', 'focus', 'other', 'start', 'end']) || !index(context.focus, schema.fields.length)) throw new ChartActionError('请提供图上当前突出的数值列。');
  const { focus, start, end } = context;
  if (!index(start, schema.count) || !index(end, schema.count) || end - start < 2) throw new ChartActionError('请在表内选择至少连续三行。');
  const reading = readReading(context.reading, schema);
  return { schema, context: { reading, focus, start, end, ...readOther(context, reading, focus, schema) }, question: input.question.trim() };
}

export function analysisReply(input: unknown, schema: AnalysisSchema): AnalysisReply {
  if (only(input, ['plan', 'question', 'model', 'usage'])) {
    if (!('question' in input)) return { plan: readAnalysisPlan(input.plan, schema) };
    if (!('plan' in input) && typeof input.question === 'string' && input.question.trim() && input.question.length <= 300 && !/[\r\n]/.test(input.question)) return { question: input.question.trim() };
  }
  throw new ChartActionError('请返回一份读图计划或一个澄清问题。');
}

export async function requestAnalysis(schema: AnalysisSchema, context: AnalysisContext, question: string, signal: AbortSignal): Promise<AnalysisReply> {
  const request = analysisRequest({ schema, context, question });
  signal.throwIfAborted();
  const response = await fetch(ANALYSIS_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal });
  const result: unknown = await response.json();
  signal.throwIfAborted();
  if (!response.ok) throw new Error(result && typeof result === 'object' && 'message' in result && typeof result.message === 'string' ? result.message : '读图请求失败，请稍后重试。');
  return analysisReply(result, request.schema);
}
