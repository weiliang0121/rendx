import { ChartActionError } from './protocol.ts';
import { REPLY_KEYS, isClarification, isPrompt, isRecord } from './specialist-transport.ts';
import { validCell } from './table-text.ts';

// 导入表格的读图请求可跨窗口传递。只读自有数据属性，避免访问器或原型提供字段。
export function onlyDataKeys(input: unknown, keys: readonly string[]): input is Record<string, unknown> {
  if (!isRecord(input)) return false;
  if (keys.some((key) => key in input && !Object.prototype.hasOwnProperty.call(input, key))) return false;
  return Reflect.ownKeys(input).every((key) => typeof key === 'string' && keys.includes(key) && 'value' in Object.getOwnPropertyDescriptor(input, key)!);
}

export function readFieldNames(input: unknown[], message: string) {
  const fields: string[] = [];
  for (let i = 0; i < input.length; i++) {
    const name: unknown = Object.getOwnPropertyDescriptor(input, i)?.value;
    if (typeof name !== 'string' || !name || name.trim() !== name || name.length > 40 || !validCell(name) || fields.includes(name)) throw new ChartActionError(message);
    fields.push(name);
  }
  return fields;
}

export function readTableRequest(input: unknown, message: string) {
  if (!onlyDataKeys(input, ['schema', 'context', 'question']) || !isPrompt(input.question)) throw new ChartActionError(message);
  return { schema: input.schema, context: input.context, question: input.question.trim() };
}

export function readTableReply<T>(input: unknown, readPlan: (plan: unknown) => T, message: string): { plan: T } | { question: string } {
  if (onlyDataKeys(input, REPLY_KEYS)) {
    if (!('question' in input)) return { plan: readPlan(input.plan) };
    if (!('plan' in input) && isClarification(input.question)) return { question: input.question.trim() };
  }
  throw new ChartActionError(message);
}
