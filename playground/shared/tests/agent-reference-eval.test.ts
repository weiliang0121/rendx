// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { checkSkillTrace, runAssessment, suites } from '../../../bench/agent-visualization/assess';
import { experiment, experimentPlan } from '../../../bench/agent-visualization/eval';
import { replay } from '../../../bench/agent-visualization/replay';
import { diff, markdown } from '../../../bench/agent-visualization/report';
import { runTurn } from '../../agent/server/repair';
import { encodeReferences } from '../../agent/src/references';

import type { ChatEvent, ChatRequest, ModelTrace } from '../../agent/src/protocol';

afterEach(() => vi.unstubAllGlobals());

const compare = ['--compare', 'references'];
const transforms = ['--suite', 'transforms', '--transform'];
const calculations = ['--suite', 'calculations', '--calculate'];
const references = ['--suite', 'references', '--transform'];

it('对照只切换名称与 ID，预览按题集轮数和批次计算请求上限', () => {
  const plan = experimentPlan([...transforms, ...compare, '--live', '--repeat', '2', '--plan']);
  expect(plan.arms).toMatchObject([
    { transform: true, references: false },
    { transform: true, references: true },
  ]);
  expect(plan.order).toEqual([0, 1, 1, 0]);
  expect(plan.maxRequests).toBe(56);
  for (const args of [['--references'], compare, ['--suite', 'references'], ['--suite', 'references', '--calculate', ...compare], ['--suite', 'complex', '--calculate', '--references'], ['--suite', 'transforms', '--calculate', ...compare], ['--suite', 'calculations', '--transform', ...compare], [...transforms, '--references', ...compare], [...transforms, '--repair', ...compare], [...calculations, '--transform', '--references'], [...references, '--references', '--compare', 'transform']]) expect(() => experimentPlan(args)).toThrow();
});

it.each([
  { args: transforms, tool: 'transform_chart' },
  { args: calculations, tool: 'calculate_chart' },
  { args: references, tool: 'transform_chart' },
])('$args 离线两组以同一上文、工具和答案判分，只在 ID 组编码参数', async ({ args, tool }) => {
  const plan = experimentPlan([...args, '--context', 'fixed', ...compare]);
  const { report } = await experiment(plan);
  const turns = plan.arms[0].turns;
  const [names, ids] = report.groups;
  expect(report.comparison).toMatchObject({ variable: 'references', bothPassed: turns, changedContext: [] });
  expect(names.metrics.references).toBeUndefined();
  expect(ids.metrics.references).toEqual({ offered: turns, called: turns, passed: turns, invalid: 0 });
  expect(markdown(report)).toContain('ID 解析失败');
  expect(JSON.stringify(report)).not.toContain('datasetId');
  for (const arm of plan.arms) {
    await runAssessment(arm, ({ request, sample, events }) => {
      const trace = events.find((e) => e.type === 'trace')?.trace;
      expect(sample.tool).toBe(tool);
      expect(!!request.references).toBe(arm.references);
      expect(trace?.references).toBe(request.references);
      expect(sample.references).toBe(trace?.references);
      const params = JSON.parse(trace!.tool!.arguments);
      if (arm.references) expect(params.datasetId).toEqual(expect.any(String));
      else expect(params).not.toHaveProperty('datasetId');
    });
  }
  const first = { ...report, groups: [names] };
  const second = { ...report, groups: [ids] };
  expect(diff(first, second).comparison).toEqual(report.comparison);
  ids.skill = false;
  expect(() => diff(first, second)).toThrow('多个变量');
});

it('拒绝缺失、偷换的 ID 开关，读数专用轮次不允许绘图，澄清不算 ID 解析失败', () => {
  const { initial, turns } = suites.calculations[0];
  const request: ChatRequest = { messages: [{ role: 'user', content: turns[0].question }], view: initial, calculate: true, references: true };
  const trace: ModelTrace = { model: 'mock', skill: true, calculate: true, references: true, tool: { name: 'ask_clarification', arguments: '{}' } };
  const event: ChatEvent = { type: 'trace', trace };
  expect(() => checkSkillTrace(request, [event])).not.toThrow();
  expect(() => checkSkillTrace(request, [])).toThrow('实际设置');
  expect(() => checkSkillTrace({ ...request, references: false }, [event])).toThrow('实际设置');
  expect(() => checkSkillTrace(request, [{ type: 'trace', trace: { ...trace, references: undefined } }])).toThrow('实际设置');
  expect(() => checkSkillTrace(request, [{ type: 'trace', trace: { ...trace, tool: { name: 'draw_chart', arguments: '{}' } } }])).toThrow('实际设置');
  expect(() => checkSkillTrace(request, [event, { type: 'error', code: 'invalid-reference', message: '无效' }])).toThrow('不一致');
});

it.each([calculations, transforms].map((args) => ({ args })))('$args 区分 ID 解析失败、普通拒绝和澄清，失败用原参数和原图重新执行', async ({ args }) => {
  let index = 0;
  const network = vi.fn(async (_url: URL, init: RequestInit) => {
    const request: ChatRequest = JSON.parse(String(init.body));
    const events: ChatEvent[] = [];
    const i = index++;
    await runTurn(
      request,
      {
        model: 'mock',
        signal: new AbortController().signal,
        async generate() {
          const name = i === 1 ? 'ask_clarification' : request.calculate ? 'calculate_chart' : 'transform_chart';
          const args = name === 'ask_clarification' ? { question: '需要哪些系列？' } : i === 2 ? encodeReferences(name, { scope: 'visible' }, request.view) : { datasetId: 'expired', scope: 'visible' };
          return { tool: { name, arguments: JSON.stringify(args) }, args };
        },
      },
      (event) => events.push(event),
    );
    return new Response(events.map((e) => JSON.stringify(e)).join('\n'));
  });
  vi.stubGlobal('fetch', network);
  const plan = experimentPlan([...args, '--references', '--context', 'fixed', '--live', '--save', 'trial']);
  const { report, records } = await experiment(plan);
  const turns = plan.arms[0].turns;
  const group = report.groups[0];
  expect(group.metrics.references).toEqual({ offered: turns, called: turns - 1, passed: 0, invalid: turns - 2 });
  expect(group.results[0]).toMatchObject({ failure: 'invalid-reference', diagnosis: { stage: 'validation', resolution: 'reproduced' } });
  expect(group.results[2].failure).toBe('rejected');
  expect(JSON.stringify(report)).not.toContain('expired');
  const results = await replay(report, records);
  expect(network).toHaveBeenCalledTimes(turns);
  expect(results.every((r) => !r.changed && r.mode === 'host')).toBe(true);
  expect(results[0]).toMatchObject({ current: 'invalid-reference', diagnosis: { stage: 'validation', resolution: 'reproduced' } });
  // 只把捕获参数替换成有效但选错系列的 ID，保留原先的拒绝事件。两次都未过题也应报告变化。
  const replaced = structuredClone(records);
  const tool = replaced[0].events.find((e) => e.type === 'trace')!.trace.tool!;
  const view = replaced[0].request.view;
  if (tool.name === 'calculate_chart') tool.arguments = JSON.stringify(encodeReferences(tool.name, { operation: 'sum', scope: 'visible', series: '已扫描', format: 'value' }, view));
  else tool.arguments = JSON.stringify(encodeReferences('transform_chart', { scope: 'visible', series: ['样衣'] }, view));
  expect((await replay(report, replaced))[0]).toMatchObject({ changed: true, original: 'invalid-reference', diagnosis: { stage: group.calculate ? 'read' : 'chart', resolution: 'reproduced' } });
  expect(network).toHaveBeenCalledTimes(turns);
  const changed = structuredClone(records);
  delete changed[0].request.references;
  await expect(replay(report, changed)).rejects.toThrow('不一致');
  const event = records[0].events.find((e) => e.type === 'trace')!;
  delete event.trace.references;
  await expect(replay(report, records)).rejects.toThrow('实际设置');
  event.trace.references = true;
  group.references = false;
  await expect(replay(report, records)).rejects.toThrow('不一致');
  group.references = true;
  delete group.results[0].references;
  await expect(replay(report, records)).rejects.toThrow('不一致');
});
