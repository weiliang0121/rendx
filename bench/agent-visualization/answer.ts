import { grade } from './grading.ts';

import type { ChallengeTurn } from './challenges.ts';
import type { ChatEvent } from '../../playground/agent/src/protocol.ts';

// 计算、变换和数据集查询均以宿主最终交付的结果判分，忽略调用前的文字草稿，保留实际工具记录。
export function gradeResponse(turn: ChallengeTurn, events: ChatEvent[]) {
  const index = events.findIndex((e) => e.type === 'trace' && (e.trace.tool?.name === 'calculate_chart' || e.trace.tool?.name === 'transform_chart' || e.trace.tool?.name === 'query_dataset'));
  const item = events[index];
  if (item?.type !== 'trace') return grade(turn, events);
  const trace = item.trace;
  const tool = trace.tool!.name;
  const reply = events[index + 1];
  const end = events.at(-1);
  const malformed = trace.repair || events.slice(0, index).some((e) => e.type !== 'text') || events.length !== index + 3 || end?.type !== 'done';
  let failure: string | null;
  if (tool === 'query_dataset') {
    const chart = reply?.type === 'chart' ? reply : undefined;
    const answer = reply?.type === 'text' ? reply.text : (chart?.caption ?? '');
    if (end?.type === 'error') failure = end.code ?? 'rejected';
    else if (malformed || (!chart && reply?.type !== 'text')) failure = 'invalid-query';
    else if (turn.tool === 'draw_chart') failure = chart ? turn.check(chart.view) : 'no-chart';
    else if (turn.tool !== 'text' || turn.intent !== 'read') failure = 'wrong-tool';
    else failure = chart ? 'unexpected-draw' : turn.check(answer);
    return { trace, tool, answer, failure, chart };
  }
  if (tool === 'transform_chart') {
    const chart = reply?.type === 'chart' ? reply : undefined;
    if (end?.type === 'error') failure = end.code ?? 'rejected';
    else if (turn.tool !== 'draw_chart' || !turn.transform) failure = 'wrong-tool';
    else if (malformed || !chart) failure = 'invalid-transform';
    else failure = turn.check(chart.view);
    return { trace, tool, answer: chart?.caption ?? '', failure, chart };
  }
  const answer = reply?.type === 'text' ? reply.text : '';
  if (end?.type === 'error') failure = end.code ?? 'rejected';
  else if (turn.tool !== 'text' || turn.intent !== 'read') failure = 'wrong-tool';
  else if (malformed || !answer.trim()) failure = 'invalid-calculation';
  else failure = turn.check(answer);
  return { trace, tool, answer, failure, chart: undefined };
}
