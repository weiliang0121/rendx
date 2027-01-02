import { MAX_PROMPT } from './protocol.ts';

export const REPLY_KEYS = ['plan', 'question', 'model', 'usage'] as const;

export function isRecord(input: unknown): input is Record<string, unknown> {
  return input !== null && typeof input === 'object' && !Array.isArray(input);
}

export function onlyKeys(input: unknown, keys: readonly string[]): input is Record<string, unknown> {
  return isRecord(input) && Object.keys(input).every((key) => keys.includes(key));
}

export function isPrompt(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= MAX_PROMPT;
}

export function isClarification(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 300 && !/[\r\n]/.test(value);
}

export function isIndex(value: unknown, length: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;
}

// 只发送各工具已校验并重新构造的请求。读取 JSON 期间也可能换表或取消，交回工具解析前再检查一次。
export async function postSpecialist(path: string, request: object, signal: AbortSignal, fallback: string): Promise<unknown> {
  signal.throwIfAborted();
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request), signal });
  const result: unknown = await response.json();
  signal.throwIfAborted();
  if (!response.ok) throw new Error(isRecord(result) && typeof result.message === 'string' ? result.message : fallback);
  return result;
}
