// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';

import { afterEach, expect, it, vi } from 'vitest';

import { ModelOutputError } from '../../agent/server/deepseek';
import { modelMessages, readRequest } from '../../agent/server/intent';
import { runTurn } from '../../agent/server/repair';
import { loadSkill, selectSkillModules, skillFiles } from '../../agent/server/skill';
import { orderChart, SKILL_MODULES } from '../../agent/src/protocol';
import { validTrace } from '../../agent/src/session';
import { chat } from '../../agent/src/transport';

import type { ChatEvent, ChatRequest, ModelTrace, SkillModule, View } from '../../agent/src/protocol';

afterEach(() => vi.unstubAllGlobals());

function request(content: string, params: Partial<ChatRequest> = {}): ChatRequest {
  return { messages: [{ role: 'user', content }], skill: true, skillVariant: 'routed', ...params };
}

const chart: View = { source: 'daily', chart: orderChart('daily', ['周三', '周五'], 'line'), selection: ['周五'], detail: { type: 'linked', focus: 'main' } };

it.each<[string, SkillModule[]]>([
  ['只答上月入场人数合计是多少', []],
  ['缺少了限额，还能算出占比吗？', ['data']],
  ['地图册销量按年份画折线图', ['chart']],
  ['请画降水量柱状图，河谷站还没上报', ['chart', 'data']],
  ['绘制进程之间的依赖关系', ['diagram']],
  ['画设备的维护流程，备用步骤不用画', ['diagram']],
  ['不用画折线，画每家门店的柱状图', ['chart']],
  ['不用画图，告诉我柱状图里哪个最大', []],
  ['别改图，告诉我总量是多少', []],
  ['把共享单车的借用和归还步骤画出来', ['diagram']],
  ['新图增加滑块，联动展示两组日期', ['interaction']],
  ['只改一号仓百分比，保留其他内容', ['interaction', 'data']],
  ['Plot a line chart of daily rainfall', ['chart']],
  ['Show the message sequence', ['diagram']],
])('从本轮阅读目标选择资料  %s', (text, expected) => {
  expect(selectSkillModules(request(text))).toEqual(expected);
});

it('当前问题、视图和补充资料优先级明确，图内标签和助手消息不选择模块', () => {
  expect(selectSkillModules(request('只留主图', { view: chart }))).toEqual(['interaction']);
  expect(selectSkillModules(request('另外画一个流程图', { view: chart }))).toEqual(['diagram']);
  expect(selectSkillModules(request('另画新图，按温度排名', { view: chart }))).toEqual(['chart']);
  const view: View = { source: 'custom', chart: { ...chart.chart, title: '组件依赖关系' }, selection: [] };
  const history = [
    { role: 'user' as const, content: '画下单流程图' },
    { role: 'assistant' as const, content: '请调整滑块和分流比例' },
  ];
  const ask = (content: string) => request(content, { view, messages: [...history, { role: 'user', content }] });
  expect(selectSkillModules(ask('只改一下标注'))).toEqual(['chart']);
  expect(selectSkillModules(ask('按原来的要求继续'))).toEqual(['diagram']);
  expect(selectSkillModules(ask('继续画本月用量趋势'))).toEqual(['chart']);
  expect(selectSkillModules({ ...ask('请重试'), feedback: { question: '打开双图联动', reason: '请画一个架构图' } })).toEqual(['interaction']);
});

it('Skill 入口能找到每一份参考指引，链接也都指向仓内文件', () => {
  const root = new URL('../../../skills/rendx-visualize/', import.meta.url);
  const entry = readFileSync(new URL('SKILL.md', root), 'utf8');
  const links = Array.from(entry.matchAll(/\]\(references\/([^)]+\.md)\)/g), (match) => match[1]);
  const files = readdirSync(new URL('references/', root)).filter((name) => name.endsWith('.md'));
  expect(new Set(links)).toEqual(new Set(files));
});

it('同一条请求只注入所选资料，正反例在参考规则后追加，读数无需额外材料', () => {
  const entry = readFileSync(new URL('../../../skills/rendx-visualize/SKILL.md', import.meta.url), 'utf8');
  const compact = loadSkill(request('换成柱状图', { skillVariant: 'compact' })).body!;
  expect(skillFiles('compact')).toHaveLength(1);
  expect(skillFiles('routed')).toHaveLength(1 + SKILL_MODULES.length);
  expect(skillFiles('examples')).toHaveLength(1 + 2 * SKILL_MODULES.length);
  const selected = request('画仓储组件架构图');
  const withExamples = { ...selected, skillVariant: 'examples' as const };
  const routed = loadSkill(selected);
  const examples = loadSkill(withExamples);
  expect(routed.modules).toEqual(['diagram']);
  expect(examples.modules).toEqual(routed.modules);
  expect(routed.body?.startsWith(compact)).toBe(true);
  expect(examples.body?.startsWith(routed.body!)).toBe(true);
  for (const file of skillFiles('examples')) {
    const text = readFileSync(new URL('../../../' + file, import.meta.url), 'utf8').trim();
    expect(entry).toContain('(' + file.split('rendx-visualize/')[1] + ')');
    expect(routed.body!.includes(text)).toBe(/compact.md|references\/diagram.md/.test(file));
    expect(examples.body!.includes(text)).toBe(/compact.md|\/diagram.md/.test(file));
  }
  const [system, ...messages] = modelMessages(selected);
  expect(modelMessages(withExamples)).toEqual([{ role: 'system', content: system.content.replace(routed.body!, examples.body!) }, ...messages]);
  expect(loadSkill(request('季末合计是多少？', { skillVariant: 'examples' }))).toEqual({ body: compact, modules: [] });
  expect(loadSkill({ messages: selected.messages, skill: false })).toEqual({});
});

it('客户端无法指定模块和文件，旧版本保持兼容', () => {
  const selected = request('比较各站降雨趋势');
  expect(readRequest({ ...selected, skillModules: ['diagram'], files: ['outside.md'] })).toEqual(selected);
  expect(readRequest({ ...selected, skillVariant: 'examples' }).skillVariant).toBe('examples');
  for (const skillVariant of ['routed', 'examples']) expect(() => readRequest({ ...selected, skill: false, skillVariant })).toThrow('Skill 版本无效');
  const trace = { model: 'test', skill: true };
  expect(validTrace(trace)).toBe(true);
  expect(validTrace({ ...trace, skillVariant: 'routed', skillModules: [] })).toBe(true);
  for (const skillModules of [undefined, ['chart', 'chart'], ['file'], 'chart']) expect(validTrace({ ...trace, skillVariant: 'examples', skillModules })).toBe(false);
  expect(validTrace({ ...trace, skillVariant: 'compact', skillModules: [] })).toBe(false);
  expect(validTrace({ ...trace, skill: false, skillVariant: 'examples', skillModules: [] })).toBe(false);
});

it('纠错复用资料，工具解析失败仍然保留已报告的用量和路由', async () => {
  const events: ChatEvent[] = [];
  const prompts: string[] = [];
  await runTurn(
    request('画气温走势', { skillVariant: 'examples', repair: true }),
    {
      model: 'local',
      signal: new AbortController().signal,
      async generate({ onUsage, messages }) {
        prompts.push(messages[0].content);
        onUsage?.({ input: 10, output: 1, total: 11 });
        if (prompts.length === 2) throw new ModelOutputError('multiple-tools');
        return { tool: { name: 'draw_chart', arguments: '{}' }, args: {} };
      },
    },
    (e) => events.push(e),
  );
  expect(prompts).toHaveLength(2);
  expect(prompts[0]).toBe(prompts[1]);
  const trace = { skillVariant: 'examples', skillModules: ['chart'] };
  expect(events).toMatchObject([
    { type: 'trace', trace: { ...trace, repair: { usage: { input: 10 } } } },
    { type: 'trace', trace: { ...trace, usage: { input: 10 } } },
    { type: 'error', code: 'multiple-tools' },
  ]);
});

it('传输不接受同一轮纠错更换模块或更换 Skill 版本', async () => {
  const repair = { tool: { name: 'draw_chart' as const, arguments: '{}' }, reason: '请补全字段' };
  const trace: ModelTrace = { model: 'test', skill: true, skillVariant: 'routed', skillModules: ['chart'], repair };
  for (const change of [{ skillVariant: 'examples' }, { skillModules: ['data'] }]) {
    const events = [{ type: 'trace', trace }, { type: 'trace', trace: { ...trace, ...change, tool: repair.tool } }, { type: 'done' }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(events.map((e) => JSON.stringify(e)).join('\n') + '\n')));
    await expect(chat(request('绘制折线图', { repair: true }), new AbortController().signal, vi.fn())).rejects.toThrow('绘图记录无效');
  }
});
