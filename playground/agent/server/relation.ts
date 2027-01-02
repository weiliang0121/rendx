import { readFileSync } from 'node:fs';

import { ChartActionError } from '../src/protocol.ts';
import { relationReply } from '../src/relation-transport.ts';
import { DeepSeekError, ModelOutputError, streamDeepSeek } from './deepseek.ts';

import type { ModelUsage } from '../src/protocol.ts';
import type { RelationSchema, relationRequest } from '../src/relation-transport.ts';

// 澄清文案由宿主提供，模型无法用自由文本返回猜测的读数或结论。
const QUESTIONS = {
  need_axes: '要比较哪两个不同的数值字段？请指定横轴与纵轴。',
  need_group: '要按哪个类别字段分组？如果没有可用的类别列，可以先看整体关系。',
  cause: '单凭散点图无法判断因果。要比较整体与各组的相关方向吗？',
  predict: '当前只能描述已有记录，无法预测新数值。要查看整体关系吗？',
  scope: '这里只能比较已有字段的关系或找出偏离拟合线最大的点，不支持筛选、聚类或新指标计算。想先看哪一种关系？',
};

function relationTool(schema: RelationSchema) {
  const numbers = schema.fields.filter((f) => f.type === 'number').map((f) => f.id);
  const categories = schema.fields.filter((f) => f.type === 'category').map((f) => f.id);
  return {
    type: 'function',
    function: {
      name: 'read_relation' as const,
      description: '选一对现有数值字段和一种散点图读法，或只指定澄清原因。所有计算与标注由宿主完成。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['reading'],
        properties: {
          reading: { type: 'string', enum: ['overall', ...(categories.length ? ['groups'] : []), 'deviation', ...Object.keys(QUESTIONS)] },
          x: { type: 'string', enum: numbers, description: '横轴。仅澄清时省略。' },
          y: { type: 'string', enum: numbers, description: '纵轴。与横轴不同。仅澄清时省略。' },
          ...(categories.length && { group: { type: 'string', enum: categories, description: '仅分组对照或查组内偏离时指定。' } }),
        },
      },
    },
  };
}

function readTool(args: unknown) {
  if (args && typeof args === 'object' && 'reading' in args && Object.keys(args).length === 1) {
    const match = Object.entries(QUESTIONS).find(([key]) => key === args.reading);
    if (match) return { question: match[1] };
  }
  return { plan: args };
}

export async function suggestRelation(request: ReturnType<typeof relationRequest>, config: { model: string; apiKey: string }, signal: AbortSignal) {
  const { model } = config;
  let usage: ModelUsage | undefined;
  try {
    const skill = readFileSync(new URL('../../../skills/rendx-visualize/references/relation.md', import.meta.url), 'utf8');
    const call = await streamDeepSeek({
      ...config,
      signal,
      messages: [
        { role: 'system', content: skill },
        { role: 'user', content: JSON.stringify(request) },
      ],
      tools: [relationTool(request.schema)],
      onText: () => {},
      onUsage: (value) => {
        usage = value;
      },
    });
    signal.throwIfAborted();
    if (!call || call.tool.name !== 'read_relation') throw new ModelOutputError('invalid-tool');
    return { ...relationReply(readTool(call.args), request.schema), model, usage };
  } catch (error) {
    const message = signal.aborted ? '读图请求超时，请重试。' : error instanceof DeepSeekError || error instanceof ChartActionError ? error.message : '无法理解这个关系问题，请换个问法。';
    const status = signal.aborted ? 504 : error instanceof DeepSeekError && !(error instanceof ModelOutputError) ? 502 : 422;
    return { status, message, model, usage };
  }
}
