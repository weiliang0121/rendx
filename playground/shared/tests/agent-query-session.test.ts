// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { modelMessages, readRequest } from '../../agent/server/intent';
import { runTurn } from '../../agent/server/repair';
import { DATASET_ID, resolveQuery } from '../../agent/src/dataset';
import { isSession, validTrace } from '../../agent/src/session';
import { ChatError, chat, nextRequest } from '../../agent/src/transport';

import type { ChatEvent, ChatRequest, ModelTool, ModelTrace } from '../../agent/src/protocol';
import type { Answer, Question } from '../../agent/src/session';

afterEach(() => vi.unstubAllGlobals());

const query = { datasetId: DATASET_ID, metric: '订单量' };
const top = { ...query, groupBy: '城市', order: 'desc', limit: 2 };
const ask: Question = { type: 'ask', at: 1, text: '全年订单量合计多少单？', dataset: 'schema', skill: false };
const request: ChatRequest = { messages: [{ role: 'user', content: ask.text }], skill: false, dataset: 'schema' };

function record(args: unknown, name: ModelTool['name'] = 'query_dataset'): ModelTrace {
  return { model: 'test', skill: false, dataset: 'schema', tool: { name, arguments: JSON.stringify(args) } };
}

async function generate(trace?: ModelTrace, input = request) {
  const events: ChatEvent[] = [];
  const generate = vi.fn<Parameters<typeof runTurn>[1]['generate']>(async ({ onText }) => {
    onText('草稿');
    if (trace?.tool) return { tool: trace.tool, args: JSON.parse(trace.tool.arguments) };
  });
  await runTurn(input, { signal: new AbortController().signal, model: 'test', generate }, (event) => events.push(event));
  expect(generate).toHaveBeenCalledOnce();
  const { tools, messages } = generate.mock.calls[0][0];
  expect(tools.map((t) => t.function.name)).toEqual(['query_dataset', 'ask_clarification']);
  expect(messages).toHaveLength(2);
  expect(events).not.toContainEqual({ type: 'text', text: '草稿' });
  return events;
}

function stream(events: ChatEvent[], onText = vi.fn(), input = request) {
  vi.stubGlobal('fetch', async () => new Response(events.map((e) => JSON.stringify(e) + '\n').join('')));
  return chat(input, new AbortController().signal, onText);
}

it('只发送当前问题与字段信息，全量对照仅在宿主侧展开合成数据', () => {
  const body = nextRequest([{ role: 'assistant', content: '先前的业务信息' }], ask.text, undefined, { dataset: 'schema', skill: false });
  expect(body).toEqual(request);
  const schema = modelMessages(readRequest(body));
  const full = modelMessages(readRequest({ ...body, dataset: 'full' }));
  expect(schema.slice(1)).toEqual(body.messages);
  expect(full.slice(1)).toEqual(schema.slice(1));
  expect(schema[0].content).toContain(DATASET_ID);
  expect(schema[0].content).toContain('"rowCount":1200');
  expect(schema[0].content).not.toContain('"rows"');
  expect(full[0].content).toContain('"rows"');
  expect(readRequest({ ...body, rows: [['不接受浏览器传入的数据']] })).toEqual(body);
  for (const extra of [{ dataset: 'sales' }, { calculate: true }, { repair: true }, { references: true }, { transform: true }, { view: {} }, { feedback: { question: 'q', reason: 'r' } }, { messages: [...body.messages, ...body.messages] }]) expect(() => readRequest({ ...body, ...extra })).toThrow();
});

it('限定一次工具调用，结果由宿主产生，拒绝模型口算、无效查询和其他工具', async () => {
  const sum = record(query);
  const events = await generate(sum);
  expect(events).toEqual([{ type: 'trace', trace: sum }, { type: 'text', text: '211248单' }, { type: 'done' }]);
  const onText = vi.fn();
  expect(await stream(events, onText)).toBeUndefined();
  expect(onText).toHaveBeenCalledExactlyOnceWith('211248单');
  const clarify = record({ question: '数据只有 2025 年，请重新指定年份。' }, 'ask_clarification');
  const prompt = vi.fn();
  await stream(await generate(clarify), prompt);
  expect(prompt).toHaveBeenCalledExactlyOnceWith('数据只有 2025 年，请重新指定年份。');
  for (const invalid of [undefined, record({}, 'draw_chart'), record({}, 'transform_chart'), record({ ...query, metric: '利润' })]) {
    const result = await generate(invalid);
    expect(result).toMatchObject([{ type: 'trace' }, { type: 'error' }]);
    await expect(stream(result)).rejects.toThrow(ChatError);
  }
});

it('缺记录、模式不符、篡改文字或把表格塞进文本查询时，不向界面交付伪造结果', async () => {
  const events = await generate(record(query));
  const [trace, text, done] = events;
  const chart = (await generate(record(top)))[1];
  const tampered: ChatEvent = { type: 'text', text: '100单' };
  for (const input of [
    [text, done],
    [trace, tampered, done],
    [trace, chart, done],
    [trace, trace, text, done],
    [trace, done],
    [{ type: 'trace' as const, trace: { ...record(query), dataset: 'full' as const } }, text, done],
  ]) {
    const onText = vi.fn();
    await expect(stream(input, onText)).rejects.toThrow(ChatError);
    expect(onText).not.toHaveBeenCalled();
  }
  await expect(stream(events, vi.fn(), { ...request, dataset: undefined })).rejects.toThrow(ChatError);
  await expect(stream([trace, text, text, done])).rejects.toThrow(ChatError);
});

it('新增图形按原查询核对标题、图注、排序与数值，不接受图形以外的附加结果', async () => {
  const [trace, chart, done] = await generate(record(top));
  if (chart.type !== 'chart' || chart.view.source !== 'custom') throw new Error('缺少图形');
  await expect(stream([trace, chart, done])).resolves.toEqual(chart);
  const bad = structuredClone(chart.view);
  bad.chart.series[0].values[0]++;
  await expect(stream([trace, { ...chart, view: bad }, done])).rejects.toThrow(ChatError);
  await expect(stream([trace, { ...chart, caption: '其他' }, done])).rejects.toThrow(ChatError);
  await expect(stream([trace, { type: 'text', text: '1' }, chart, done])).rejects.toThrow(ChatError);
  await expect(stream([trace, chart, { type: 'text', text: '1' }, done])).rejects.toThrow(ChatError);
  await expect(stream([trace, chart])).rejects.toThrow(ChatError);
});

it('恢复成功答案要复算，失败和中断可保留调用记录，重试不能把单轮查询切成全量', () => {
  const answer: Answer = { type: 'answer', at: 2, elapsedMs: 5, status: 'ok', trace: record(query), text: '211248单', modelText: '211248单' };
  const session = (...events: unknown[]) => ({ version: 1, id: 'query', createdAt: 0, updatedAt: 3, initial: { answer: '' }, skill: false, events });
  const result = resolveQuery(top);
  if (!('view' in result)) throw new Error('缺少查询图形');
  const plot = { ...answer, trace: record(top), text: result.caption, modelText: '', view: result.view, activate: true };
  expect(isSession(session(ask, answer, ask, plot))).toBe(true);
  for (const bad of [
    { ...answer, text: '101单' },
    { ...answer, modelText: '0单' },
    { ...answer, trace: record({ ...query, datasetId: 'old' }) },
    { ...answer, trace: { ...answer.trace, dataset: 'full' } },
    { ...answer, trace: { ...answer.trace, tool: undefined } },
    { ...plot, replace: { figure: 0, revision: 0 } },
    { ...plot, modelText: '猜的' },
    { ...plot, trace: record({ ...top, limit: 3 }) },
  ])
    expect(isSession(session(ask, bad))).toBe(false);
  expect(isSession(session({ ...ask, dataset: undefined }, answer))).toBe(false);
  expect(isSession(session({ ...ask, view: result.view }, answer))).toBe(false);
  for (const extra of [{ dataset: 'other' }, { transform: true }, { calculate: true }, { references: true }, { tool: { name: 'draw_chart', arguments: '{}' } }]) expect(validTrace({ ...answer.trace, ...extra })).toBe(false);
  const interrupted = { ...answer, trace: { model: 'test', skill: false }, status: 'stopped', text: '', modelText: '' };
  const failed = { ...interrupted, trace: record({ ...query, metric: '利润' }), status: 'error' };
  for (const stop of [interrupted, failed]) {
    expect(isSession(session(ask, stop, { ...ask, retry: true }, answer))).toBe(true);
    expect(isSession(session(ask, stop, { ...ask, retry: true, dataset: 'full' }))).toBe(false);
  }
});
