// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { assess, assessmentPlan } from '../../../bench/agent-visualization/assess';
import { cases } from '../../../bench/agent-visualization/cases';
import { runTurn } from '../../agent/server/repair';

import type { ChatEvent, ChatRequest } from '../../agent/src/protocol';

afterEach(() => vi.unstubAllGlobals());

it('离线执行完整六组，模拟参数被拒和纠错，绝不发请求', async () => {
  const network = vi.fn();
  vi.stubGlobal('fetch', network);
  const result = await assess([]);
  expect(result.plan).toMatchObject({ live: false, repair: false, maxRequests: 0 });
  expect(result.summary).toMatchObject({ scenarios: 6, passedScenarios: 6, attempted: 8, correctTool: 8, firstPass: 8, repairs: 0, passed: 8, tokens: null });
  expect((await assess(['--inject-errors'])).summary).toMatchObject({ firstPass: 6, repairs: 0, passed: 6, passedScenarios: 4 });
  expect((await assess(['--inject-errors', '--repair'])).summary).toMatchObject({ firstPass: 6, repairs: 2, passedAfterRepair: 2, passed: 8, passedScenarios: 6 });
  expect(network).not.toHaveBeenCalled();
});

it('限定本机、调用上限和参数组合', () => {
  expect(assessmentPlan(['--live']).maxRequests).toBe(8);
  expect(assessmentPlan(['--live', '--repair', '--no-skill'])).toMatchObject({ maxRequests: 16, skill: false });
  for (const args of [
    ['--live', '--inject-errors'],
    ['--repeat', '3'],
    ['--url', 'http://localhost@host/agent/'],
    ['--url', 'http://localhost/agent/?query'],
  ])
    expect(() => assessmentPlan(args)).toThrow();
});

function stubServer(mode: 'correct' | 'wrong') {
  const requests: ChatRequest[] = [];
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://127.0.0.1:5174/api/rendx-agent');
    expect(init.redirect).toBe('error');
    const request: ChatRequest = JSON.parse(String(init.body));
    requests.push(request);
    const question = request.messages.at(-1)!.content;
    const scenario = cases.find((s) => s.turns.some((turn) => turn.question === question))!;
    const turn = scenario.turns.find((item) => item.question === question)!;
    const events: ChatEvent[] = [];
    let attempt = 0;
    await runTurn(
      request,
      {
        model: 'test',
        signal: new AbortController().signal,
        async generate({ onUsage }) {
          if (mode === 'correct' || scenario.id !== 'custom') onUsage?.({ input: 8, output: 2, total: 10 });
          let args = turn.args;
          let name = turn.tool;
          if (scenario.id === 'flowchart' && !attempt++) args = {};
          if (mode === 'wrong') {
            if (scenario.id === 'selection') args = { ...args, scope: 'all' };
            if (scenario.id === 'custom') args = { ...args, series: [{ name: '净利润', values: [2.5, 0, 3.75] }] };
            if (scenario.id === 'architecture') {
              name = 'draw_chart';
              args = { source: 'daily', mark: 'line', scope: 'all' };
            }
          }
          if (scenario.id === 'sequence') args = { ...args, title: '来自上一轮实际回复' };
          return { tool: { name, arguments: JSON.stringify(args) }, args };
        },
      },
      (event) => events.push(event),
    );
    return new Response(events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  });
  return requests;
}

it('模拟本机服务只发送问题和当时的上下文，追问基于上一张实际图，完整计入额外调用', async () => {
  const requests = stubServer('correct');
  const result = await assess(['--live', '--repair']);
  expect(requests).toHaveLength(8);
  expect(requests[0]).toEqual({ messages: [{ role: 'user', content: cases[0].turns[0].question }], view: cases[0].initial, skill: true, repair: true });
  expect(requests[2]).toEqual({ messages: [{ role: 'user', content: cases[1].turns[0].question }], skill: true, repair: true });
  expect(requests.at(-1)?.view).toMatchObject({ diagram: { title: '来自上一轮实际回复', edges: expect.any(Array) } });
  expect(requests.at(-1)?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  expect(JSON.stringify(result)).not.toContain('来自上一轮实际回复');
  expect(result.summary).toMatchObject({ passedScenarios: 6, firstPass: 7, passed: 8, usageReports: 8, repairs: 1, tokens: 90 });
});

it('合法但答错的结果不能触发纠错或当成通过，跳过失败的后续题，不计缺失用量', async () => {
  const requests = stubServer('wrong');
  const result = await assess(['--live', '--repair']);
  expect(requests).toHaveLength(7);
  expect(requests.some((r) => r.messages.at(-1)?.content === cases[0].turns[1].question)).toBe(false);
  expect(result.samples.map((s) => s.failure)).toEqual(['labels', 'values', null, null, 'wrong-tool', null, null]);
  expect(result.summary).toMatchObject({ passedScenarios: 3, attempted: 7, skipped: 1, correctTool: 6, repairs: 1, passed: 4, usageReports: 6, tokens: null });
});

it('接口出错或只收到半轮时停止后续调用', async () => {
  const progress = { type: 'trace', trace: { model: 'test', skill: true, repair: { tool: { name: 'draw_chart', arguments: '{}' }, reason: '缺少参数' } } };
  const interrupted = JSON.stringify(progress) + '\n' + JSON.stringify({ type: 'error', message: '网络中断', feedback: '缺少参数' }) + '\n';
  for (const response of [new Response('', { status: 503 }), new Response('{"type":"text","text":"未完成"}\n'), new Response('{"type":"error","message":"服务异常"}\n'), new Response(interrupted)]) {
    const network = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', network);
    await expect(assess(['--live', '--repair'])).rejects.toThrow();
    expect(network).toHaveBeenCalledOnce();
  }
});
