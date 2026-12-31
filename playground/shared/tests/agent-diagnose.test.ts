// @vitest-environment node
import { expect, it } from 'vitest';

import { cases, selectedOrders } from '../../../bench/agent-visualization/cases';
import { conversation } from '../../../bench/agent-visualization/conversation';
import { diagnose } from '../../../bench/agent-visualization/diagnose';
import { grade } from '../../../bench/agent-visualization/grading';
import { runTurn } from '../../agent/server/repair';

import type { ChallengeTurn } from '../../../bench/agent-visualization/challenges';
import type { ChatEvent, ChatRequest, ModelTool } from '../../agent/src/protocol';

const secret = '不应复制到诊断';
const request: ChatRequest = { messages: [{ role: 'user', content: secret }], skill: false };
const selection = cases.find((c) => c.id === 'selection')!.turns[0];
const custom = cases.find((c) => c.id === 'custom')!.turns[0];
const flow = cases.find((c) => c.id === 'flowchart')!.turns[0];

async function run(input: ChatRequest, ...outputs: (string | { name: ModelTool['name']; args: unknown })[]) {
  const events: ChatEvent[] = [];
  await runTurn(
    input,
    {
      model: secret,
      signal: new AbortController().signal,
      async generate({ onText }) {
        const output = outputs.shift()!;
        if (typeof output === 'string') {
          onText(output);
          return;
        }
        const { name, args } = output;
        return { tool: { name, arguments: JSON.stringify(args) }, args };
      },
    },
    (event) => events.push(event),
  );
  return events;
}

function check(turn: ChallengeTurn, input: ChatRequest, events: ChatEvent[]) {
  const { failure } = grade(turn, events);
  const result = diagnose(turn, input, events, failure);
  expect(JSON.stringify(result)).not.toContain(secret);
  return result;
}

it('只重放实际参数和本轮选区，重算不一致时保留疑点', async () => {
  const input = { ...request, view: selectedOrders };
  const events = await run(input, { name: selection.tool, args: { ...selection.args, mark: 'line', source: 'current' } });
  expect(check(selection, input, events)).toMatchObject({ stage: 'chart', resolution: 'reproduced', candidates: ['model', 'context'] });
  const changed = { ...request, view: { ...selectedOrders, selection: ['周一'] } };
  expect(check(selection, changed, events)).toMatchObject({ stage: 'event-mismatch', resolution: 'unresolved', candidates: ['protocol', 'runtime'] });
  expect(check(selection, request, events)).toMatchObject({ stage: 'event-mismatch', resolution: 'unresolved' });
  expect(check(selection, input, await run(input, { name: selection.tool, args: selection.args }))).toBeNull();
});

it('连线漏画可以在声明层复现，不能推断浏览器渲染或 Skill 的影响', async () => {
  const args = { ...flow.args, title: secret, edges: [{ from: 'apply', to: 'review' }] };
  const events = await run(request, { name: flow.tool, args });
  expect(grade(flow, events).failure).toBe('connections');
  expect(check(flow, request, events)).toMatchObject({ stage: 'diagram', resolution: 'reproduced', candidates: ['model'], evidence: [expect.stringContaining('连线')] });
});

it('分别重放首次和最终调用，区分校验拒绝、修复成功、纠错中断和仍答错', async () => {
  const input = { ...request, repair: true };
  const invalid = { name: custom.tool, args: { title: secret } };
  const valid = { name: custom.tool, args: custom.args };
  const events = await run(input, invalid, valid);
  expect(check(custom, input, events)).toMatchObject({ stage: 'repair', resolution: 'reproduced' });
  expect(check(custom, input, events.slice(0, 1))).toMatchObject({ stage: 'incomplete', resolution: 'unresolved' });
  expect(check(custom, input, await run(input, invalid, invalid))).toMatchObject({ stage: 'validation', resolution: 'reproduced' });
  expect(check(custom, input, await run(input, invalid, secret))).toMatchObject({ stage: 'repair', resolution: 'observed' });
  expect(check(custom, input, await run(input, invalid, { name: custom.tool, args: { ...custom.args, unit: secret } }))).toMatchObject({ stage: 'chart', resolution: 'reproduced' });
  for (const event of events) {
    if (event.type === 'trace' && event.trace.repair) event.trace.repair = { reason: secret, tool: { name: custom.tool, arguments: JSON.stringify(valid.args) } };
  }
  expect(check(custom, input, events)).toMatchObject({ stage: 'repair', resolution: 'unresolved' });
});

it('区分工具选择、无法形成调用和缺失记录，不回显错误详情', async () => {
  for (const code of ['invalid-tool', 'multiple-tools'] as const) {
    expect(check(custom, request, [{ type: 'error', code, message: secret }])).toMatchObject({ stage: 'tool-output', resolution: 'observed', candidates: ['model', 'protocol'] });
  }
  expect(check(custom, request, [])).toMatchObject({ stage: 'incomplete', resolution: 'unresolved' });
  expect(check(custom, request, await run(request, secret))).toMatchObject({ stage: 'tool-choice' });
  expect(check(custom, request, await run(request, { name: flow.tool, args: flow.args }))).toMatchObject({ stage: 'tool-choice' });
});

it('缺值拒绝可复现，校验反馈冲突或无法解析的参数不能当作复现', async () => {
  const args = { ...custom.args, series: [{ name: secret, values: [null, 0, 1] }] };
  const events = await run(request, { name: custom.tool, args });
  expect(check(custom, request, events)).toMatchObject({ stage: 'validation', resolution: 'reproduced', evidence: [expect.stringContaining('空值')] });
  const end = events.at(-1)!;
  if (end.type === 'error') end.feedback = secret;
  expect(check(custom, request, events)).toMatchObject({ stage: 'event-mismatch', resolution: 'unresolved' });
  const trace = events.find((e) => e.type === 'trace')!.trace;
  trace.tool!.arguments = secret;
  expect(check(custom, request, events)).toMatchObject({ stage: 'incomplete', resolution: 'unresolved' });
});

it('意外绘图、意外澄清与澄清文字不一致分开处理', async () => {
  const clarify = conversation.find((c) => c.id === 'missing-value')!.turns[0];
  const read = conversation.find((c) => c.id === 'channel-read')!.turns[0];
  const draw = await run(request, { name: custom.tool, args: custom.args });
  const ask = await run(request, { name: 'ask_clarification', args: { question: '西店呢？' } });
  expect(check(clarify, request, draw)).toMatchObject({ stage: 'tool-choice' });
  expect(check(read, request, ask)).toMatchObject({ stage: 'tool-choice' });
  ask.find((e) => e.type === 'text')!.text = secret;
  expect(check(clarify, request, ask)).toMatchObject({ stage: 'event-mismatch', resolution: 'unresolved' });
});

it.each([
  ['channel-read', '1,2', '读数或顺序', '渠道合计'],
  ['dispatch-read', secret, '格式', '两仓单量'],
  ['missing-value', '西店', '问句', ''],
  ['conversion', secret, '主题', ''],
])('读图和澄清只记录可核对的现象 %s', async (id, text, reason, context) => {
  const { initial, turns } = conversation.find((c) => c.id === id)!;
  const input = { ...request, view: initial };
  const output = context ? text : { name: 'ask_clarification' as const, args: { question: text } };
  const result = check(turns[0], input, await run(input, output));
  expect(result).toMatchObject({ stage: context ? 'read' : 'clarification', resolution: 'observed' });
  expect(result?.evidence.join('')).toContain(reason);
  if (context) expect(result?.evidence.join('')).toContain(context);
});
