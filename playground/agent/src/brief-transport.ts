import { postBinding } from './binding-transport.ts';
import { insightReply, READINGS } from './insight.ts';
import { API_PATH, ChartActionError } from './protocol.ts';

import type { DatasetSchema } from './binding.ts';
import type { InsightPlan } from './insight.ts';

export const BRIEF_PATH = API_PATH + '/brief';
export const BRIEF_READINGS = { change: READINGS.change, swing: READINGS.swing, turn: READINGS.turn, streak: READINGS.streak, gap: READINGS.gap };

export interface BriefPlan extends InsightPlan {
  reading: keyof typeof BRIEF_READINGS;
}

type Reply = { plan: BriefPlan } | { question: string };

function isBriefPlan(plan: InsightPlan): plan is BriefPlan {
  return Object.keys(BRIEF_READINGS).includes(plan.reading);
}

// 一份计划决定两张图。宿主从同一份原表生成差值，不能由模型另传副图、数据或标注。
export function briefReply(input: unknown, schema: DatasetSchema): Reply {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !['plan', 'question', 'model', 'usage'].includes(key))) throw new ChartActionError('请返回多图回答计划或澄清问题。');
  const reply = insightReply(input, schema);
  if ('question' in reply) return reply;
  if (!isBriefPlan(reply.plan)) throw new ChartActionError('请选择一个随时间变化的指标，或比较两个同单位指标的差额。');
  return { plan: reply.plan };
}

export async function requestBrief(schema: DatasetSchema, question: string, signal: AbortSignal): Promise<Reply> {
  return briefReply(await postBinding(BRIEF_PATH, schema, question, signal), schema);
}
