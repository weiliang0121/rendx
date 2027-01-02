import { API_PATH, ChartActionError } from './protocol.ts';
import { isIndex, postSpecialist } from './specialist-transport.ts';
import { onlyDataKeys, readFieldNames, readTableReply, readTableRequest } from './table-transport.ts';

export const COMPOSITION_PATH = API_PATH + '/composition';
export const COMPOSITION_READINGS = ['shift', 'gain', 'loss', 'largest', 'volume', 'part', 'repeat'] as const;

export interface CompositionSchema {
  fields: string[];
  count: number;
}

export interface CompositionPlan {
  from: number;
  to: number;
  reading: (typeof COMPOSITION_READINGS)[number];
  part?: number;
}

/** 排名问题的计划没有 part，实际突出哪一项要从宿主的计算结果读取。 */
export interface CompositionContext {
  from: number;
  to: number;
  reading: CompositionPlan['reading'];
  focus: number;
}

type CompositionReply = { plan: CompositionPlan } | { question: string };

function readSchema(input: unknown): CompositionSchema {
  if (!onlyDataKeys(input, ['fields', 'count']) || !Array.isArray(input.fields) || input.fields.length < 2 || input.fields.length > 10 || !isIndex(input.count, 61) || input.count < 2) throw new ChartActionError('请提供 2 至 10 个分项名和 2 至 60 期的总期数。');
  const fields = readFieldNames(input.fields, '请使用非空且不重复的分项名，每项最多 40 字。');
  return { fields, count: input.count };
}

function comparison({ from, to, reading }: Record<string, unknown>, schema: CompositionSchema) {
  if (!isIndex(from, schema.count) || !isIndex(to, schema.count) || from === to) throw new ChartActionError('请选择表内两个不同的期次。');
  const mode = COMPOSITION_READINGS.find((key) => key === reading);
  if (!mode) throw new ChartActionError('请使用已有的构成解读方式。');
  return { from, to, reading: mode };
}

export function readCompositionPlan(input: unknown, schema: CompositionSchema): CompositionPlan {
  if (!onlyDataKeys(input, ['from', 'to', 'reading', 'part'])) throw new ChartActionError('构成解读只能选择期次、读法和分项。');
  const plan = comparison(input, schema);
  if (plan.reading === 'part' || plan.reading === 'repeat') {
    if (!isIndex(input.part, schema.fields.length)) throw new ChartActionError('请选择表中已有的分项。');
    return { ...plan, part: input.part };
  }
  if ('part' in input) throw new ChartActionError('跨分项比较不接受预先指定的分项。');
  return plan;
}

// 宿主只交出期数和顺序，不交出标签与分项数值。校验后逐字段复制，避免隐式带入原表。
export function compositionRequest(input: unknown) {
  const request = readTableRequest(input, '请提供分项说明、当前选择和本轮问题。');
  const schema = readSchema(request.schema);
  const context = request.context;
  if (!onlyDataKeys(context, ['from', 'to', 'reading', 'focus']) || !isIndex(context.focus, schema.fields.length)) throw new ChartActionError('请提供图上当前的分项和期次。');
  return { schema, context: { ...comparison(context, schema), focus: context.focus }, question: request.question };
}

export function compositionReply(input: unknown, schema: CompositionSchema): CompositionReply {
  return readTableReply(input, (plan) => readCompositionPlan(plan, schema), '请返回一份构成解读计划或一个澄清问题。');
}

export async function requestComposition(schema: CompositionSchema, context: CompositionContext, question: string, signal: AbortSignal): Promise<CompositionReply> {
  const request = compositionRequest({ schema, context, question });
  const result = await postSpecialist(COMPOSITION_PATH, request, signal, '构成解读请求失败，请稍后重试。');
  return compositionReply(result, request.schema);
}
