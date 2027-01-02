// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { projectSession } from '../../agent/src/replay';
import { canReplaceView, isSession } from '../../agent/src/session';
import { resolveTransform } from '../../agent/src/transform';
import { ChatError, chat, nextRequest } from '../../agent/src/transport';

import type { ChatEvent, ModelTrace, View } from '../../agent/src/protocol';
import type { Answer, Question, Session } from '../../agent/src/session';

const view: View = { source: 'custom', chart: { title: '入库量', mark: 'bar', unit: '件', labels: ['甲', '乙', '丙'], series: [{ name: '成品', values: [32, 50, 24] }] }, selection: ['丙', '甲'] };
const session: Session = { version: 1, id: 'demo', createdAt: 0, updatedAt: 3, initial: { answer: '', view }, skill: false, events: [] };
const ask: Question = { type: 'ask', at: 1, text: '选区内按原顺序取前两项另画一张图', skill: false, transform: true, view, target: { figure: 0, revision: 0 } };
const request = nextRequest([], ask.text, view, { skill: false, transform: true });
const plan = { scope: 'selection', limit: 2 };
const tool = { name: 'transform_chart' as const, arguments: JSON.stringify(plan) };
const trace: ModelTrace = { model: 'mock', skill: false, transform: true, tool };
const call: ChatEvent = { type: 'trace', trace };
const draft: ChatEvent = { type: 'text', text: '估计第一项是乙' };
const result = resolveTransform(plan, view);
const chart: ChatEvent = { type: 'chart', ...result };
const answer: Answer = { type: 'answer', at: 3, status: 'ok', text: result.caption, modelText: '', trace, elapsedMs: 2, view: result.view, activate: true };

function accepts(...events: unknown[]) {
  return isSession({ ...session, events });
}

function mockStream(...events: ChatEvent[]) {
  const body = [...events, { type: 'done' }].map((event) => JSON.stringify(event) + '\n').join('');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
}

afterEach(() => vi.unstubAllGlobals());

describe('变换结果的会话恢复', () => {
  it('旧档保留按浮点变化率排序的首项，新档与实时回复按精确值排名', async () => {
    const source: View = { ...view, selection: [], chart: { ...view.chart, labels: ['2024-01', '2024-02', '2025-01', '2025-02'], series: [{ name: '成品', values: [500000000, 499999999, 1000000001, 999999999] }] } };
    const ranking = { scope: 'visible', change: 'year', sort: { series: '成品', order: 'desc' }, limit: 1 };
    const ranked = { ...trace, tool: { ...tool, arguments: JSON.stringify(ranking) } };
    const old = { ...ask, text: '同比增幅最高的月份', view: source, target: undefined };
    const current = { ...old, decimalMath: true };
    const { view: output, caption } = resolveTransform(ranking, source);
    expect(output.chart.labels).toEqual(['2025-02']);
    const next = { ...answer, text: caption, view: output, trace: ranked };
    const previous = { ...next, view: { ...output, chart: { ...output.chart, labels: ['2025-01'] } } };
    expect(accepts(old, previous, current, next)).toBe(true);
    expect(accepts(old, next)).toBe(false);
    expect(accepts(current, previous)).toBe(false);
    mockStream({ type: 'trace', trace: ranked }, { type: 'chart', view: previous.view, caption });
    await expect(chat(nextRequest([], old.text, source, { transform: true }), new AbortController().signal, vi.fn())).rejects.toThrow('变换结果与原图不符');
  });

  it('即使新图数据与原图兼容也只允许追加，保留原图版本', () => {
    expect(canReplaceView(view, result.view)).toBe(true);
    expect(accepts(ask, { ...answer, replace: ask.target })).toBe(false);
    expect(accepts(ask, answer, ask, answer)).toBe(true);
    expect(accepts({ ...ask, target: undefined }, answer)).toBe(true);
    const frames = projectSession({ ...session, events: [ask, answer] });
    expect(frames).toMatchObject([
      { step: 0, figure: 0, active: 0, view },
      { step: 2, figure: 1, active: 1, view: { selection: [], chart: { labels: ['甲', '丙'], series: [{ name: '成品', values: [32, 24] }] } } },
    ]);
  });

  it('等待期间改变选区，仍按提问时的选区重算，不切走新焦点', () => {
    const select = { type: 'select', at: 2, figure: 0, labels: ['乙'] };
    const after = resolveTransform(plan, { ...view, selection: select.labels });
    expect(accepts(ask, select, { ...answer, text: after.caption, view: after.view, activate: false })).toBe(false);
    const frames = projectSession({ ...session, events: [ask, select, { ...answer, activate: false }] });
    expect(frames.slice(1)).toMatchObject([
      { step: 2, figure: 0, active: 0, view: { selection: ['乙'] } },
      { step: 3, figure: 1, active: 0, view: result.view },
    ]);
  });

  it('拒绝越权、冲突的开关、无快照、残留草稿或缺图的成功回复', () => {
    for (const patch of [{ transform: false }, { transform: undefined }, { transform: 1 }, { repair: true }, { calculate: true }, { target: undefined, view: undefined }]) expect(accepts({ ...ask, ...patch }, answer)).toBe(false);
    for (const patch of [{ transform: undefined }, { tool: undefined }, { calculate: true }, { repair: { reason: '重试', tool } }, { tool: { name: 'draw_chart', arguments: '{}' } }]) {
      expect(accepts(ask, { ...answer, trace: { ...trace, ...patch } })).toBe(false);
    }
    expect(accepts(ask, { ...answer, modelText: draft.text })).toBe(false);
    expect(accepts(ask, { ...answer, view: undefined, activate: undefined })).toBe(false);
  });

  it('允许中断、错误和手动重试，失败回合不留下新图', () => {
    const stopped: Answer = { type: 'answer', at: 2, status: 'stopped', text: '', modelText: '', trace: { model: 'mock', skill: false }, elapsedMs: 1 };
    const retry = { ...ask, retry: true };
    expect(accepts(ask, stopped, retry, answer)).toBe(true);
    expect(accepts(ask, stopped, { ...retry, transform: false }, answer)).toBe(false);
    expect(accepts(ask, { ...answer, status: 'error' })).toBe(false);
    expect(projectSession({ ...session, events: [ask, stopped] })).toHaveLength(1);
  });
});

describe('变换结果的传输和存档校验', () => {
  it('允许工具前的草稿，收到记录后只交付一张本地复算一致的图', async () => {
    mockStream(draft, call, chart);
    const events: ChatEvent[] = [];
    const reply = await chat(
      request,
      new AbortController().signal,
      (text) => events.push({ type: 'text', text }),
      (trace) => events.push({ type: 'trace', trace }),
    );
    expect(events).toEqual([draft, call]);
    expect(reply).toEqual(chart);
  });

  it('同时拒绝伪造数值、顺序、单位、选区和图注，即使图表结构合法', async () => {
    const { view: output, caption } = result;
    const changed = [
      { ...output, chart: { ...output.chart, series: [{ name: '成品', values: [32, 25] }] } },
      { ...output, chart: { ...output.chart, labels: ['丙', '甲'] } },
      { ...output, chart: { ...output.chart, unit: '箱' } },
      { ...output, selection: ['甲'] },
    ];
    for (const item of [...changed.map((view) => ({ view, caption })), { view: output, caption: '由模型直接填入' }]) {
      expect(accepts(ask, { ...answer, view: item.view, text: item.caption })).toBe(false);
      mockStream(call, { type: 'chart', ...item });
      await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    }
  });

  it.each(['{', '{}', JSON.stringify({ ...plan, scope: 'visible' }), JSON.stringify({ ...plan, values: [32, 24] }), JSON.stringify({ ...plan, labels: ['乙'] })])('不接受无法复算出同一张图的参数 %s', async (args) => {
    const invalid = { ...trace, tool: { ...tool, arguments: args } };
    expect(accepts(ask, { ...answer, trace: invalid })).toBe(false);
    mockStream({ type: 'trace', trace: invalid }, chart);
    await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
  });

  it('拒绝未开启变换、缺失或重复的记录和图表，以及调用后的文字', async () => {
    mockStream(call, chart);
    await expect(chat(nextRequest([], ask.text, view), new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    const invalid: ChatEvent[][] = [[chart], [chart, call], [call], [draft, call], [call, chart, chart], [call, call, chart], [call, draft, chart], [call, chart, draft], [{ type: 'trace', trace: { ...trace, transform: undefined } }, chart]];
    for (const events of invalid) {
      mockStream(...events);
      await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    }
  });

  it('允许单独澄清，不能把澄清和新图合并交付', async () => {
    const text = '要保留哪个系列？';
    const clarify: ModelTrace = { ...trace, tool: { name: 'ask_clarification', arguments: JSON.stringify({ question: text }) } };
    const reply = { ...answer, text, modelText: text, trace: clarify };
    expect(accepts(ask, { ...reply, view: undefined, activate: undefined })).toBe(true);
    expect(accepts(ask, reply)).toBe(false);
    mockStream({ type: 'trace', trace: clarify }, { type: 'text', text });
    const onText = vi.fn();
    await expect(chat(request, new AbortController().signal, onText)).resolves.toBeUndefined();
    expect(onText).toHaveBeenCalledExactlyOnceWith(text);
  });

  it('无法执行的计划保留原参数和服务反馈，失败后可以恢复会话', async () => {
    const invalid = { ...trace, tool: { ...tool, arguments: JSON.stringify({ ...plan, series: ['未知'] }) } };
    const error = { type: 'error' as const, message: '无法变换数据', feedback: '请检查系列名' };
    mockStream({ type: 'trace', trace: invalid }, error);
    const onTrace = vi.fn();
    await expect(chat(request, new AbortController().signal, vi.fn(), onTrace)).rejects.toMatchObject({ message: error.message, feedback: error.feedback });
    expect(onTrace).toHaveBeenCalledExactlyOnceWith(invalid);
    const failed: Answer = { type: 'answer', status: 'error', at: 2, text: '', modelText: '', trace: invalid, error: error.message, feedback: error.feedback, elapsedMs: 1 };
    expect(accepts(ask, failed, { ...ask, retry: true }, answer)).toBe(true);
    expect(projectSession({ ...session, events: [ask, failed] })).toHaveLength(1);
  });
});
