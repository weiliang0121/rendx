import { readFileSync } from 'node:fs';

import { ANALYSIS_READINGS, analysisReply, isCompositionReading, isRankingReading, isRelationReading } from '../src/analysis-transport.ts';
import { ChartActionError } from '../src/protocol.ts';
import { DeepSeekError, ModelOutputError, streamDeepSeek } from './deepseek.ts';

import type { analysisRequest } from '../src/analysis-transport.ts';
import type { ModelUsage } from '../src/protocol.ts';

type Request = ReturnType<typeof analysisRequest>;

const QUESTIONS = {
  need_field: '想看哪一列？请指定表中已有的数值列。',
  need_axes: '要比较哪两个不同的数值列？请指定横轴和纵轴。',
  date: '请先在页面按日期或行号选好连续区间，再对这段数据提问。',
  units: '比较构成至少需要两个同单位、可相加的分项。要先看单列走势或分布吗？',
  query: '这里只能解读已有结果表。请先查询所需数据，再导入结果。',
  cause: '现有记录无法证明因果。要看两列的相关方向吗？',
  predict: '现有记录无法预测新值。要看已选区间的变化吗？',
  scope: '暂不支持筛选、分组或自定义计算。要先看选区内的一种读法吗？',
};

function analysisTool(ids: string[], hasAxes: boolean) {
  const columns = hasAxes ? [...ids, 'x', 'y'] : ids;
  return {
    type: 'function',
    function: {
      name: 'read_analysis' as const,
      description: '为当前区间选择一种读法和已有字段，或只指定澄清原因。计算和标注由宿主完成。',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['reading'],
        properties: {
          reading: { type: 'string', enum: [...ANALYSIS_READINGS, ...Object.keys(QUESTIONS)], description: '用户本轮要求的读法或澄清原因。整体相关用 overall，偏离拟合线用 deviation。' },
          field: { type: 'string', enum: columns, description: '指定的数值列，散点图为横轴。当前横轴用 x，纵轴用 y。回指焦点、排名、交换轴和澄清时省略。' },
          other: { type: 'string', enum: columns, description: '仅散点图可指定纵轴。沿用现有纵轴时省略。' },
          ...(hasAxes && { axes: { type: 'string', enum: ['swap'], description: '交换当前散点图的横纵轴。另填所需 reading，省略 field 和 other。' } }),
        },
      },
    },
  };
}

// 工具可以省略回指的列。宿主按实际焦点补齐，交给页面的计划不再含有相对指代。
function readTool(input: unknown, { context, schema }: Request, ids: string[]) {
  const invalid = new ChartActionError('请只选择已有字段和一种读法，或提出澄清。');
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !['reading', 'field', 'other', 'axes'].includes(key))) throw invalid;
  const args = input as Record<string, unknown>;
  const reason = Object.entries(QUESTIONS).find(([key]) => key === args.reading);
  if (reason) {
    if (Object.keys(args).length !== 1) throw invalid;
    return { question: reason[1] };
  }
  const reading = ANALYSIS_READINGS.find((key) => key === args.reading);
  if (!reading || ('field' in args && isRankingReading(reading)) || ('other' in args && !isRelationReading(reading))) throw invalid;
  if ('axes' in args) {
    if (args.axes !== 'swap' || !isRelationReading(reading) || 'field' in args || 'other' in args) throw invalid;
    if (context.other === undefined) return { question: QUESTIONS.need_axes };
    return { plan: { reading, field: context.other, other: context.focus } };
  }
  const column = (id: unknown) => {
    if (context.other !== undefined && id === 'x') return context.focus;
    if (context.other !== undefined && id === 'y') return context.other;
    if (typeof id !== 'string' || !ids.includes(id)) throw invalid;
    return ids.indexOf(id);
  };
  const field = 'field' in args ? column(args.field) : context.focus;
  if (isCompositionReading(reading) && (!schema.composition || ids.length < 2)) return { question: QUESTIONS.units };
  if (isRankingReading(reading)) return { plan: { reading } };
  if (!isRelationReading(reading)) return { plan: { reading, field } };
  const other = 'other' in args ? column(args.other) : context.other;
  if (other === undefined || field === other) return { question: QUESTIONS.need_axes };
  return { plan: { reading, field, other } };
}

export async function suggestAnalysis(request: Request, config: { model: string; apiKey: string }, signal: AbortSignal) {
  const { model } = config;
  let usage: ModelUsage | undefined;
  try {
    const { schema, context, question } = request;
    const ids = schema.fields.map((_, i) => 'f' + (i + 1));
    const fields = schema.fields.map((name, i) => ({ id: ids[i], name }));
    const axes = context.other === undefined ? undefined : { x: ids[context.focus], y: ids[context.other] };
    const current = { reading: context.reading, focus: ids[context.focus], ...axes, start: context.start + 1, end: context.end + 1 };
    const skill = readFileSync(new URL('../../../skills/rendx-visualize/references/analysis.md', import.meta.url), 'utf8');
    const call = await streamDeepSeek({
      ...config,
      signal,
      messages: [
        { role: 'system', content: skill },
        { role: 'user', content: JSON.stringify({ question, fields, count: schema.count, composition: schema.composition, context: current }) },
      ],
      tools: [analysisTool(ids, !!axes)],
      onText: () => {},
      onUsage: (value) => {
        usage = value;
      },
    });
    signal.throwIfAborted();
    if (!call || call.tool.name !== 'read_analysis') throw new ModelOutputError('invalid-tool');
    return { ...analysisReply(readTool(call.args, request, ids), schema), model, usage };
  } catch (error) {
    const message = signal.aborted ? '读图请求超时，请重试。' : error instanceof DeepSeekError || error instanceof ChartActionError ? error.message : '无法理解这个读图问题，请换个问法。';
    const status = signal.aborted ? 504 : error instanceof DeepSeekError && !(error instanceof ModelOutputError) ? 502 : 422;
    return { status, message, model, usage };
  }
}
