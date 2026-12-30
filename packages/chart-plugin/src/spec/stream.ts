import { CHART_ID_PATTERN } from '../internal/id';

import { tryParse } from './input';
import { chartPatchSchema } from './patch';
import { chartRequestSchema } from './request';
import { chartSpecSchema, choice, freeze, object } from './schema';
import { createChartSession } from './session';

import type { ChartPatch } from './patch';
import type { ChartRequest, ChartRequestOptions } from './request';
import type { ChartSession } from './session';

export type ChartStreamEvent = { op: 'create'; id: string; spec: ChartRequest } | { op: 'patch'; id: string; patch: ChartPatch } | { op: 'done'; id: string };

export interface ChartStreamError {
  /** 从 1 开始的物理行号，空行也计数。 */
  readonly line: number;
  readonly path: string;
  readonly message: string;
}

export interface ChartStreamOptions extends ChartRequestOptions {
  /** 续写已创建的具名会话时，从 patch 开始。size 和 datasets 仅在 create 时使用。 */
  readonly session?: ChartSession;
  /** 每行最多缓存的 UTF-16 码元数，默认 1,048,576。 */
  readonly maxLineLength?: number;
  readonly onChange?: (session: ChartSession, op: ChartStreamEvent['op']) => void;
  readonly onError: (error: ChartStreamError) => void;
}

export interface ChartStream {
  readonly session: ChartSession | undefined;
  readonly status: 'pending' | 'active' | 'done' | 'cancelled' | 'failed';
  /** 按接收顺序传入任意长度的文本或 UTF-8 字节，完整行同步生效。 */
  write(chunk: string | Uint8Array): void;
  /** 传输结束，处理没有换行符的最后一行。未收到 done 时报告截断。 */
  end(): void;
  /** 丢弃未完成的输入，已经生效的会话可以继续使用。 */
  cancel(): void;
}

function createEventSchema() {
  // 两套声明中的 $ref 均指向根级 $defs，避免在三个事件中重复定义类型。
  const { $schema, $defs, ...spec } = chartRequestSchema;
  const { properties, not } = chartPatchSchema;
  const patch = { ...object(properties), not };
  const id = chartSpecSchema.properties.id;
  return freeze({
    $schema,
    $defs,
    title: 'Rendx ChartStreamEvent',
    oneOf: [object({ op: choice('create'), id, spec }, 'op', 'id', 'spec'), object({ op: choice('patch'), id, patch }, 'op', 'id', 'patch'), object({ op: choice('done'), id }, 'op', 'id')],
  });
}

/** 每行独立的 JSON Schema。行间顺序和会话 id 由接收器校验。 */
export const chartStreamEventSchema = /* @__PURE__ */ createEventSchema();

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 一个接收器只绑定一张图。消息边界由换行符决定，与网络分块无关。 */
export function createChartStream(options: ChartStreamOptions): ChartStream {
  const { maxLineLength = 1048576, onError, onChange } = options;
  let session = options.session;
  if (session && !session.request.id) throw new TypeError('session requires a chart id');
  if (!Number.isSafeInteger(maxLineLength) || maxLineLength < 1) throw new RangeError('maxLineLength must be a positive safe integer');
  let status: ChartStream['status'] = session ? 'active' : 'pending';
  const open = () => status === 'pending' || status === 'active';
  let line = 1;
  let buffer = '';
  let skipping = false;
  let decoder: TextDecoder | undefined;
  const report = (path: string, message: string) => onError({ line, path, message });

  function accept(text: string) {
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {
      return report('$', 'expected a JSON object');
    }
    if (!record(event)) return report('$', 'expected a JSON object');
    const { op, id, spec, patch } = event;
    if (op !== 'create' && op !== 'patch' && op !== 'done') return report('op', 'expected create, patch or done');
    if (typeof id !== 'string' || !CHART_ID_PATTERN.test(id) || (session && session.request.id !== id)) return report('id', 'expected the chart id for this stream');
    const payload = op === 'create' ? 'spec' : op === 'patch' ? 'patch' : undefined;
    for (const key of Object.keys(event)) if (key !== 'op' && key !== 'id' && key !== payload) return report(key, 'unexpected event field');

    if (op === 'create') {
      if (session) return report('op', 'chart already created');
      if (!record(spec)) return report('spec', 'expected a chart request');
      if (spec.id !== undefined && spec.id !== id) return report('spec.id', 'must match event id');
      const result = tryParse(() => createChartSession({ ...spec, id }, options));
      if (!result.success) return report(result.error.path === '$' ? 'spec' : 'spec.' + result.error.path, result.error.message);
      session = result.data;
      status = 'active';
    } else {
      if (!session) return report('op', 'expected create first');
      if (op === 'done') status = 'done';
      else {
        if (!record(patch)) return report('patch', 'expected a chart patch');
        const result = session.safeUpdate(patch);
        if (!result.success) return report(result.error.path === '$' ? 'patch' : 'patch.' + result.error.path, result.error.message);
      }
    }
    onChange?.(session, op);
  }

  function skip(message: string) {
    skipping = true;
    buffer = '';
    decoder = undefined;
    report('$', message);
  }

  function finishLine() {
    const text = buffer.trim();
    buffer = '';
    if (!skipping && text) accept(text);
    skipping = false;
    line++;
  }

  // 先找 LF，再解码。这样一行存在损坏的 UTF-8 时仍能从下一行恢复。
  function append(chunk: string | Uint8Array, start: number, end: number, more: boolean) {
    if (skipping) return;
    // UTF-8 每个 UTF-16 码元最多占 3 字节。为可选的 BOM 和 CRLF 中的 CR 留足空间。
    const remaining = maxLineLength + 1 - buffer.length;
    if (end - start > (typeof chunk === 'string' ? remaining : 3 * remaining + 3)) return skip('line exceeds maxLineLength');
    try {
      if (typeof chunk === 'string') {
        if (decoder) buffer += decoder.decode();
        buffer += chunk.slice(start, end);
      } else {
        decoder ??= new TextDecoder('utf-8', { fatal: true });
        buffer += decoder.decode(chunk.subarray(start, end), { stream: more });
      }
    } catch {
      return skip('invalid UTF-8');
    }
    if (buffer.length > maxLineLength && !(buffer.length === maxLineLength + 1 && buffer.endsWith('\r'))) skip('line exceeds maxLineLength');
  }

  return {
    get session() {
      return session;
    },
    get status() {
      return status;
    },
    write(chunk) {
      let start = 0;
      while (open() && start < chunk.length) {
        const lf = typeof chunk === 'string' ? chunk.indexOf('\n', start) : chunk.indexOf(10, start);
        append(chunk, start, lf < 0 ? chunk.length : lf, lf < 0);
        if (lf < 0) break;
        finishLine();
        start = lf + 1;
      }
    },
    end() {
      if (!open()) return;
      append('', 0, 0, false);
      if (buffer || skipping) finishLine();
      if (open()) {
        status = 'failed';
        report('op', 'stream ended before done');
      }
    },
    cancel() {
      if (!open()) return;
      status = 'cancelled';
      buffer = '';
      decoder = undefined;
    },
  };
}
