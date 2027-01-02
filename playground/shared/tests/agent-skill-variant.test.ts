// @vitest-environment node

import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { SKILL_FILES, chartTool, clarificationTool, diagramTool, modelMessages, readRequest } from '../../agent/server/intent';
import { runTurn } from '../../agent/server/repair';
import { orderChart } from '../../agent/src/protocol';

import type { ChatEvent } from '../../agent/src/protocol';

const messages = [{ role: 'user', content: '按渠道比较' }];

it.each(['full', 'unknown', '', '../SKILL.md', 'constructor', null, true, 1, { path: 'compact' }])('拒绝未声明的 Skill 版本 %j', (skillVariant) => {
  expect(() => readRequest({ messages, skillVariant })).toThrow('Skill 版本无效');
});

it('关闭 Skill 时不能指定精简版', () => {
  expect(() => readRequest({ messages, skill: false, skillVariant: 'compact' })).toThrow('Skill 版本无效');
});

it('精简版只替换正文，保留宿主规则、选区、反馈和对话', () => {
  const request = {
    messages,
    view: { source: 'daily', chart: orderChart('daily', ['周一', '周二'], 'line'), selection: ['周一'] },
    feedback: { question: '上次的问题', reason: '缺少参数' },
  };
  const full = readFileSync(new URL('../../../' + SKILL_FILES.full, import.meta.url), 'utf8')
    .split(/^---\s*$/m)[2]
    .trim();
  const compact = readFileSync(new URL('../../../' + SKILL_FILES.compact, import.meta.url), 'utf8').trim();
  expect(compact.length).toBeGreaterThan(0);
  expect(compact.length).toBeLessThan(full.length);
  const [system, ...history] = modelMessages(readRequest(request));
  const selected = readRequest({ ...request, skillVariant: 'compact' });
  expect(modelMessages(selected)).toEqual([{ ...system, content: system.content.replace(full, compact) }, ...history]);
  expect(modelMessages({ ...selected, skill: true })).toEqual(modelMessages(selected));
});

it('精简版沿用原工具，首次失败和纠错完成时均记录所选版本', async () => {
  const request = readRequest({ messages, skillVariant: 'compact', repair: true });
  const events: ChatEvent[] = [];
  const calls: { system: string; tools: unknown[] }[] = [];
  await runTurn(
    request,
    {
      model: 'offline',
      signal: new AbortController().signal,
      async generate({ messages, tools }) {
        calls.push({ system: messages[0].content, tools });
        const args = calls.length === 1 ? {} : { source: 'channel', scope: 'all', mark: 'bar' };
        return { tool: { name: 'draw_chart', arguments: JSON.stringify(args) }, args };
      },
    },
    (event) => events.push(event),
  );
  const system = modelMessages(request)[0].content;
  expect(calls).toEqual([
    { system, tools: [chartTool, diagramTool, clarificationTool] },
    { system, tools: [chartTool] },
  ]);
  const trace = { model: 'offline', skill: true, skillVariant: 'compact', repair: { tool: { name: 'draw_chart', arguments: '{}' } } };
  expect(events).toMatchObject([{ type: 'trace', trace }, { type: 'trace', trace: { ...trace, tool: { name: 'draw_chart' } } }, { type: 'chart' }, { type: 'done' }]);
});
