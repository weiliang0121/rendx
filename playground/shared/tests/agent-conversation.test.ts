// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { assess, assessmentPlan } from '../../../bench/agent-visualization/assess';
import { complexCharts } from '../../../bench/agent-visualization/complex-charts';
import { complexDiagrams } from '../../../bench/agent-visualization/complex-diagrams';
import { conversation } from '../../../bench/agent-visualization/conversation';
import { runTurn } from '../../agent/server/repair';

import type { ChatEvent, ChatRequest } from '../../agent/src/protocol';

afterEach(() => vi.unstubAllGlobals());

it('复杂题默认离线，计划独立于基础题，含读图、澄清和用户补充', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  const args = ['--suite', 'complex'];
  const result = await assess(args);
  expect(result.summary).toMatchObject({ scenarios: 12, passedScenarios: 12, attempted: 27, passed: 27, correctTool: 21, drawTurns: 21, passedRead: 2, passedClarify: 4, unexpectedDraw: 0 });
  expect(network).not.toHaveBeenCalled();
  expect(result.plan.maxRequests).toBe(0);
  expect(assessmentPlan([...args, '--live', '--repair']).maxRequests).toBe(54);
  expect(() => assessmentPlan([...args, '--inject-errors'])).toThrow();
  expect(() => assessmentPlan(['--suite', 'other'])).toThrow();
});

it('读图不能调换读数、跳过负号或带上无关数字；澄清不能只有主题或空泛问句', () => {
  for (const { turns } of conversation) {
    const turn = turns[0];
    if (turn.tool !== 'text') throw new Error(turn.question);
    expect(turn.check(turn.reply)).toBeNull();
    if (turn.intent === 'read') {
      expect(turn.check(turn.reply.split('，').reverse().join('，'))).toBe('answer-values');
      expect(turn.check('-' + turn.reply)).toBe('answer-format');
      expect(turn.check('1，' + turn.reply)).toBe('answer-format');
    } else {
      expect(turn.check('需要补充什么？')).toBe('missing-subject');
      expect(turn.check('西店、每箱、退款、驳回。')).toBe('no-question');
    }
  }
});

it('追问沿用真实文字和用户指定的旧图，不把离线答案发给模型。误画、错误读数和无效工具分别计分', async () => {
  const requests = new Map<string, ChatRequest>();
  const scenarios = [...complexCharts, ...complexDiagrams, ...conversation];
  const clarification = '请提供西店最新的箱数。';
  const wrongTool = { source: 'daily', scope: 'all', mark: 'area' };
  vi.stubGlobal('fetch', async (_: URL, options: RequestInit) => {
    const request: ChatRequest = JSON.parse(String(options.body));
    const question = request.messages.at(-1)!.content;
    const scenario = scenarios.find((s) => s.turns.some((t) => t.question === question))!;
    const turn = scenario.turns.find((t) => t.question === question)!;
    const step = scenario.turns.indexOf(turn) + 1;
    const key = scenario.id + '-' + step;
    requests.set(key, request);
    const events: ChatEvent[] = [];
    if (key === 'expense-flow-1') return new Response(JSON.stringify({ type: 'error', code: 'multiple-tools', message: '重复调用' }));
    await runTurn(
      request,
      {
        model: 'mock',
        signal: new AbortController().signal,
        async generate({ onText }) {
          if (turn.tool === 'text') {
            if (key === 'missing-value-1') {
              onText('不应进入后续的问题');
              const args = { question: clarification };
              return { tool: { name: 'ask_clarification', arguments: JSON.stringify(args) }, args };
            }
            if (key === 'conversion-1') return { tool: { name: 'draw_chart', arguments: JSON.stringify(wrongTool) }, args: wrongTool };
            if (key === 'unknown-metric-1') onText('你需要什么？');
            else if (key === 'channel-read-1') onText('108,65');
            else {
              onText(turn.reply.slice(0, 2));
              onText(turn.reply.slice(2));
            }
            return;
          }
          const args = key === 'focus-history-1' ? { ...turn.args, title: '刚生成的标题' } : turn.args;
          return { tool: { name: turn.tool, arguments: JSON.stringify(args) }, args };
        },
      },
      (e) => events.push(e),
    );
    return new Response(events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  });
  const result = await assess(['--suite', 'complex', '--live']);
  expect(requests.get('missing-value-2')?.messages[1]).toEqual({ role: 'assistant', content: clarification });
  expect(requests.get('dispatch-read-2')?.view).toEqual(requests.get('dispatch-read-1')?.view);
  expect(requests.get('focus-history-2')?.view?.source).toBe('channel');
  expect(requests.get('focus-history-3')?.view).toMatchObject({ source: 'custom', chart: { title: '刚生成的标题' } });
  expect(requests.get('focus-history-3')?.messages).toHaveLength(5);
  expect(requests.has('conversion-2')).toBe(false);
  expect(requests.has('expense-flow-2')).toBe(false);
  expect(result.samples.filter((s) => s.failure).map((s) => s.failure)).toEqual(['multiple-tools', 'unexpected-draw', 'missing-subject', 'answer-values']);
  expect(result.summary).toMatchObject({ skipped: 3, passedRead: 1, passedClarify: 2, unexpectedDraw: 1, passedScenarios: 8 });
  expect(JSON.stringify(result)).not.toContain(clarification);
});
