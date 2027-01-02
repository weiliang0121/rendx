import { readFileSync } from 'node:fs';

import { HOURLY_VERSION, TEMPERATURE_DAYS } from '../src/hourly-calendar.ts';
import { HOURLY_INTENTS, HOURLY_MARKS, HOURLY_SIDES, hourlyReply, isPatternIntent } from '../src/hourly-transport.ts';
import { ChartActionError } from '../src/protocol.ts';
import { DeepSeekError, ModelOutputError, streamDeepSeek } from './deepseek.ts';

import type { HourlyContext, hourlyRequest } from '../src/hourly-transport.ts';
import type { ModelUsage } from '../src/protocol.ts';

// 澄清也只允许选择已有文案，模型没有传入自由文本结论的通道。
const QUESTIONS = {
  need_hour: '请指定要看的小时，或先在图上选中一个箱体。',
  need_pair: '想比较哪两个小时？也可以选中一个小时，再和前一小时比较。',
  cause: '单看温度记录无法判断原因。要查看离群点的时间和原始读数吗？',
  scope: '这里只能按小时查看当前日期范围内的冷库温度。要看全天分布，还是某个小时？',
};

const HOUR = { type: 'integer', minimum: 0, maximum: 23 };
const TOOL = {
  type: 'function',
  function: {
    name: 'read_hourly' as const,
    description: '只选择一种按小时读图方式或澄清原因。宿主计算并呈现所有读数。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['intent'],
      properties: {
        intent: { type: 'string', enum: [...HOURLY_INTENTS, 'redraw', ...Object.keys(QUESTIONS)] },
        hour: { ...HOUR, description: '主小时。全天找极值或模式时省略。模式指向「这里」时复制 context.hour。' },
        other: { ...HOUR, description: '仅 compare 可用。与前一小时比较时必须省略，由宿主判断是否有前驱。' },
        mark: { type: 'string', enum: HOURLY_MARKS, description: '仅温度模式可指定图形。单独换图用 redraw，只传 intent 和 mark。' },
        side: { type: 'string', enum: HOURLY_SIDES, description: '仅查找模式且明确限定单一方向时填写。偏高用 high，偏低用 low。问偏高或偏低两者、未限定方向或换图时省略。' },
      },
    },
  },
};

function readTool(args: unknown, context: HourlyContext) {
  if (args && typeof args === 'object' && 'intent' in args) {
    if (args.intent === 'redraw') {
      // 换图只能改图形。读法、实际选中的小时和用户明确指定的方向都来自页面。
      if (Object.keys(args).length !== 2 || !('mark' in args) || !HOURLY_MARKS.some((mark) => mark === args.mark)) throw new ChartActionError('换图时请只指定折线图、柱状图或面积图。');
      if (!isPatternIntent(context.intent)) return { question: '请先选择要标注的模式，再切换图形。要自动找重点，还是看孤立点、持续偏离或跨日重复？' };
      if (!context.mark || context.hour === undefined) return { question: '当前没有可切换的模式图。要换个小时，还是在全天找重点？' };
      return { plan: { intent: context.intent, hour: context.hour, mark: args.mark, side: context.side } };
    }
    if (Object.keys(args).length === 1) {
      const entry = Object.entries(QUESTIONS).find(([key]) => key === args.intent);
      if (entry) return { question: entry[1] };
    }
  }
  return { plan: args };
}

export async function suggestHourly({ question, context }: ReturnType<typeof hourlyRequest>, config: { model: string; apiKey: string }, signal: AbortSignal) {
  const { model } = config;
  let usage: ModelUsage | undefined;
  try {
    const skill = readFileSync(new URL('../../../skills/rendx-visualize/references/hourly.md', import.meta.url), 'utf8');
    const metadata = { version: HOURLY_VERSION, start: TEMPERATURE_DAYS[0], end: TEMPERATURE_DAYS.at(-1), context };
    const call = await streamDeepSeek({
      ...config,
      signal,
      messages: [
        { role: 'system', content: skill + '\n' + JSON.stringify(metadata) },
        { role: 'user', content: question },
      ],
      tools: [TOOL],
      onText: () => {},
      onUsage: (value) => {
        usage = value;
      },
    });
    signal.throwIfAborted();
    if (!call || call.tool.name !== TOOL.function.name) throw new ModelOutputError('invalid-tool');
    return { ...hourlyReply(readTool(call.args, context), context, question), model, usage };
  } catch (error) {
    const message = signal.aborted ? '读图请求超时，请重试。' : error instanceof DeepSeekError || error instanceof ChartActionError ? error.message : '无法理解这个冷库温度问题，请换个问法。';
    const status = signal.aborted ? 504 : error instanceof DeepSeekError && !(error instanceof ModelOutputError) ? 502 : 422;
    return { status, message, model, usage };
  }
}
