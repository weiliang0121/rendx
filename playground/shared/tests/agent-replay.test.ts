import { describe, expect, it } from 'vitest';

import ordersSession from '../../../examples/capix/orders.json';
import { dispatchData, orderChart } from '../../agent/src/protocol';
import { projectSession, reduceFigure } from '../../agent/src/replay';

import type { FigureView, View } from '../../agent/src/protocol';
import type { Answer, Question } from '../../agent/src/session';

function chartView(view: FigureView) {
  if (view.source === 'diagram') throw new Error('预期得到数值图');
  return view;
}
const question: Question = { type: 'ask', at: 1, text: '私密问题', skill: false };
const answer: Answer = { type: 'answer', at: 2, status: 'ok', text: '私密回答', modelText: '私密原文', trace: { model: '私密模型', skill: false, tool: { name: 'draw_chart', arguments: '私密参数' } }, elapsedMs: 10 };
const daily: View = { source: 'daily', chart: orderChart('daily', ['周一', '周二'], 'line'), selection: [] };

describe('跨宿主图表重放', () => {
  it('示例从每日订单切到双图，按副图选区模拟两次分流', () => {
    const frames = projectSession(ordersSession);
    expect(frames.map(({ step }) => step)).toEqual([0, 1, 2, 3, 4]);
    expect(frames.every(({ figure, active, table, relatedTable }) => figure === 0 && active === 0 && !table && !relatedTable)).toBe(true);
    expect(chartView(frames[0].view).chart.mark).toBe('line');
    expect(chartView(frames[0].view).detail).toBeUndefined();
    expect(chartView(frames[1].view).detail).toEqual({ type: 'linked', focus: 'main' });
    expect(chartView(frames[1].view).selection).toEqual([]);
    expect(chartView(frames[2].view).detail).toEqual({ type: 'linked', focus: 'related' });
    expect(chartView(frames[2].view).selection).toEqual(['周三', '周四', '周五']);
    expect(frames.slice(3).map(({ view }) => view.source !== 'diagram' && view.detail?.type === 'dispatch' && dispatchData(view, view.detail.percent))).toEqual([
      { total: 342, percent: 60, first: 205, second: 137 },
      { total: 342, percent: 70, first: 239, second: 103 },
    ]);
  });

  it('保留原事件号，异步回复和表格开关不抢占当前图，各图状态独立', () => {
    const events = [question, { ...answer, status: 'error', error: '私密错误' }, { ...question, retry: true }, answer, { type: 'skill', enabled: true, at: 5 }, question, { type: 'select', figure: 0, labels: ['周三'], at: 7 }, { ...answer, view: daily, activate: false }, { type: 'table', figure: 1, open: true, at: 9 }, { type: 'export', figure: 1, at: 10 }, { type: 'detail', figure: 1, detail: { type: 'linked', focus: 'main' }, at: 11 }, { type: 'table', figure: 0, open: true, at: 12 }, question];
    const frames = projectSession({ ...ordersSession, events });
    expect(frames.map(({ step, figure, active, table }) => [step, figure, active, table])).toEqual([
      [0, 0, 0, false],
      [7, 0, 0, false],
      [8, 1, 0, false],
      [9, 1, 0, true],
      [11, 1, 1, true],
      [12, 0, 1, true],
    ]);
    expect(chartView(frames[4].view).selection).toEqual([]);
    expect(chartView(frames[5].view).selection).toEqual(['周三']);
    expect(JSON.stringify(frames)).not.toContain('私密');
  });

  it('无初始图时允许当前图为空，选区和图表字段与会话分离，未知字段不进入帧', () => {
    const extra = { trace: '私密附加字段' };
    const chart = { ...extra, title: '销量', unit: '件', labels: ['A'], mark: 'bar', series: [{ name: '销量', values: [2], ...extra }] };
    const view = { source: 'custom', chart, selection: [], ...extra };
    const labels = ['A'];
    const events = [question, { ...answer, view, activate: false }, { type: 'select', figure: 0, labels, at: 3, ...extra }, question, { ...answer, view: { ...daily, detail: { type: 'linked', focus: 'main', ...extra } }, activate: true }, { type: 'detail', figure: 1, at: 6, detail: { type: 'dispatch', percent: 80, ...extra } }];
    const frames = projectSession({ ...ordersSession, id: '私密标识', initial: { answer: '私密问候' }, events });
    expect(frames.map(({ active }) => active)).toEqual([null, 0, 1, 1]);
    expect(JSON.stringify(frames)).not.toContain('私密');
    chart.series[0].values[0] = 0;
    chart.labels[0] = 'B';
    labels.length = 0;
    expect(frames[1].view).toMatchObject({ chart: { labels: ['A'], series: [{ values: [2] }] }, selection: ['A'] });
  });

  it('沿用旧记录的主图默认值，只在卸载副图时重置副图表格', () => {
    const initial = { view: daily, table: true, relatedTable: false };
    const linked = reduceFigure(initial, { type: 'detail', detail: { type: 'linked', focus: 'related' } });
    const opened = reduceFigure(linked, { type: 'table', panel: 'related', open: true });
    const selected = reduceFigure(opened, { type: 'select', labels: ['周二'] });
    expect(chartView(selected.view).detail).toEqual({ type: 'linked', focus: 'main' });
    expect(selected.relatedTable).toBe(true);
    expect(reduceFigure(selected, { type: 'export' })).toBe(selected);
    const single = reduceFigure(selected, { type: 'detail' });
    expect(chartView(single.view).detail).toBeUndefined();
    expect(single).toMatchObject({ table: true, relatedTable: false, view: { selection: ['周二'] } });
    expect(linked.relatedTable).toBe(false);
    expect(chartView(opened.view).detail).toEqual({ type: 'linked', focus: 'related' });
  });

  it('拒绝无图、无效事件链、错误的订单日期次序和伪造渠道数据', () => {
    expect(() => projectSession({ ...ordersSession, initial: { answer: '' }, events: [question, answer] })).toThrow('没有可重放');
    expect(() => projectSession({ ...ordersSession, events: [answer] })).toThrow('会话格式');
    expect(() => projectSession({ ...ordersSession, events: [ordersSession.events[1]] })).toThrow('会话格式');
    const chart = orderChart('channel', ['周一', '周二'], 'bar');
    const input = { ...ordersSession, initial: { answer: '', view: { source: 'channel', chart, selection: [] } }, events: [] };
    expect(projectSession(input)).toHaveLength(1);
    chart.labels.reverse();
    expect(() => projectSession(input)).toThrow('内置订单');
    chart.labels.reverse();
    chart.series[1].values[0]++;
    expect(() => projectSession(input)).toThrow('内置订单');
  });

  it('限制事件、帧数和大图重复操作展开后的字节数', () => {
    expect(() => projectSession({ ...ordersSession, events: Array(1001).fill({ type: 'skill', enabled: true, at: 1 }) })).toThrow('事件过多');
    const events = Array.from({ length: 300 }, (_, i) => ({ type: 'table', open: i % 2 === 0, figure: 0, at: i }));
    expect(() => projectSession({ ...ordersSession, events })).toThrow('帧过多');
    const chart = { mark: 'line', title: '数值', unit: '', labels: Array.from({ length: 48 }, (_, i) => String(i) + '长'.repeat(30)), series: Array.from({ length: 4 }, (_, i) => ({ name: String(i), values: Array(48).fill(1e15) })) };
    const initial = { answer: '', view: { source: 'custom', chart, selection: [] } };
    expect(() => projectSession({ ...ordersSession, initial, events: events.slice(0, 290) })).toThrow('数据过大');
  });
});
