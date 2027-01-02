// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { calculationAnswer } from '../../agent/src/calculation';
import { orderChart } from '../../agent/src/protocol';
import { encodeReferences } from '../../agent/src/references';
import { projectSession } from '../../agent/src/replay';
import { canReplaceView, isSession } from '../../agent/src/session';
import { resolveTransform } from '../../agent/src/transform';
import { ChatError, chat, nextRequest } from '../../agent/src/transport';

import type { ChatEvent, ModelTrace, View } from '../../agent/src/protocol';
import type { Answer, Question } from '../../agent/src/session';

const view: View = { source: 'custom', chart: { title: '入库量', mark: 'bar', unit: '件', labels: ['甲', '乙', '丙'], series: [{ name: '成品', values: [32, 50, 24] }] }, selection: ['丙', '甲'] };
const query = { scope: 'selection', operation: 'difference', series: '成品', from: '甲', to: '丙', format: 'value' };
const plan = { scope: 'selection', series: ['成品'], limit: 2 };
const calculation = encodeReferences('calculate_chart', query, view);
const transform = encodeReferences('transform_chart', plan, view);
const result = resolveTransform(transform, view, true);

function question(source: View, mode: 'calculate' | 'transform', references?: boolean): Question {
  const text = mode === 'calculate' ? '选区内差值是多少？只要数字。' : '将选区前两项另画一张图。';
  return { type: 'ask', at: 1, text, skill: false, [mode]: true, view: source, target: { figure: 0, revision: 0 }, ...(references === undefined ? {} : { references }) };
}

function reply(args: unknown, output: string | typeof result, references = true): Answer {
  const text = typeof output === 'string' ? output : output.caption;
  const argsText = JSON.stringify(args);
  const trace: ModelTrace = { model: 'mock', skill: false, ...(references ? { references: true } : {}) };
  const answer: Answer = { type: 'answer', at: 3, status: 'ok', text, modelText: '', trace, elapsedMs: 2 };
  if (typeof output === 'string') {
    trace.calculate = true;
    trace.tool = { name: 'calculate_chart', arguments: argsText };
    return { ...answer, modelText: text };
  }
  trace.transform = true;
  trace.tool = { name: 'transform_chart', arguments: argsText };
  return { ...answer, view: output.view, activate: true };
}

function session(ask: Question, ...events: unknown[]) {
  return { version: 1, id: 'demo', createdAt: 0, updatedAt: 3, initial: { answer: '', view: ask.view }, skill: false, events: [ask, ...events] };
}

function stream(ask: Question, answer: Answer, onText = vi.fn(), onTrace = vi.fn()) {
  const { skill, calculate, transform, references } = ask;
  const request = nextRequest([], ask.text, ask.view, { skill, calculate, transform, references });
  const events: ChatEvent[] = [{ type: 'trace', trace: answer.trace }];
  if (answer.status === 'error') events.push({ type: 'error', message: answer.error!, feedback: answer.feedback, code: 'invalid-reference' });
  else if (answer.view) events.push({ type: 'chart', view: answer.view, caption: answer.text });
  else events.push({ type: 'text', text: answer.text });
  events.push({ type: 'done' });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(events.map((event) => JSON.stringify(event) + '\n').join(''))));
  return chat(request, new AbortController().signal, onText, onTrace);
}

async function rejects(ask: Question, answer: Answer) {
  const onText = vi.fn();
  await expect(stream(ask, answer, onText)).rejects.toThrow(ChatError);
  expect(onText).not.toHaveBeenCalled();
  const archive = session(ask, answer);
  expect(isSession(archive)).toBe(false);
  expect(() => projectSession(archive)).toThrow();
}

afterEach(() => vi.unstubAllGlobals());

describe('数据 ID 的流式回复与会话恢复', () => {
  it('同一数据更改标题和图形后仍可复算，选区按提问时快照读取，计算不新增帧', async () => {
    const styled: View = { ...view, chart: { ...view.chart, title: '本月入库量', mark: 'line' } };
    const ask = question(styled, 'calculate', true);
    const answer = reply(calculation, '-8');
    expect(calculationAnswer(answer.trace.tool!, styled, true)).toBe('-8');
    const text = vi.fn();
    const trace = vi.fn();
    await expect(stream(ask, answer, text, trace)).resolves.toBeUndefined();
    expect(text).toHaveBeenCalledExactlyOnceWith('-8');
    expect(trace).toHaveBeenCalledExactlyOnceWith(answer.trace);
    const archive = session(ask, { type: 'select', at: 2, figure: 0, labels: ['乙'] }, answer);
    expect(isSession(archive)).toBe(true);
    expect(projectSession(archive)).toMatchObject([
      { step: 0, figure: 0, view: styled },
      { step: 2, figure: 0, view: { selection: ['乙'] } },
    ]);
  });

  it('变换只追加派生图，兼容原图的数据也不能覆盖或推进原图版本', async () => {
    const ask = question(view, 'transform', true);
    const answer = reply(transform, result);
    expect(canReplaceView(view, result.view)).toBe(true);
    await expect(stream(ask, answer)).resolves.toEqual({ type: 'chart', ...result });
    expect(isSession(session(ask, { ...answer, replace: ask.target }))).toBe(false);
    expect(projectSession(session(ask, answer, ask, answer))).toMatchObject([
      { figure: 0, active: 0, view },
      { figure: 1, active: 1, view: { selection: [], chart: { labels: ['甲', '丙'], series: [{ name: '成品', values: [32, 24] }] } } },
      { figure: 2, active: 2, view: result.view },
    ]);
  });

  it('旧会话保留按名称调用的协议，每轮请求和记录必须使用相同开关', async () => {
    for (const mode of ['calculate', 'transform'] as const) {
      const legacy = mode === 'calculate' ? reply(query, '-8', false) : reply(plan, result, false);
      const current = mode === 'calculate' ? reply(calculation, '-8') : reply(transform, result);
      const enabled = question(view, mode, true);
      const old = question(view, mode);
      expect(isSession(session(old, legacy, enabled, current))).toBe(true);
      expect(projectSession(session(old, legacy))).toHaveLength(mode === 'calculate' ? 1 : 2);
      await expect(stream(old, legacy)).resolves.toEqual(mode === 'calculate' ? undefined : { type: 'chart', ...result });
      await rejects(enabled, legacy);
      await rejects(old, current);
      await rejects(question(view, mode, false), current);
      await rejects(enabled, { ...legacy, trace: { ...legacy.trace, references: true } });
      await rejects(old, { ...current, trace: { ...current.trace, references: undefined } });
    }
  });

  it('开启 ID 后不能省略调用记录，用普通文字冒充已核对的结果', async () => {
    const ask = question(view, 'calculate', true);
    const request = nextRequest([], ask.text, view, { calculate: true, references: true });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"type":"text","text":"-8"}\n{"type":"done"}\n')));
    await expect(chat(request, new AbortController().signal, vi.fn())).rejects.toThrow(ChatError);
    expect(isSession(session(ask, { ...reply(calculation, '-8'), trace: { model: 'mock', skill: false } }))).toBe(false);
  });

  it('核对主副图的数据集，即使系列 ID 和计算结果均属于正确面板', async () => {
    const linked: View = { source: 'daily', chart: orderChart('daily', ['周一', '周二', '周三'], 'line'), selection: ['周三', '周一'], detail: { type: 'linked', focus: 'main' } };
    const ask = question(linked, 'calculate', true);
    const sum = { scope: 'selection', operation: 'sum', format: 'value' };
    const main = encodeReferences('calculate_chart', { ...sum, panel: 'main', series: '订单量' }, linked);
    const related = encodeReferences('calculate_chart', { ...sum, panel: 'related', series: 'App' }, linked);
    const answer = reply(related, '90');
    expect(isSession(session(ask, answer))).toBe(true);
    await expect(stream(ask, answer)).resolves.toBeUndefined();
    await rejects(ask, reply({ ...related, datasetId: main.datasetId }, '90'));
    await rejects(ask, reply({ ...main, datasetId: related.datasetId }, '174'));
    await rejects(question({ ...linked, detail: undefined }, 'calculate', true), answer);
  });

  it('选区外数值变化也使数据集过期，空选区不能退回整图', async () => {
    const changed: View = { ...view, chart: { ...view.chart, series: [{ name: '成品', values: [32, 51, 24] }] } };
    for (const source of [changed, { ...view, selection: [] }]) {
      await rejects(question(source, 'calculate', true), reply(calculation, '-8'));
      await rejects(question(source, 'transform', true), reply(transform, result));
    }
  });

  it('改写调用后即使参数仍然有效，也不能交付原来的结果', async () => {
    await rejects(question(view, 'calculate', true), reply({ ...calculation, from: calculation.to, to: calculation.from }, '-8'));
    await rejects(question(view, 'transform', true), reply({ ...transform, limit: 1 }, result));
    await rejects(question(view, 'transform', true), reply({ ...transform, replace: { figure: 0, revision: 0 } }, result));
  });

  it('引用失败时保留原始工具调用和原图，允许手动重试', async () => {
    const ask = question(view, 'transform', true);
    const invalid = reply({ ...transform, datasetId: 'D000000000000000' }, result);
    const failed: Answer = { type: 'answer', status: 'error', at: 2, text: '', modelText: '', trace: invalid.trace, error: '数据集已过期', feedback: '请重新选择', elapsedMs: 1 };
    const onTrace = vi.fn();
    await expect(stream(ask, failed, vi.fn(), onTrace)).rejects.toMatchObject({ message: failed.error, feedback: failed.feedback });
    expect(onTrace).toHaveBeenCalledExactlyOnceWith(invalid.trace);
    expect(projectSession(session(ask, failed))).toMatchObject([{ step: 0, figure: 0, active: 0, view }]);
    expect(isSession(session(ask, failed, { ...ask, retry: true }, reply(transform, result)))).toBe(true);
    expect(isSession(session(ask, { ...failed, view: result.view, activate: true }))).toBe(false);
  });
});
