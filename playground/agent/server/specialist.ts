import { readFileSync } from 'node:fs';

import { ChartActionError } from '../src/protocol.ts';
import { DeepSeekError, ModelOutputError, streamDeepSeek } from './deepseek.ts';

import type { ModelUsage } from '../src/protocol.ts';

export interface SpecialistConfig {
  model: string;
  apiKey: string;
}

interface SpecialistErrors {
  fallback: string;
  timeout?: string;
  showActionErrors?: boolean;
}

interface SpecialistRequest<Reply> {
  system: string;
  user: string;
  tools: Parameters<typeof streamDeepSeek>[0]['tools'];
  reply: (call: NonNullable<Awaited<ReturnType<typeof streamDeepSeek>>>) => Reply;
}

type SpecialistResult<Reply> = { model: string; usage: ModelUsage | undefined } & ((Reply & { status?: never }) | { status: 422 | 502 | 504; message: string });

export function readReference(name: 'analysis' | 'composition' | 'relation' | 'hourly' | 'binding' | 'visual' | 'insight' | 'brief' | 'presentation') {
  return readFileSync(new URL('../../../skills/rendx-visualize/references/' + name + '.md', import.meta.url), 'utf8');
}

// 每次只接受本轮声明的工具。提示词读取、参数校验也可能失败，都在同一处处理错误和用量。
export async function runSpecialist<Reply extends object>(config: SpecialistConfig, signal: AbortSignal, errors: SpecialistErrors, prepare: () => SpecialistRequest<Reply>): Promise<SpecialistResult<Reply>> {
  const { model } = config;
  let usage: ModelUsage | undefined;
  try {
    signal.throwIfAborted();
    const { system, user, tools, reply } = prepare();
    const call = await streamDeepSeek({
      ...config,
      signal,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      tools,
      onText: () => {},
      onUsage: (value) => {
        usage = value;
      },
    });
    signal.throwIfAborted();
    if (!call || !tools.some((tool) => tool.function.name === call.tool.name)) throw new ModelOutputError('invalid-tool');
    return { ...reply(call), model, usage };
  } catch (error) {
    if (signal.aborted) return { status: 504, message: errors.timeout ?? '读图请求超时，请重试。', model, usage };
    const status = error instanceof DeepSeekError && !(error instanceof ModelOutputError) ? 502 : 422;
    const message = error instanceof DeepSeekError || (errors.showActionErrors !== false && error instanceof ChartActionError) ? error.message : errors.fallback;
    return { status, message, model, usage };
  }
}
