// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { gradeResponse } from '../../../bench/agent-visualization/answer';
import { checkSkillTrace } from '../../../bench/agent-visualization/assess';
import baseline from '../../../bench/agent-visualization/baselines/calculations-v1.json';
import { calculations } from '../../../bench/agent-visualization/calculations';
import { dataset } from '../../../bench/agent-visualization/catalog';
import { experiment, experimentPlan } from '../../../bench/agent-visualization/eval';
import { replay } from '../../../bench/agent-visualization/replay';
import { diff, markdown } from '../../../bench/agent-visualization/report';
import { readRequest } from '../../agent/server/intent';
import { runTurn } from '../../agent/server/repair';
import { calculationAnswer, readCalculation } from '../../agent/src/calculation';
import { orderChart } from '../../agent/src/protocol';

import type { ChatEvent, ChatRequest, View } from '../../agent/src/protocol';

const view: View = {
  source: 'custom',
  chart: {
    title: '探头偏差',
    mark: 'line',
    unit: '℃',
    labels: ['点火', '升温', '保温', '冷却'],
    series: [
      { name: '甲', values: [-1.5, 0, 1.25, -0.5] },
      { name: '乙', values: [0.5, -0.25, -1.5, 0] },
    ],
  },
  selection: ['冷却', '升温'],
};
const input: ChatRequest = { messages: [{ role: 'user', content: '两支探头同一阶段最多相差多少度？只回数字。' }], calculate: true, view };
const gap = { operation: 'maxGap', series: '甲', other: '乙', scope: 'visible', format: 'value' };
const tool = (args: unknown) => ({ name: 'calculate_chart' as const, arguments: JSON.stringify(args) });
const answer = (args: unknown, chart = view) => calculationAnswer(tool(args), chart);

describe('只读计算工具', () => {
  it.each([
    ['比较两支探头，同一阶段相差最多是多少？只报数字。', ['calculate_chart', 'ask_clarification']],
    ['不用画新图，探头甲合计多少？', ['calculate_chart', 'ask_clarification']],
    ['算出总和之后画一张图', ['draw_chart', 'draw_diagram', 'ask_clarification']],
    ['帮忙补上漏掉的记录', ['draw_chart', 'draw_diagram', 'ask_clarification']],
    ['分析一下这张图', ['draw_chart', 'draw_diagram', 'ask_clarification', 'calculate_chart']],
  ] as const)('区分计算、编辑和开放问题  %s', async (content, names) => {
    const events: ChatEvent[] = [];
    await runTurn(
      { ...input, messages: [{ role: 'user', content }] },
      {
        model: 'mock',
        signal: new AbortController().signal,
        async generate({ tools, messages, onText }) {
          expect(tools.map((t) => t.function.name)).toEqual(names);
          if (names.length === 2) {
            expect(messages[0].content).not.toContain('"orders":');
            expect(messages[0].content).toContain('"view":');
          }
          onText('直接回复');
          return undefined;
        },
      },
      (event) => events.push(event),
    );
    expect(events.at(-1)?.type).toBe('done');
    const trace = events.find((e) => e.type === 'trace')!.trace;
    expect(!!trace.calculate).toBe(names.some((name) => name === 'calculate_chart'));
  });

  it('严格按提问当时的视图和范围计算，默认说明与只回数字各自可用', () => {
    expect(answer(gap)).toBe('2.75');
    expect(answer({ ...gap, scope: 'selection' })).toBe('0.5');
    expect(answer({ ...gap, format: 'summary' })).toContain('保温');
    expect(answer({ ...gap, format: 'summary' })).toContain('2.75℃');
    expect(answer({ operation: 'difference', series: '甲', from: '升温', to: '冷却', scope: 'selection', format: 'value' })).toBe('-0.5');
    expect(answer({ operation: 'rank', series: '甲', order: 'desc', scope: 'selection', format: 'labels' })).toBe('升温、冷却');
    expect(() => answer({ ...gap, scope: 'selection' }, { ...view, selection: [] })).toThrow('选中');
    expect(() => answer({ operation: 'difference', series: '乙', from: '保温', to: '升温', scope: 'selection' })).toThrow();
    expect(() => answer({ operation: 'share', series: '乙', label: '冷却', scope: 'visible' })).toThrow();
  });

  it('读图占比的摘要和数字均按十进制四舍五入，选区外的数值不计入分母', () => {
    const chart = { ...view.chart, series: [{ name: '甲', values: [1, 201, 2, 19799] }] };
    const query = { operation: 'share', scope: 'selection', series: '甲', label: '升温' };
    expect(answer(query, { ...view, chart })).toBe('升温占选区内甲合计的 1.01%。');
    expect(answer({ ...query, format: 'value' }, { ...view, chart })).toBe('1.01');
    expect(answer({ ...query, scope: 'visible', format: 'value' }, { ...view, chart })).toBe('1');
  });

  it('联动副图按主图选区核算，内置数据从订单重建，不能凭空指定副图或越过选区', () => {
    const linked: View = { source: 'daily', chart: orderChart('daily', ['周一', '周四'], 'line'), selection: ['周四'], detail: { type: 'linked', focus: 'related' } };
    linked.chart.series[0].values[1] = 999;
    const snapshot = readRequest({ ...input, view: linked }).view as View;
    const query = { operation: 'sum', series: '订单量', scope: 'selection', format: 'value' };
    expect(answer(query, snapshot)).toBe('135');
    expect(answer({ ...query, panel: 'related', series: 'App' }, snapshot)).toBe('70');
    expect(() => answer({ ...query, panel: 'related' }, view)).toThrow('联动');
    expect(() => answer({ ...query, panel: 'related', series: 'App' }, { ...snapshot, detail: undefined })).toThrow('联动');
    expect(() => answer({ ...query, operation: 'share', label: '周一' }, snapshot)).toThrow();
  });

  it('未开启、没有数值图或参数不合规时不暴露计算能力', () => {
    expect(readRequest({ ...input, view: undefined }).calculate).toBeUndefined();
    expect(() => readRequest({ ...input, calculate: 'true' })).toThrow('计算');
    expect(() => calculationAnswer(tool(gap))).toThrow('数值图');
    for (const change of [{ values: [99] }, { other: undefined }, { operation: 'constructor' }, { scope: 'all' }, { panel: 'dispatch' }, { expression: 'a + b' }, { format: 'labels' }, { series: '' }, { target: 0 }, { label: '升温' }]) {
      expect(readCalculation(tool({ ...gap, ...change }))).toBeUndefined();
    }
  });

  it('模型只选参数，宿主只交付一次结果，拒绝缺失数据时不重试', async () => {
    for (const args of [gap, { ...gap, other: '丙' }]) {
      const events: ChatEvent[] = [];
      const generate = vi.fn(async () => ({ tool: tool(args), args }));
      await runTurn({ ...input, repair: true }, { model: 'mock', generate, signal: new AbortController().signal }, (e) => events.push(e));
      expect(generate).toHaveBeenCalledOnce();
      expect(generate).toHaveBeenCalledWith(expect.objectContaining({ tools: expect.arrayContaining([expect.objectContaining({ function: expect.objectContaining({ name: 'calculate_chart' }) })]) }));
      expect(events[0]).toMatchObject({ type: 'trace', trace: { calculate: true, tool: tool(args) } });
      if (args === gap) expect(events.slice(1)).toEqual([{ type: 'text', text: '2.75' }, { type: 'done' }]);
      else expect(events.slice(1)).toMatchObject([{ type: 'error', feedback: expect.stringContaining('无法计算') }]);
    }
  });
});

describe('计算对照与回放', () => {
  it('初次对照和调整后的回归分别保留，逐组核对调用、最终答案和复查总数', () => {
    expect(baseline.experiments.map((e) => e.version)).toEqual(['initial', 'read']);
    for (const trial of baseline.experiments) {
      for (const run of trial.runs) {
        const data = dataset(run.dataset.suite as Parameters<typeof dataset>[0]);
        expect(data).toMatchObject(run.dataset);
        const planned = data.cases.reduce((n, row) => n + row.turns, 0) * run.repeat;
        const [before, after] = run.groups;
        expect(after.passed - before.passed).toBe(run.improved - run.regressed);
        expect(after.tokens.input - before.tokens.input).toBeCloseTo(planned * run.meanInputDelta);
        expect(run.replayed).toBe(2 * planned - before.passed - after.passed);
        for (const group of run.groups) {
          expect(group.attempted).toBe(planned);
          if (group.calculation) {
            expect(group.calculation.called).toBeLessThanOrEqual(group.calculation.offered);
            expect(group.calculation.passed).toBeLessThanOrEqual(group.calculation.called);
          }
          if ('byOperation' in group && group.byOperation) expect(Object.values(group.byOperation).reduce((s, n) => s + n, 0)).toBe(group.passed);
        }
      }
    }
  });

  it('开关是唯一的变量，离线走宿主而且两组用相同的答案判分', async () => {
    const args = ['--suite', 'calculations', '--context', 'fixed'];
    const plan = experimentPlan([...args, '--compare', 'calculate']);
    const { report } = await experiment(plan);
    expect(report.comparison).toMatchObject({ variable: 'calculate', bothPassed: 15 });
    expect(report.groups[0].metrics.calculation).toBeUndefined();
    expect(report.groups[1].metrics.calculation).toEqual({ offered: 15, called: 15, passed: 15 });
    expect(markdown(report)).toContain('实际调用');
    expect(() => experimentPlan(['--calculate', '--compare', 'calculate'])).toThrow();
    const first = await experiment(experimentPlan(args)),
      second = await experiment(experimentPlan([...args, '--calculate']));
    expect(diff(first.report, second.report).comparison.variable).toBe('calculate');
    expect(() => checkSkillTrace(input, [{ type: 'trace', trace: { skill: true, model: 'mock' } }])).toThrow();
    expect(() => checkSkillTrace({ ...input, calculate: false }, [{ type: 'trace', trace: { skill: true, model: 'mock', tool: tool(gap) } }])).toThrow();
  });

  it('拒绝工具前的数字草稿、额外的图形和多条文字拼接成的结果', () => {
    const turn = calculations[0].turns[0];
    if (turn.tool !== 'text') throw new Error('缺少题目');
    const trace: ChatEvent = { type: 'trace', trace: { skill: true, model: 'mock', calculate: true, tool: tool(turn.calculation) } };
    const text: ChatEvent = { type: 'text', text: turn.reply };
    const done: ChatEvent = { type: 'done' };
    expect(gradeResponse(turn, [{ type: 'text', text: '999' }, trace, text, done]).failure).toBeNull();
    for (const events of [
      [text, trace, done],
      [trace, text, text, done],
      [trace, text, { type: 'chart' as const, view, caption: 'ok' }, done],
    ])
      expect(gradeResponse(turn, events).failure).toBe('invalid-calculation');
  });

  it('错误的计算请求保留原参数，离线复查时重新计算，识别被替换的开关', async () => {
    const network = vi.fn(
      async () =>
        new Response(
          [
            { type: 'trace', trace: { skill: true, model: 'mock', calculate: true, tool: tool(gap) } },
            { type: 'error', message: '无效', feedback: '无法计算，请核对范围内的分类和系列。占比要求各项非负且合计大于零。' },
          ]
            .map((e) => JSON.stringify(e))
            .join('\n'),
        ),
    );
    vi.stubGlobal('fetch', network);
    try {
      const { report, records } = await experiment(experimentPlan(['--suite', 'calculations', '--calculate', '--live', '--save', 'trial']));
      const check = await replay(report, records);
      expect(check).toHaveLength(15);
      expect(check.every((r) => !r.changed && r.mode === 'host' && r.diagnosis?.resolution === 'reproduced')).toBe(true);
      expect(network).toHaveBeenCalledTimes(15);
      delete records[0].request.calculate;
      await expect(replay(report, records)).rejects.toThrow('不一致');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
