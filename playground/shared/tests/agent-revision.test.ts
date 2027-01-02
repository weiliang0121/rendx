import { describe, expect, it } from 'vitest';

import { orderChart } from '../../agent/src/protocol';
import { projectSession } from '../../agent/src/replay';
import { canReplaceView, describeStep, isSession, validView } from '../../agent/src/session';

import type { View } from '../../agent/src/protocol';
import type { Answer, Question, Session } from '../../agent/src/session';

const daily: View = { source: 'daily', chart: orderChart('daily', ['周一', '周二'], 'line'), selection: [] };
const channel: View = { source: 'channel', chart: orderChart('channel', ['周二'], 'bar'), selection: [] };
const session: Session = { version: 1, id: '私密会话', createdAt: 0, updatedAt: 0, initial: { answer: '私密问候', view: daily }, skill: false, events: [] };
const target = { figure: 0, revision: 0 };
const ask: Question = { type: 'ask', at: 1, text: '私密问题', skill: false, view: daily, target };
const answer: Answer = { type: 'answer', at: 2, status: 'ok', text: '私密回复', modelText: '私密原文', trace: { model: '私密模型', skill: false }, elapsedMs: 10 };
const update: Answer = { ...answer, view: channel, activate: true, replace: target };

function accepts(...events: unknown[]) {
  return isSession({ ...session, events });
}

describe('同图多轮更新', () => {
  it('澄清只记录问题，不改变图的版本，取消或失败仍可恢复', () => {
    const text = '需要哪个指标？';
    const tool = { name: 'ask_clarification' as const, arguments: JSON.stringify({ question: text }) };
    const trace = { ...answer.trace, tool };
    const clarification = { ...answer, text, modelText: text, trace };
    expect(accepts(ask, clarification, ask, update)).toBe(true);
    expect(describeStep(clarification)).toBe('澄清问题');
    expect(projectSession({ ...session, events: [ask, clarification] })).toHaveLength(1);
    for (const status of ['stopped', 'error']) expect(accepts(ask, { ...clarification, status, text: '', modelText: '' })).toBe(true);
    const invalid = [
      { text: '另一条问题' },
      { modelText: '不应保留的草稿' },
      { view: daily, activate: true },
      { view: channel, replace: target, activate: true },
      { trace: { ...trace, tool: { ...tool, arguments: '{"question":""}' } } },
      {
        trace: { ...trace, repair: { tool: { name: 'draw_chart', arguments: '{}' }, reason: '失败' } },
        status: 'error',
      },
      { trace: { ...answer.trace, repair: { tool, reason: '失败' } }, status: 'stopped' },
    ];
    for (const change of invalid) {
      expect(accepts({ ...ask, repair: true }, { ...clarification, ...change })).toBe(false);
    }
  });

  it('纠错记录必须对应本轮授权和最终图形，旧会话、取消和手动重试仍可读取', () => {
    const tool = { name: 'draw_chart', arguments: '{}' };
    const repair = { tool, reason: '缺少分类' };
    const trace = { ...answer.trace, repair, tool };
    const question = { ...ask, repair: true };
    const corrected = { ...update, trace };
    const stopped = { ...answer, status: 'stopped', trace: { ...answer.trace, repair } };
    expect(accepts(ask, update)).toBe(true);
    expect(accepts(question, corrected)).toBe(true);
    expect(accepts(question, stopped, { ...ask, retry: true }, update)).toBe(true);
    expect(accepts(question, stopped, { ...ask, retry: true }, corrected)).toBe(false);
    expect(accepts(ask, corrected)).toBe(false);
    expect(accepts({ ...ask, repair: 1 }, update)).toBe(false);
    expect(accepts(question, { ...answer, trace })).toBe(false);
    const diagram = { ...tool, name: 'draw_diagram' };
    expect(accepts(question, { ...update, trace: { ...trace, tool: diagram, repair: { ...repair, tool: diagram } } })).toBe(false);
    for (const invalid of [false, { ...repair, reason: '' }, { ...repair, reason: 'a'.repeat(301) }, { ...repair, tool: { name: 'other', arguments: '' } }, { ...repair, usage: { input: 1, output: -2, total: 3 } }]) {
      expect(accepts(question, { ...update, trace: { ...trace, repair: invalid } })).toBe(false);
    }
    const projected = projectSession({ ...session, events: [question, corrected] });
    expect(JSON.stringify(projected)).not.toContain(repair.reason);
  });

  it('回放保留每次快照，更新重置两张表，新图沿用追加顺序，非激活更新保留当前图', () => {
    const selected: View = { ...daily, selection: ['周二'], detail: { type: 'linked', focus: 'related' } };
    const first = { figure: 0, revision: 4 };
    const second = { figure: 0, revision: 5 };
    const view = { ...structuredClone(channel), note: '私密字段' };
    const events = [
      { type: 'detail', at: 1, figure: 0, detail: { type: 'linked', focus: 'main' } },
      { type: 'select', at: 2, figure: 0, panel: 'related', labels: ['周二'] },
      { type: 'table', at: 3, figure: 0, open: true },
      { type: 'table', at: 4, figure: 0, panel: 'related', open: true },
      { ...ask, target: first, view: selected },
      { type: 'export', at: 6, figure: 0, panel: 'related' },
      { ...update, replace: first, view },
      { ...ask, target: undefined },
      { ...answer, view: daily, activate: true },
      { ...ask, target: second, view: channel },
      { type: 'select', at: 11, figure: 1, labels: ['周一'] },
      { ...update, replace: second, view: daily, activate: false },
      { type: 'select', at: 13, figure: 0, labels: ['周一'] },
      { type: 'table', at: 14, figure: 1, open: true },
    ];
    const input = { ...session, events };
    const before = structuredClone(input);
    const frames = projectSession(input);
    expect(input).toEqual(before);
    expect(frames.slice(4).map(({ step, figure, active, table, relatedTable }) => [step, figure, active, table, relatedTable])).toEqual([
      [4, 0, 0, true, true],
      [7, 0, 0, false, false],
      [9, 1, 1, false, false],
      [11, 1, 1, false, false],
      [12, 0, 1, false, false],
      [13, 0, 0, false, false],
      [14, 1, 0, true, false],
    ]);
    expect(frames[4].view).toEqual(selected);
    expect(frames[5].label).toBe(describeStep(update));
    expect(frames[5].label).toBe('更新图 1 · 分渠道订单');
    expect(frames[9].view).toMatchObject({ selection: ['周一'] });
    expect(frames[10].view).toMatchObject({ selection: ['周一'] });
    expect(JSON.stringify(frames)).not.toMatch(/私密|target|replace|revision/);
    view.chart.series[0].values[0]++;
    expect(frames[5].view).toEqual(channel);
  });

  it('发问时切换到指定图，重试和非激活回复保留等待期间新选的图', () => {
    const events = [{ ...ask, target: undefined }, { ...answer, view: daily, activate: true }, ask, { type: 'table', at: 4, figure: 1, open: true }, { ...answer, status: 'stopped' }, { type: 'select', at: 6, figure: 1, labels: ['周二'] }, { ...ask, retry: true }, { ...update, activate: false }];
    expect(projectSession({ ...session, events }).map(({ step, figure, active }) => [step, figure, active])).toEqual([
      [0, 0, 0],
      [2, 1, 1],
      [4, 1, 0],
      [6, 1, 1],
      [8, 0, 1],
    ]);
  });

  it('重试恢复菜单焦点但不能用它替换原问题的提交基线', () => {
    const before = [{ ...ask, target: undefined }, { ...answer, view: channel, activate: true }, ask, { ...answer, status: 'error' }];
    const retryFocus = { figure: 1, mode: 'update' };
    const retry = { ...ask, retry: true, retryFocus };
    const appended = { ...answer, view: daily, activate: false };
    for (const mode of ['new', 'update']) {
      const events = [...before, { ...retry, retryFocus: { ...retryFocus, mode } }, appended];
      expect(projectSession({ ...session, events }).at(-1)).toMatchObject({ figure: 2, active: 1 });
    }
    expect(accepts(...before, { ...retry, view: channel, target: { figure: 1, revision: 0 } })).toBe(false);
    expect(accepts(...before, { ...ask, retryFocus })).toBe(false);
    for (const invalid of [null, { figure: 2, mode: 'new' }, { figure: 0, mode: 'dataset' }, { figure: '1', mode: 'update' }]) {
      expect(accepts(...before, { ...retry, retryFocus: invalid })).toBe(false);
    }
  });

  it('提问核对图号、版本、选区、联动焦点和图表快照，旧会话不要求指定目标', () => {
    expect(accepts({ ...ask, target: undefined }, { ...update, replace: undefined })).toBe(true);
    expect(accepts(ask)).toBe(true);
    for (const invalid of [null, 0, {}, { figure: '0', revision: 0 }, { figure: 1, revision: 0 }, { figure: 0, revision: -1 }, { figure: 0, revision: 0.5 }, { figure: 0, revision: 1 }]) {
      expect(accepts({ ...ask, target: invalid })).toBe(false);
      expect(accepts(ask, { ...update, replace: invalid })).toBe(false);
    }
    for (const view of [undefined, channel, { ...daily, selection: ['周一'] }, { ...daily, chart: { ...daily.chart, mark: 'bar' } }, { ...daily, chart: orderChart('daily', ['周一'], 'line') }]) {
      expect(accepts({ ...ask, view })).toBe(false);
    }
    const linked = { type: 'linked', focus: 'main' };
    const detail = { type: 'detail', figure: 0, at: 1, detail: linked };
    const select = { type: 'select', figure: 0, at: 2, panel: 'related', labels: ['周一'] };
    const question = { ...ask, target: { figure: 0, revision: 2 }, view: { ...daily, selection: ['周一'], detail: linked } };
    expect(accepts(detail, select, question)).toBe(false);
    expect(accepts(detail, select, { ...question, view: { ...question.view, detail: { ...linked, focus: 'related' } } })).toBe(true);
  });

  it('旧会话可恢复历史订单和超长标题，指定版本的提问仍核对现行数据', () => {
    const historical = structuredClone(daily);
    historical.chart.series[0].values[0]++;
    const legacy = { ...channel, chart: { ...channel.chart, title: '旧'.repeat(61) } };
    const initial = { answer: '', view: historical };
    const events = [
      { ...ask, target: undefined, view: historical },
      { ...answer, view: legacy, activate: false },
      { type: 'table', figure: 0, at: 3, open: true },
      { type: 'select', figure: 1, at: 4, labels: ['周二'] },
    ];
    expect(isSession({ ...session, initial, events })).toBe(true);
    expect(isSession({ ...session, initial, events: [{ ...ask, view: historical }] })).toBe(false);
    expect(isSession({ ...session, initial, events: [...events, { ...ask, target: { figure: 1, revision: 1 }, view: { ...legacy, selection: ['周二'] } }] })).toBe(false);
  });

  it('只有本轮成功的图表回复能覆盖指定版本，后续操作只引用更新后的图', () => {
    expect(accepts(ask, answer)).toBe(true);
    expect(accepts({ ...ask, target: undefined }, update)).toBe(false);
    for (const change of [{ status: 'stopped' }, { status: 'error' }, { view: undefined }, { activate: undefined }]) expect(accepts(ask, { ...update, ...change })).toBe(false);
    expect(accepts(ask, update, { type: 'table', at: 3, figure: 1, open: true })).toBe(false);
    expect(accepts(ask, update, { type: 'select', at: 3, figure: 0, labels: ['周一'] })).toBe(false);
    expect(accepts(ask, update, { ...ask, view: channel })).toBe(false);
    expect(accepts(ask, update, { ...ask, view: channel, target: { figure: 0, revision: 1 } })).toBe(true);
    const forged = structuredClone(channel);
    forged.chart.series[1].values[0]++;
    expect(validView(forged)).toBe(false);
    expect(validView({ ...channel, chart: { ...channel.chart, labels: Array(1) } })).toBe(false);
    expect(validView({ ...channel, chart: { ...channel.chart, series: Array(2) } })).toBe(false);
    expect(() => projectSession({ ...session, events: [ask, { ...update, view: forged }] })).toThrow('会话格式');
  });

  it('等待期间的选区、模式和开关都使回复过期，即使视图恢复原样也只能追加', () => {
    for (const action of [{ type: 'select', labels: [] }, { type: 'detail' }, { type: 'table', open: true }]) {
      const event = { ...action, figure: 0, at: 2 };
      expect(accepts(ask, event, update)).toBe(false);
      expect(accepts(ask, event, { ...update, replace: { figure: 0, revision: 1 } })).toBe(false);
      expect(accepts(ask, event, { ...update, replace: undefined, activate: false })).toBe(true);
    }
  });

  it('重试复用失败问题的快照，禁止把旧基线提升到新版本', () => {
    const error = { ...answer, status: 'error' };
    const retry = { ...ask, retry: true };
    const table = { type: 'table', figure: 0, at: 3, open: true };
    expect(accepts(ask, error, retry, update)).toBe(true);
    expect(accepts(ask, error, table, retry, { ...update, replace: undefined, activate: false })).toBe(true);
    expect(accepts(ask, error, table, retry, update)).toBe(false);
    expect(accepts(ask, error, table, { ...retry, target: { figure: 0, revision: 1 } })).toBe(false);
    expect(accepts(ask, error, { ...retry, view: channel })).toBe(false);
    expect(accepts(ask, error, { ...retry, target: undefined })).toBe(false);
  });

  it('自定义图允许改图形和按序筛选，拒绝换数据、改数值、调换系列和分类', () => {
    const custom: View = {
      source: 'custom',
      chart: {
        title: '销量',
        unit: '件',
        labels: ['甲', '乙', '丙'],
        mark: 'bar',
        series: [
          { name: '一店', values: [1, 2, 3] },
          { name: '二店', values: [4, 5, 6] },
        ],
      },
      selection: [],
    };
    const subset: View = {
      ...custom,
      chart: {
        ...custom.chart,
        labels: ['甲', '丙'],
        mark: 'line',
        series: [
          { name: '一店', values: [1, 3] },
          { name: '二店', values: [4, 6] },
        ],
      },
    };
    const replace = (view: View) =>
      isSession({
        ...session,
        initial: { answer: '', view: custom },
        events: [
          { ...ask, view: custom },
          { ...update, view },
        ],
      });
    expect(replace(subset)).toBe(true);
    expect(replace({ ...custom, chart: { ...custom.chart, mark: 'area' } })).toBe(true);
    expect(replace(daily)).toBe(false);
    expect(accepts(ask, { ...update, view: custom })).toBe(false);
    expect(canReplaceView(subset, custom)).toBe(false);
    const [first, second] = subset.chart.series;
    for (const change of [
      { title: '库存' },
      { unit: '箱' },
      { series: [first] },
      { series: [second, first] },
      { series: [first, { ...second, name: '三店' }] },
      { series: [first, { ...second, values: [4, 7] }] },
      {
        labels: ['丙', '甲'],
        series: [
          { ...first, values: [3, 1] },
          { ...second, values: [6, 4] },
        ],
      },
    ]) {
      expect(replace({ ...subset, chart: { ...subset.chart, ...change } })).toBe(false);
    }
  });
});
