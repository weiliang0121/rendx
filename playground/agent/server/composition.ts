import { readFileSync } from 'node:fs';

import { COMPOSITION_READINGS, compositionReply } from '../src/composition-transport.ts';
import { ChartActionError } from '../src/protocol.ts';
import { DeepSeekError, ModelOutputError, streamDeepSeek } from './deepseek.ts';

import type { compositionRequest } from '../src/composition-transport.ts';
import type { ModelUsage } from '../src/protocol.ts';

type Request = ReturnType<typeof compositionRequest>;

const QUESTIONS = {
  need_part: '请选择一个已有分项，或先在图上点选要核对的分项。',
  need_pair: '请指定表内两个不同的期次，或在图上选择参照期和本期。',
  date: '模型看不到日期标签，请先在页面选择日期，再问这两期的构成。',
  cause: '单凭构成变化无法判断原因。要核对该分项与其余分项的原值变化吗？',
  predict: '现有记录无法预测未来。要比较已经发生的两期吗？',
  period: '不能据此推断固定周期。要检查完整周里哪一天重复出现占比峰值吗？',
  rate: '这里只比较原值差和占比相差的百分点，不计算增长率。想先看哪一项？',
  scope: '暂不支持筛选、聚类或自定义计算。要比较各分项的占比变化吗？',
};

function compositionTool(ids: string[], count: number) {
  return {
    type: 'function',
    function: {
      name: 'read_composition' as const,
      description: '为当前表选择一种读法或澄清原因。读数、排名及标注由宿主计算。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['reading'],
        properties: {
          reading: { type: 'string', enum: [...COMPOSITION_READINGS, 'same', ...Object.keys(QUESTIONS)] },
          part: { type: 'string', enum: ids, description: '只有 part 和 repeat 且指明分项时填写。回指当前分项请省略。' },
          pair: { type: 'string', enum: ['ends', 'swap', 'previous', 'next'], description: '首尾、互换、本期与上期比、下期与本期比。保持原期次时省略。' },
          from: { type: 'integer', minimum: 1, maximum: count, description: '用户指定的参照期序号，从 1 开始。不能和 pair 同用。' },
          to: { type: 'integer', minimum: 1, maximum: count, description: '用户指定的本期序号，从 1 开始。不能和 pair 同用。' },
        },
      },
    },
  };
}

// 只在模型工具边界使用用户看到的第 N 期。交换、相邻和回指由宿主按当前选区还原。
function readTool(input: unknown, { context, schema }: Request, ids: string[]) {
  const invalid = new ChartActionError('请按分项和期次选择一种读法，或提出澄清。');
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !['reading', 'part', 'pair', 'from', 'to'].includes(key))) throw invalid;
  const args = input as Record<string, unknown>;
  const reason = Object.entries(QUESTIONS).find(([key]) => key === args.reading);
  if (reason) {
    if (Object.keys(args).length !== 1) throw invalid;
    return { question: reason[1] };
  }
  const reading = args.reading === 'same' ? context.reading : COMPOSITION_READINGS.find((key) => key === args.reading);
  if (!reading) throw invalid;
  let part: number | undefined;
  if (args.part !== undefined) {
    if ((args.reading !== 'part' && args.reading !== 'repeat') || typeof args.part !== 'string' || !ids.includes(args.part)) throw invalid;
    part = ids.indexOf(args.part);
  } else if (reading === 'part' || reading === 'repeat') part = context.focus;
  let { from, to } = context;
  if (args.pair !== undefined) {
    if ('from' in args || 'to' in args) throw invalid;
    switch (args.pair) {
      case 'ends':
        from = 0;
        to = schema.count - 1;
        break;
      case 'swap':
        [from, to] = [to, from];
        break;
      case 'previous':
        from = to - 1;
        break;
      case 'next':
        from = to;
        to++;
        break;
      default:
        throw invalid;
    }
  } else {
    for (const n of [args.from, args.to]) if (n !== undefined && !Number.isSafeInteger(n)) throw invalid;
    if (typeof args.from === 'number') from = args.from - 1;
    if (typeof args.to === 'number') to = args.to - 1;
  }
  if (from === to || from < 0 || from >= schema.count || to < 0 || to >= schema.count) return { question: QUESTIONS.need_pair };
  return { plan: { from, to, reading, ...(part === undefined ? {} : { part }) } };
}

export async function suggestComposition(request: Request, config: { model: string; apiKey: string }, signal: AbortSignal) {
  const { model } = config;
  let usage: ModelUsage | undefined;
  try {
    const { schema, context, question } = request;
    const ids = schema.fields.map((_, i) => 'f' + (i + 1));
    const fields = schema.fields.map((name, i) => ({ id: ids[i], name }));
    const current = { from: context.from + 1, to: context.to + 1, reading: context.reading, focus: ids[context.focus] };
    const skill = readFileSync(new URL('../../../skills/rendx-visualize/references/composition.md', import.meta.url), 'utf8');
    const call = await streamDeepSeek({
      ...config,
      signal,
      messages: [
        { role: 'system', content: skill },
        { role: 'user', content: JSON.stringify({ question, fields, count: schema.count, context: current }) },
      ],
      tools: [compositionTool(ids, schema.count)],
      onText: () => {},
      onUsage: (value) => {
        usage = value;
      },
    });
    signal.throwIfAborted();
    if (!call || call.tool.name !== 'read_composition') throw new ModelOutputError('invalid-tool');
    return { ...compositionReply(readTool(call.args, request, ids), schema), model, usage };
  } catch (error) {
    const message = signal.aborted ? '读图请求超时，请重试。' : error instanceof DeepSeekError || error instanceof ChartActionError ? error.message : '无法理解这个构成问题，请换个问法。';
    const status = signal.aborted ? 504 : error instanceof DeepSeekError && !(error instanceof ModelOutputError) ? 502 : 422;
    return { status, message, model, usage };
  }
}
