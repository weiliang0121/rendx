// @vitest-environment node

import { afterEach, describe, expect, it, vi } from 'vitest';

import { suggestAnalysis } from '../../agent/server/analysis';
import { suggestBinding } from '../../agent/server/binding';
import { suggestComposition } from '../../agent/server/composition';
import { DeepSeekError, ModelOutputError, streamDeepSeek } from '../../agent/server/deepseek';
import { suggestHourly } from '../../agent/server/hourly';
import { suggestRelation } from '../../agent/server/relation';
import { ChartActionError } from '../../agent/src/protocol';

vi.mock(import('../../agent/server/deepseek'), async (original) => ({ ...(await original()), streamDeepSeek: vi.fn() }));

const upstream = vi.mocked(streamDeepSeek);
const config = { model: 'deepseek-test', apiKey: 'mock-token' };
const usage = { input: 12, output: 7, total: 19 };
const question = '如何比较？';
const schema = { fields: ['线上', '到店'], count: 5 };
const binding = {
  schema: {
    datasetId: 'weekly',
    version: 'v1',
    fields: [
      { id: 'week', type: 'time', name: '周次' },
      { id: 'units', type: 'number', name: '件数' },
    ],
  },
  question,
} as const;
const requests = {
  analysis: (signal: AbortSignal) => suggestAnalysis({ schema: { ...schema, composition: true }, question, context: { reading: 'gain', focus: 0, start: 0, end: 4 } }, config, signal),
  composition: (signal: AbortSignal) => suggestComposition({ schema, question, context: { from: 0, to: 4, reading: 'gain', focus: 0 } }, config, signal),
  relation: (signal: AbortSignal) => suggestRelation({ schema: { fields: schema.fields.map((name, i) => ({ name, id: 'f' + (i + 1), type: 'number' })) }, question, context: { x: 'f1', y: 'f2', reading: 'overall' } }, config, signal),
  hourly: (signal: AbortSignal) => suggestHourly({ question, context: { day: 'all', intent: 'overview' } }, config, signal),
  binding: (signal: AbortSignal) => suggestBinding(binding, config, signal),
};

afterEach(() => {
  upstream.mockReset();
});

describe('专项模型调用', () => {
  it('已取消的请求不启动模型调用', async () => {
    expect(await requests.analysis(AbortSignal.abort())).toMatchObject({ status: 504, usage: undefined });
    expect(upstream).not.toHaveBeenCalled();
  });

  it('其他专项的工具即使返回相同参数也不能代替本轮声明的工具', async () => {
    const args = { reading: 'gain' };
    upstream.mockImplementationOnce(async ({ onUsage }) => {
      onUsage?.(usage);
      return { tool: { name: 'read_composition', arguments: JSON.stringify(args) }, args };
    });
    expect(await requests.analysis(new AbortController().signal)).toStrictEqual({ status: 422, message: '模型返回的绘图操作无效，请重试。', model: config.model, usage });
  });

  it.each(Object.entries(requests))('%s 取消后丢弃迟到的回复，保留已收到的用量', async (name, suggest) => {
    const controller = new AbortController();
    upstream.mockImplementationOnce(async ({ onUsage, tools }) => {
      onUsage?.(usage);
      controller.abort();
      return { tool: { name: tools[0].function.name, arguments: '{}' }, args: {} };
    });
    const message = name === 'binding' ? '字段选择超时，请重试。' : '读图请求超时，请重试。';
    expect(await suggest(controller.signal)).toStrictEqual({ status: 504, message, model: config.model, usage });
    expect(upstream.mock.calls[0][0].signal).toBe(controller.signal);
  });

  it.each([
    [new ModelOutputError('multiple-tools'), 422, '模型一次返回了多个绘图操作，请拆成两步再试。'],
    [new DeepSeekError('模型暂不可用'), 502, '模型暂不可用'],
    [new Error(config.apiKey), 422, '无法理解这个读图问题，请换个问法。'],
  ] as const)('区分模型输出、上游故障和内部错误 %#', async (error, status, message) => {
    upstream.mockRejectedValueOnce(error);
    expect(await requests.analysis(new AbortController().signal)).toStrictEqual({ status, message, model: config.model, usage: undefined });
  });

  it.each(['binding', 'visual', 'insight', 'brief', 'presentation'] as const)('%s 仅在多图和按需回答中透传操作错误', async (mode) => {
    const error = new ChartActionError('请指定两个同单位指标。');
    upstream.mockRejectedValueOnce(error);
    const message = mode === 'brief' || mode === 'presentation' ? error.message : '无法完成字段绑定，请重新指定图形和已有字段。';
    expect(await suggestBinding(binding, config, new AbortController().signal, mode)).toStrictEqual({ status: 422, message, model: config.model, usage: undefined });
  });
});
