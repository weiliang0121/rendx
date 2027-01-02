import { describe, expect, it } from 'vitest';

import { dataset } from '../../../bench/agent-visualization/catalog';
import { grade } from '../../../bench/agent-visualization/grading';
import { transfer } from '../../../bench/agent-visualization/transfer';
import { resolveDiagram } from '../../agent/src/diagram-spec';
import { readRequest, resolveChart } from '../../agent/src/resolve-chart';

import type { ChallengeTurn } from '../../../bench/agent-visualization/challenges';
import type { ChatEvent, ChatMessage, FigureView, ModelTrace } from '../../agent/src/protocol';

// 用同一轮的宿主事件检查本地回复和反例，避免只测 check 而绕过工具选择。
function events(turn: ChallengeTurn, previous?: FigureView): ChatEvent[] {
  const trace: ModelTrace = { model: 'offline', skill: false };
  const result: ChatEvent[] = [{ type: 'trace', trace }];
  if (turn.tool === 'text') {
    if (turn.intent === 'clarify') trace.tool = { name: 'ask_clarification', arguments: JSON.stringify({ question: turn.reply }) };
    result.push({ type: 'text', text: turn.reply });
  } else {
    trace.tool = { name: turn.tool, arguments: JSON.stringify(turn.args) };
    const args = JSON.parse(trace.tool.arguments);
    const figure = turn.tool === 'draw_chart' ? resolveChart(args, previous?.source === 'diagram' ? undefined : previous) : resolveDiagram(args);
    result.push({ type: 'chart', ...figure });
  }
  return [...result, { type: 'done' }];
}

describe('独立迁移题', () => {
  it('冻结八个双轮场景和判分指纹', () => {
    expect(dataset('transfer')).toMatchObject({ version: 1, hash: 'c5063b856d4624f8dfae1755065121b2137263a99d588ae59d27aec51427a76e' });
    expect(transfer).toHaveLength(8);
    expect(new Set(transfer.map(({ id }) => id)).size).toBe(8);
    expect(transfer.every(({ id, turns }) => id.startsWith('transfer-') && turns.length === 2)).toBe(true);
  });

  it.each(transfer)('$id 在真实宿主上连续执行两轮固定回复', ({ initial, turns }) => {
    const messages: ChatMessage[] = [];
    let view = initial;
    for (const turn of turns) {
      messages.push({ role: 'user', content: turn.question });
      const context = readRequest({ messages, view });
      const result = grade(turn, events(turn, context.view));
      expect(result.failure).toBeNull();
      messages.push({ role: 'assistant', content: result.answer });
      view = result.chart?.view ?? view;
      if (turn.preferredMarks && view && view.source !== 'diagram') expect(turn.preferredMarks).toContain(view.chart.mark);
    }
  });

  it.each(transfer)('$id 拒绝错数、错连线、无关追问及混入其他数字的读数', ({ initial, turns }) => {
    let previous = initial;
    for (const turn of turns) {
      const reply = events(turn, previous);
      const result = grade(turn, reply);
      if (turn.tool === 'text') {
        const text = turn.intent === 'read' ? turn.reply + ' 或 0' : '请问想用什么颜色？';
        expect(grade(turn, events({ ...turn, reply: text })).failure).toBeTruthy();
      } else {
        const changed = structuredClone(reply);
        const chart = changed.find((event) => event.type === 'chart')!;
        if (chart.view.source === 'diagram') {
          const edge = chart.view.diagram.edges[0];
          [edge.from, edge.to] = [edge.to, edge.from];
        } else {
          chart.view.chart.series[0].values[0] += 1;
        }
        expect(grade(turn, changed).failure).toBeTruthy();
      }
      previous = result.chart?.view ?? previous;
    }
  });

  it('区分表达偏好、明确图形要求和数据顺序', () => {
    const first = transfer.find(({ id }) => id === 'transfer-kiln')!.turns[0];
    const explicit = transfer.find(({ id }) => id === 'transfer-audiobook')!;
    if (first.tool !== 'draw_chart' || explicit.turns[0].tool !== 'draw_chart') throw new Error('期望数值图');
    const view = resolveChart(first.args).view;
    view.chart.mark = 'bar';
    expect(first.check(view)).toBeNull();
    view.chart.labels.reverse();
    for (const row of view.chart.series) row.values.reverse();
    expect(first.check(view)).toBe('order');
    const turn = explicit.turns[0];
    expect(grade(turn, events({ ...turn, args: { ...turn.args, mark: 'line' } }, explicit.initial)).failure).toBe('mark');
  });

  it('检查遗漏选区、沿用旧交互和消息乱序', () => {
    const {
      initial,
      turns: [start, next],
    } = transfer.find(({ id }) => id === 'transfer-roster')!;
    const sequence = transfer.find(({ id }) => id === 'transfer-radio')!.turns[1];
    if (start.tool !== 'draw_chart' || next.tool !== 'draw_chart' || sequence.tool !== 'draw_diagram') throw new Error('题目类型不符');
    const previous = grade(start, events(start, initial)).chart!.view;
    expect(grade(start, events({ ...start, args: { ...start.args, scope: 'all' } }, initial)).failure).toBe('selection');
    expect(grade(next, events({ ...next, args: { ...next.args, mode: 'dispatch' } }, previous)).failure).toBe('mode');
    const { view } = resolveDiagram(sequence.args);
    view.diagram.edges.reverse();
    expect(sequence.check(view)).toBe('order');
  });
});
