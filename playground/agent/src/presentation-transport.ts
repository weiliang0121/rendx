import { bindingReply, postBinding } from './binding-transport.ts';
import { API_PATH, ChartActionError } from './protocol.ts';

import type { DatasetSchema, SeriesBinding } from './binding.ts';
import type { ChartData } from './protocol.ts';

export const PRESENTATION_PATH = API_PATH + '/presentation';
export const PRESENTATION_FORMATS = ['number', 'chart', 'pair'] as const;
export const PRESENTATION_READINGS = ['plain', 'latest', 'max', 'min', 'change', 'swing', 'range', 'gap', 'higher', 'turn', 'streak'] as const;

export interface PresentationPlan extends SeriesBinding {
  mark: ChartData['mark'] | 'none';
  format: (typeof PRESENTATION_FORMATS)[number];
  reading: (typeof PRESENTATION_READINGS)[number];
}

type Reply = { plan: PresentationPlan } | { question: string };

// 只校验字段说明可以决定的条件。实际的值、差额、位置和图表均由持有结果表的宿主生成。
function readPlan(input: unknown, schema: DatasetSchema): PresentationPlan {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new ChartActionError('请指定回答方式与字段。');
  const { datasetId, version, label, series, mark, format, reading, ...extra } = input as PresentationPlan;
  if (Object.keys(extra).length || datasetId !== schema.datasetId || version !== schema.version) throw new ChartActionError('请仅使用当前版本的字段和回答选项。');
  if (!PRESENTATION_FORMATS.includes(format) || !PRESENTATION_READINGS.includes(reading)) throw new ChartActionError('请选择支持的回答方式。');
  if (format === 'number') {
    if (mark !== 'none' || ['plain', 'turn', 'streak', 'higher'].includes(reading)) throw new ChartActionError('数字回答只能读取一个值或一项差额。');
  } else {
    if (!['bar', 'line', 'area'].includes(mark)) throw new ChartActionError('请选择柱状图、折线图或面积图。');
    if (format === 'pair' && !['change', 'swing', 'turn', 'streak', 'gap', 'higher'].includes(reading)) throw new ChartActionError('副图只展示逐期变化或同单位差额。');
  }

  const axis = schema.fields.find((field) => field.id === label);
  if (!axis || axis.type === 'number') throw new ChartActionError('请指定原表中的时间或分类字段。');
  if (axis.type !== 'time' && ['latest', 'change', 'swing', 'turn', 'streak'].includes(reading)) throw new ChartActionError('末期值和先后变化需要时间字段。');
  if (!Array.isArray(series) || series.length < 1 || series.length > 2 || (reading !== 'plain' && series.length !== (reading === 'gap' || reading === 'higher' ? 2 : 1))) throw new ChartActionError('比较两列需要两个指标，其他解读请选择一个指标。');
  const columns = Array.from(series, (id) => schema.fields.find((field) => field.id === id));
  if (columns.some((field) => field?.type !== 'number') || new Set(series).size !== series.length) throw new ChartActionError('请从原表选择不重复的数值字段。');
  if (columns.length === 2 && (columns[0]?.unit ?? '') !== (columns[1]?.unit ?? '')) throw new ChartActionError('请改为比较两个同单位指标，或只读一个指标。');
  return { datasetId, version, label, series: [...series], mark, format, reading };
}

export function presentationReply(input: unknown, schema: DatasetSchema): Reply {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !['plan', 'question', 'model', 'usage'].includes(key))) throw new ChartActionError('请返回一份回答计划或澄清问题。');
  if ('plan' in input && !('question' in input)) return { plan: readPlan(input.plan, schema) };
  const reply = bindingReply(input, schema);
  if ('question' in reply && !/[\r\n]/.test(reply.question)) return reply;
  throw new ChartActionError('请用一句话确认要了解的内容。');
}

export async function requestPresentation(schema: DatasetSchema, question: string, signal: AbortSignal): Promise<Reply> {
  return presentationReply(await postBinding(PRESENTATION_PATH, schema, question, signal), schema);
}
