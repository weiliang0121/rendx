import type { ModelTrace } from '../src/protocol.ts';

type ToolName = NonNullable<ModelTrace['tool']>['name'] | 'bind_chart' | 'read_hourly' | 'read_relation' | 'read_composition' | 'read_analysis';

interface DeepSeekOptions<Name extends ToolName> {
  apiKey: string;
  model: string;
  messages: { role: 'user' | 'assistant' | 'system'; content: string }[];
  tools: { function: { name: Name } }[];
  signal: AbortSignal;
  onText: (text: string) => void;
  onUsage?: (usage: NonNullable<ModelTrace['usage']>) => void;
}

export class DeepSeekError extends Error {}

/** 模型给出了无法交付的工具调用，与服务不可用、回复中断分开处理。 */
export class ModelOutputError extends DeepSeekError {
  readonly code: 'multiple-tools' | 'invalid-tool';

  constructor(code: ModelOutputError['code']) {
    super(code === 'multiple-tools' ? '模型一次返回了多个绘图操作，请拆成两步再试。' : '模型返回的绘图操作无效，请重试。');
    this.code = code;
  }
}

const HTTP_ERRORS: Record<number, string> = {
  400: 'DeepSeek 无法处理请求，请检查模型配置或缩短对话。',
  401: 'DeepSeek 认证失败，请检查服务端 API 密钥。',
  402: 'DeepSeek 账户余额不足，请充值后重试。',
  403: 'DeepSeek 拒绝访问，请检查服务端权限。',
  422: 'DeepSeek 请求参数无效，请检查模型和工具配置。',
  429: '请求过于频繁，请稍后重试。',
  500: 'DeepSeek 服务异常，请稍后重试。',
  503: 'DeepSeek 服务繁忙，请稍后重试。',
};

// SSE 的事件边界与网络分片无关，中文字符也可能跨分片。
async function* readEvents(body: NonNullable<Response['body']>, signal: AbortSignal) {
  const reader = body.pipeThrough(new TextDecoderStream('utf-8', { fatal: true }), { signal }).getReader();
  let pending = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      const events = (pending + value).split(/\r?\n\r?\n/);
      pending = events.pop()!;
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (data) yield data;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function readCompletion<Name extends ToolName>(body: NonNullable<Response['body']>, { tools, onText, onUsage, signal }: DeepSeekOptions<Name>): Promise<{ tool: { name: Name; arguments: string }; args: unknown } | undefined> {
  let hasText = false;
  let finish: string | undefined;
  let toolId: string | undefined;
  let toolName = '';
  let args = '';
  let hasCall = false;
  let usage: ModelTrace['usage'];
  const invalid = new DeepSeekError('DeepSeek 返回的内容格式无效，请重试。');

  for await (const data of readEvents(body, signal)) {
    signal.throwIfAborted();
    if (data === '[DONE]') {
      // 收齐结束原因和流结束标记后才交出完整的绘图参数。
      if (finish === 'stop' && hasText && !hasCall) {
        if (usage) onUsage?.(usage);
        return undefined;
      }
      const name = tools.find((tool) => tool.function.name === toolName)?.function.name;
      if (finish === 'tool_calls') {
        if (!name) throw new ModelOutputError('invalid-tool');
        let parsed: unknown;
        try {
          parsed = JSON.parse(args);
        } catch {
          throw new ModelOutputError('invalid-tool');
        }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          if (usage) onUsage?.(usage);
          return { tool: { name, arguments: args }, args: parsed };
        }
        throw new ModelOutputError('invalid-tool');
      }
      throw invalid;
    }

    const event = JSON.parse(data);
    if (event.error || !Array.isArray(event.choices)) throw invalid;
    // 用量可能附在最后一段正文，也可能单独到达。只保留完整的公开计数。
    if (event.usage) {
      const { prompt_tokens: input, completion_tokens: output, total_tokens: total } = event.usage;
      if ([input, output, total].every((value) => Number.isSafeInteger(value) && value >= 0)) usage = { input, output, total };
      if (!event.choices.length) continue;
    }
    if (finish || event.choices.length !== 1) throw invalid;

    const { index, delta, finish_reason: reason } = event.choices[0];
    if (index !== undefined && index !== 0) throw invalid;
    if (delta?.content) {
      if (typeof delta.content !== 'string') throw invalid;
      hasText ||= !!delta.content.trim();
      onText(delta.content);
    }
    const calls = delta?.tool_calls ?? [];
    if (!Array.isArray(calls)) throw invalid;
    if (calls.length > 1) throw new ModelOutputError('multiple-tools');
    if (calls.length) {
      const [call] = calls;
      if (call?.index === 1 || (call?.id && toolId && call.id !== toolId)) throw new ModelOutputError('multiple-tools');
      if (call?.index !== 0 || (call.id != null && typeof call.id !== 'string')) throw invalid;
      if (call.type && call.type !== 'function') throw invalid;
      const name = call.function?.name ?? '';
      const fragment = call.function?.arguments ?? '';
      if (typeof name !== 'string' || typeof fragment !== 'string') throw invalid;
      hasCall = true;
      toolId ||= call.id;
      toolName += name;
      args += fragment;
    }
    if (reason === 'length') throw new DeepSeekError('回复过长，已被截断。请减少数据或简化请求。');
    if (reason != null) finish = reason;
  }
  throw new DeepSeekError('DeepSeek 回复中断，请重试。');
}

export async function streamDeepSeek<Name extends ToolName>(options: DeepSeekOptions<Name>) {
  const { apiKey, model, messages, tools, signal } = options;
  try {
    signal.throwIfAborted();
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, messages, tools, tool_choice: 'auto', thinking: { type: 'disabled' }, stream: true, stream_options: { include_usage: true }, max_tokens: 3072 }),
      signal,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      throw new DeepSeekError(HTTP_ERRORS[response.status] ?? 'DeepSeek 请求失败，请稍后重试。');
    }
    const result = await readCompletion(response.body, options);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof DeepSeekError) throw error;
    if (error instanceof SyntaxError) throw new DeepSeekError('DeepSeek 返回的 JSON 格式无效，请重试。');
    throw new DeepSeekError('无法读取 DeepSeek 回复，请检查网络后重试。');
  }
}
