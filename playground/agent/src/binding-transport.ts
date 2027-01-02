import { readDatasetSchema } from '@weiliang0121/rendx-runtime';

import { API_PATH, MAX_PROMPT } from './protocol.ts';

import type { BindingPlan } from './binding.ts';
import type { DatasetSchema } from '@weiliang0121/rendx-runtime';

export const BINDING_PATH = API_PATH + '/binding';
export type BindingReply = { plan: BindingPlan } | { question: string };

function object(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input);
}

// 两端都只使用公开元数据。额外属性（例如宿主行、业务标识和内部注释）不能被序列化给模型。
export function bindingRequest(input: unknown) {
  if (!object(input) || Object.keys(input).some((k) => k !== 'schema' && k !== 'question') || typeof input.question !== 'string' || !input.question.trim() || input.question.length > MAX_PROMPT) throw new Error('请提供字段说明和一个完整的绘图要求。');
  const schema = readDatasetSchema(input.schema);
  if (schema.fields.length > 64 || schema.datasetId.length > 128 || schema.version.length > 128 || schema.fields.some((field) => field.id.length > 64 || field.name.length > 32 || (field.unit?.length ?? 0) > 12)) throw new Error('字段说明超出示例的长度限制。');
  return { schema, question: input.question.trim() };
}

// 服务端没有数据行。先核对工具消息的形状，实际字段绑定和数据校验留给持有快照的宿主。
export function readBindingPlan(input: unknown, schema: DatasetSchema): BindingPlan {
  if (object(input)) {
    const { datasetId, version, label, series, mark, ...other } = input;
    if (!Object.keys(other).length && datasetId === schema.datasetId && version === schema.version && typeof label === 'string' && Array.isArray(series) && series.length >= 1 && series.length <= 4 && series.every((v) => typeof v === 'string') && (mark === 'bar' || mark === 'line' || mark === 'area')) return { datasetId, version, label, series: [...series], mark };
  }
  throw new Error('字段绑定无效或数据版本已变化，请重新选择。');
}

export function bindingReply(input: unknown, schema: DatasetSchema): BindingReply {
  if (object(input) && !('plan' in input) && typeof input.question === 'string' && input.question.trim() && input.question.length <= 300) return { question: input.question.trim() };
  if (object(input) && !('question' in input)) return { plan: readBindingPlan(input.plan, schema) };
  throw new Error('请返回字段绑定或澄清问题。');
}

// 各接口共享同一份输入白名单。渲染意图只出现在回复中，无需发送当前图或原表。
export async function postBinding(path: string, schema: DatasetSchema, question: string, signal: AbortSignal): Promise<unknown> {
  const request = bindingRequest({ schema, question });
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal });
  const result: unknown = await response.json();
  signal.throwIfAborted();
  if (!response.ok) throw new Error(object(result) && typeof result.message === 'string' ? result.message : '无法获取字段绑定，请重试。');
  return result;
}

export async function requestBinding(schema: DatasetSchema, question: string, signal: AbortSignal): Promise<BindingReply> {
  return bindingReply(await postBinding(BINDING_PATH, schema, question, signal), schema);
}
