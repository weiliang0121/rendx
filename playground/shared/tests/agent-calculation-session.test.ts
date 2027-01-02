// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { orderChart } from '../../agent/src/protocol';
import { projectSession } from '../../agent/src/replay';
import { describeStep, isSession } from '../../agent/src/session';
import { ChatError, chat, nextRequest } from '../../agent/src/transport';

import type { ChatEvent, ModelTrace, View } from '../../agent/src/protocol';
import type { Answer, Question, Session } from '../../agent/src/session';

const view: View = { source: 'daily', chart: orderChart('daily', ['周一', '周二', '周三'], 'line'), selection: ['周一', '周三'] };
const session: Session = { version: 1, id: 'demo', createdAt: 0, updatedAt: 0, initial: { answer: '', view }, skill: false, events: [] };
const ask: Question = { type: 'ask', at: 1, text: '选中的订单合计多少？只要数字。', skill: false, calculate: true, view, target: { figure: 0, revision: 0 } };
const query = { operation: 'sum', series: '订单量', scope: 'selection', format: 'value' };
const tool = { name: 'calculate_chart' as const, arguments: JSON.stringify(query) };
const trace: ModelTrace = { model: 'demo', skill: false, calculate: true, tool };
// 周一和周三共 78 + 96 单。全图另外包含周二的 112 单。
const answer: Answer = { type: 'answer', at: 3, status: 'ok', text: '174', modelText: '174', trace, elapsedMs: 2 };
const request = nextRequest([], ask.text, view, { skill: false, calculate: true });
const call: ChatEvent = { type: 'trace', trace };
const result: ChatEvent = { type: 'text', text: '174' };
const draft: ChatEvent = { type: 'text', text: '估计有 200 单' };
const chart: ChatEvent = { type: 'chart', view, caption: '订单' };

function accepts(...events: unknown[]) {
  return isSession({ ...session, events });
}

function mockStream(...events: ChatEvent[]) {
  const body = [...events, { type: 'done' }].map((event) => JSON.stringify(event) + '\n').join('');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
}

afterEach(() => vi.unstubAllGlobals());

describe('读图计算的会话恢复', () => {
  it('旧档按原规则复算 1.005%，新档和实时回复只接受十进制舍入', async () => {
    const source: View = { source: 'custom', chart: { title: '数量', unit: '件', labels: ['甲', '乙'], mark: 'bar', series: [{ name: '销量', values: [201, 19799] }] }, selection: [] };
    const share = { ...trace, tool: { ...tool, arguments: JSON.stringify({ scope: 'visible', operation: 'share', series: '销量', label: '甲', format: 'value' }) } };
    const old = { ...ask, text: '甲占比多少？', view: source, target: undefined };
    const current = { ...old, decimalMath: true };
    const previous = { ...answer, text: '1', modelText: '1', trace: share };
    const next = { ...previous, text: '1.01', modelText: '1.01' };
    expect(accepts(old, previous, current, next)).toBe(true);
    expect(accepts(old, next)).toBe(false);
    expect(accepts(current, previous)).toBe(false);
    expect(accepts({ ...old, decimalMath: false }, previous)).toBe(false);
    mockStream({ type: 'trace', trace: share }, { type: 'text', text: previous.text });
    await expect(chat(nextRequest([], old.text, source, { calculate: true }), new AbortController().signal, vi.fn())).rejects.toThrow('计算结果与原图不符');
  });

  it('按提问时的选区复算，结果不产生回放帧或推进图表版本', () => {
    const change = { type: 'select', at: 2, figure: 0, labels: ['周二'] };
    expect(describeStep(answer)).toBe('图表计算');
    expect(accepts(ask, answer, ask, answer)).toBe(true);
    expect(accepts(ask, change, answer)).toBe(true);
    expect(accepts(ask, change, { ...answer, text: '112', modelText: '112' })).toBe(false);
    expect(projectSession({ ...session, events: [ask, change, answer] }).map((frame) => frame.step)).toEqual([0, 2]);
    expect(accepts({ ...ask, target: undefined }, answer)).toBe(true);
    expect(accepts({ ...ask, target: undefined }, { ...answer, text: '286', modelText: '286' })).toBe(false);
  });

  it('拒绝未授权的工具、残留草稿、伪造结果和额外绘图', () => {
    for (const calculate of [undefined, false, 1]) expect(accepts({ ...ask, calculate }, answer)).toBe(false);
    expect(accepts({ ...ask, target: undefined, view: undefined }, answer)).toBe(false);
    expect(accepts(ask, { ...answer, trace: { ...trace, calculate: undefined } })).toBe(false);
    expect(accepts(ask, { ...answer, modelText: draft.text })).toBe(false);
    expect(accepts(ask, { ...answer, text: '175', modelText: '175' })).toBe(false);
    expect(accepts(ask, { ...answer, activate: true })).toBe(false);
    expect(accepts(ask, { ...answer, view, activate: true })).toBe(false);
    expect(accepts(ask, { ...answer, view, activate: true, replace: ask.target })).toBe(false);
  });

  it('旧文字回复可读取，中断后的手动重试单独核对开关', () => {
    const old = { ...ask, calculate: undefined };
    const plain = { ...answer, trace: { model: 'demo', skill: false } };
    expect(accepts(old, plain)).toBe(true);
    const stopped = { ...answer, status: 'stopped', text: '', modelText: '' };
    expect(accepts(ask, stopped, { ...ask, retry: true }, answer)).toBe(true);
    expect(accepts(ask, stopped, { ...old, retry: true }, plain)).toBe(true);
    expect(accepts(ask, stopped, { ...old, retry: true }, answer)).toBe(false);
  });
});

describe('读图计算的流式回复', () => {
  it('允许计算时仍可正常绘图，只有实际调用计算工具才限制为只读', async () => {
    const drawing: ModelTrace = { ...trace, tool: { name: 'draw_chart', arguments: '{"source":"current","mark":"line","scope":"current"}' } };
    expect(accepts(ask, { ...answer, trace: drawing, view, activate: true, replace: ask.target })).toBe(true);
    mockStream({ type: 'trace', trace: drawing }, chart);
    await expect(chat(request, new AbortController().signal, vi.fn())).resolves.toEqual(chart);
  });

  it('先通知宿主清除草稿，再交付一条完整计算结果，不返回图', async () => {
    mockStream(draft, call, result);
    const events: ChatEvent[] = [];
    const reply = await chat(
      request,
      new AbortController().signal,
      (text) => events.push({ type: 'text', text }),
      (trace) => events.push({ type: 'trace', trace }),
    );
    expect(reply).toBeUndefined();
    expect(events).toEqual([draft, call, result]);
  });

  it.each(['{', '{}', JSON.stringify({ ...query, values: [174] }), JSON.stringify({ ...query, series: '销量' }), JSON.stringify({ ...query, scope: 'visible' })])('传输和存档都拒绝与选区结果不符的查询 %s', async (args) => {
    const invalid = { ...trace, tool: { ...tool, arguments: args } };
    expect(accepts(ask, { ...answer, trace: invalid })).toBe(false);
    mockStream({ type: 'trace', trace: invalid }, result);
    const onText = vi.fn();
    await expect(chat(request, new AbortController().signal, onText)).rejects.toThrow(ChatError);
    expect(onText).not.toHaveBeenCalled();
  });

  it('拒绝未开启计算、非完整或重复的结果，以及任意顺序的混合绘图', async () => {
    mockStream(call, result);
    await expect(chat(nextRequest([], ask.text, view), new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    const invalid: ChatEvent[][] = [
      [draft, call],
      [{ type: 'trace', trace: { ...trace, calculate: undefined } }, result],
      [call, { type: 'text', text: '286' }],
      [call, result, result],
      [chart, call, result],
      [call, result, chart],
    ];
    for (const events of invalid) {
      mockStream(...events);
      await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    }
  });

  it('找不到系列时先通知界面清除草稿，再交付失败原因', async () => {
    const unknown = { ...trace, tool: { ...tool, arguments: JSON.stringify({ ...query, series: '未知' }) } };
    mockStream(draft, { type: 'trace', trace: unknown });
    const clear = vi.fn();
    await expect(chat(request, new AbortController().signal, vi.fn(), clear)).rejects.toThrow('无法计算');
    expect(clear).toHaveBeenCalledExactlyOnceWith(unknown);
  });

  it('缺少范围时先清除草稿，保留失败调用和用量，仍拒绝把它存成成功结果', async () => {
    const invalid = { ...trace, tool: { ...tool, arguments: JSON.stringify({ operation: 'sum', series: '订单量' }) }, usage: { input: 32, output: 9, total: 41 } };
    mockStream(draft, { type: 'trace', trace: invalid }, result);
    const events: ChatEvent[] = [];
    await expect(
      chat(
        request,
        new AbortController().signal,
        (text) => events.push({ type: 'text', text }),
        (trace) => events.push({ type: 'trace', trace }),
      ),
    ).rejects.toMatchObject({ message: expect.stringContaining('计算参数无效'), feedback: expect.stringContaining('计算参数无效') });
    expect(events).toEqual([draft, { type: 'trace', trace: invalid }]);
    expect(accepts(ask, { ...answer, status: 'error', text: '', modelText: '', trace: invalid })).toBe(true);
    expect(accepts(ask, { ...answer, trace: invalid })).toBe(false);
  });

  it('收到计算记录时取消，不交付已缓冲的结果', async () => {
    mockStream(call, result);
    const ctl = new AbortController();
    const onText = vi.fn();
    await expect(chat(request, ctl.signal, onText, () => ctl.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(onText).not.toHaveBeenCalled();
  });
});
