import { API_PATH, MAX_BODY_BYTES, MAX_HISTORY, readClarification } from './protocol';
import { matchesRepair, validTrace, validView } from './session';

import type { ChatEvent, ChatMessage, ChatRequest, FigureView, ModelTrace } from './protocol';

// 旧对话按问答成对移除，始终保留当前图表、选区和最新问题。
export function nextRequest(history: ChatMessage[], text: string, view?: FigureView, options?: Pick<ChatRequest, 'skill' | 'feedback' | 'repair'>): ChatRequest {
  const messages: ChatMessage[] = [...history, { role: 'user', content: text }];
  const encoder = new TextEncoder();
  const request = { messages, view, ...options };
  while (messages.length > 1 && (messages.length > MAX_HISTORY || encoder.encode(JSON.stringify(request)).byteLength > MAX_BODY_BYTES)) {
    messages.splice(0, 2);
  }
  return request;
}

export async function getModel() {
  if (!import.meta.env.DEV) return null;
  try {
    const response = await fetch(API_PATH);
    const data = await response.json();
    return response.ok && typeof data.model === 'string' ? (data.model as string) : null;
  } catch {
    return null;
  }
}

export class ChatError extends Error {
  readonly feedback?: string;
  constructor(message: string, feedback?: string) {
    super(message);
    this.feedback = feedback;
  }
}

// 只有纠错进度后面可以再有一条记录，两条记录必须指向同一次失败。
function continuesRepair(previous: ModelTrace, next: ModelTrace) {
  const first = previous.repair;
  const last = next.repair;
  if (!first || previous.tool || !last || previous.model !== next.model || previous.skill !== next.skill) return false;
  if (first.usage?.input !== last.usage?.input || first.usage?.output !== last.usage?.output || first.usage?.total !== last.usage?.total) return false;
  return first.tool.name === last.tool.name && first.tool.arguments === last.tool.arguments && first.reason === last.reason;
}

// 文字逐段显示，绘图结果等到整轮成功后再挂载。中途取消不会写入下一轮。
export async function chat(request: ChatRequest, signal: AbortSignal, onText: (text: string) => void, onTrace?: (trace: ModelTrace) => void) {
  const response = await fetch(API_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok || !response.body) {
    const error = await response.json().catch(() => null);
    throw new ChatError(error?.message || '本地对话服务未连接。');
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  let result: Extract<ChatEvent, { type: 'chart' }> | undefined;
  let hasText = false;
  let question: string | undefined;
  let trace: ModelTrace | undefined;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      const lines = (pending + value).split('\n');
      pending = lines.pop()!;
      for (const line of lines) {
        signal.throwIfAborted();
        if (!line.trim()) continue;
        const event: ChatEvent = JSON.parse(line);
        if (event.type === 'error') throw new ChatError(event.message, event.feedback);
        if (event.type === 'trace') {
          if (!validTrace(event.trace) || (event.trace.repair && (!request.repair || result))) throw new ChatError('绘图记录无效，已保留原图。');
          if (trace && !continuesRepair(trace, event.trace)) throw new ChatError('绘图记录无效，已保留原图。');
          trace = event.trace;
          if (trace.tool?.name === 'ask_clarification') {
            if (result) throw new ChatError('澄清问题不能同时绘图，已保留原图。');
            // 工具调用前的流式文字是草稿，不能代替随后单独发送的完整问题。
            question = readClarification(trace.tool);
            hasText = false;
          }
          onTrace?.(trace);
        }
        if (event.type === 'text') {
          if (question && (hasText || event.text !== question)) throw new ChatError('澄清问题与记录不符，已保留原图。');
          hasText ||= !!event.text.trim();
          onText(event.text);
        } else if (event.type === 'chart') {
          if (question || result || !validView(event.view) || typeof event.caption !== 'string' || !event.caption.trim()) throw new ChatError('绘图回复无效，已保留原图。');
          result = event;
        } else if (event.type === 'done') {
          if (!hasText && !result) throw new ChatError('回复中断，请重试。');
          if (trace && !matchesRepair(trace, result?.view)) throw new ChatError('纠错结果无效，已保留原图。');
          return result;
        }
      }
    }
    throw new ChatError('回复中断，请重试。');
  } finally {
    await reader.cancel().catch(() => {});
  }
}
