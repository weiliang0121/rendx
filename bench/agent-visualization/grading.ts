import { readClarification } from '../../playground/agent/src/protocol.ts';

import type { ChallengeTurn } from './challenges.ts';
import type { ChatEvent, ModelTrace } from '../../playground/agent/src/protocol.ts';

export function grade(turn: ChallengeTurn, events: ChatEvent[]) {
  let trace: ModelTrace | undefined;
  let chart: Extract<ChatEvent, { type: 'chart' }> | undefined;
  let text = '';
  for (const event of events) {
    if (event.type === 'text') text += event.text;
    if (event.type === 'trace') {
      trace = event.trace;
      if (trace.repair || trace.tool?.name === 'ask_clarification') text = '';
    }
    if (event.type === 'chart') {
      if (chart) throw new Error('同一轮返回多张图。');
      chart = event;
    }
  }
  const tool = (trace?.repair?.tool ?? trace?.tool)?.name ?? null;
  let failure: string | null;
  const end = events.at(-1);
  if (end?.type === 'error') failure = end.code ?? 'rejected';
  else if (!trace) failure = 'no-trace';
  else if (turn.tool === 'text') {
    if (chart || (tool && tool !== 'ask_clarification')) failure = 'unexpected-draw';
    else if (trace.tool && (turn.intent !== 'clarify' || readClarification(trace.tool) !== text)) failure = 'unexpected-clarification';
    else failure = text.trim() ? turn.check(text) : 'no-text';
  } else if (!tool) failure = 'no-tool';
  else if (tool !== turn.tool || trace?.tool?.name !== tool) failure = 'wrong-tool';
  else if (!chart) failure = 'no-chart';
  else failure = turn.check(chart.view);
  return { trace, chart, tool, failure, answer: chart?.caption ?? text.trim().slice(0, 6000) };
}
