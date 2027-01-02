// @vitest-environment node
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { DeepSeekError, streamDeepSeek } from '../../agent/server/deepseek';
import { agentMiddleware } from '../../agent/server/plugin';
import { HOURLY_VERSION, TEMPERATURE_DAYS } from '../../agent/src/hourly-calendar';
import { HOURLY_INTENTS, HOURLY_PATH, hourlyReply, hourlyRequest, isPatternIntent, requestHourly } from '../../agent/src/hourly-transport';
import { MAX_PROMPT } from '../../agent/src/protocol';

vi.mock(import('../../agent/server/deepseek'), async (original) => ({ ...(await original()), streamDeepSeek: vi.fn() }));

const upstream = vi.mocked(streamDeepSeek);
const context = { day: 'all', intent: 'overview', hour: 14, other: 9 } as const;
const pattern = { day: 'all', intent: 'isolated', hour: 0, mark: 'line' } as const;
const question = '和前一小时对比';
const request = { question, context };
const compare = { plan: { intent: 'compare', hour: 14, other: 13 } };
const model = 'deepseek-test';

afterEach(() => {
  upstream.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('小时箱线图请求和追问', () => {
  it('两个钟点有明确的参照声明时，按原文校正颠倒的主次小时', () => {
    const reversed = { plan: { intent: 'compare', hour: 0, other: 7 } };
    expect(hourlyReply(reversed, context, '以 00:00 为基准，对比 7 点。')).toEqual({ plan: { intent: 'compare', hour: 7, other: 0 } });
    expect(hourlyReply(reversed, context, '比较 0 时和 7 时，以 7 时为参照')).toEqual(reversed);
    expect(hourlyReply(reversed, context, '比较 0 点和 7 点，别以 0 点为参照')).toEqual(reversed);
  });
  it('模式回指不能退回全天，未选时先澄清，明确说全天或指定其他时刻时尊重本轮范围', () => {
    const plan = { intent: 'sustained', mark: 'bar' };
    expect(hourlyReply({ plan }, pattern, '查看这个小时持续偏离的片段')).toEqual({ plan: { ...plan, hour: 0 } });
    expect(hourlyReply({ plan }, { intent: 'outliers', day: 'all' }, '这里有连续偏高吗？')).toHaveProperty('question');
    expect(hourlyReply({ plan }, pattern, '不要只看这里，在全天找持续偏离的时段')).toEqual({ plan });
    expect(hourlyReply({ plan: { ...plan, hour: 5 } }, pattern, '除了这里，5 点有没有持续偏离？')).toEqual({ plan: { ...plan, hour: 5 } });
  });
  it('只接收本轮问题、已知日期和合法选区', () => {
    const selected = { day: TEMPERATURE_DAYS[0], intent: 'explain', hour: 0 };
    expect(hourlyRequest({ context: selected, question: '  解释这里  ' })).toEqual({ context: selected, question: '解释这里' });
    for (const extra of [{ day: '2026-02-31' }, { intent: 'query' }, { hour: '9' }, { hour: 9 }, { other: 24 }, { hour: undefined, other: 2 }, { rows: [] }, { median: 3 }]) {
      expect(() => hourlyRequest({ question, context: { ...context, ...extra } })).toThrow();
    }
    for (const invalid of [null, { ...request, messages: [] }, { ...request, rows: [] }, { context, question: '  ' }, { context, question: 'x'.repeat(MAX_PROMPT + 1) }]) expect(() => hourlyRequest(invalid)).toThrow();
  });

  it('全天极值不继承选区，指定小时支持 0 时，证据沿用当前结论', () => {
    for (const intent of ['median', 'spread', 'outliers']) {
      for (const plan of [{ intent }, { intent, hour: 0 }]) expect(hourlyReply({ plan }, context)).toEqual({ plan });
    }
    for (const intent of ['evidence', 'overview', 'guide']) expect(hourlyReply({ plan: { intent } }, context)).toEqual({ plan: { intent } });
    expect(hourlyReply({ plan: { intent: 'explain' } }, context)).toEqual({ plan: { intent: 'explain', hour: 14 } });
  });

  it('查找模式只用本轮指定的小时和图形，证据与比较仍使用实际焦点', () => {
    const intents = HOURLY_INTENTS.filter(isPatternIntent);
    expect(intents).toEqual(['patterns', 'isolated', 'sustained', 'recurring']);
    for (const intent of intents) {
      for (const plan of [{ intent }, { intent, hour: 23 }, { intent, mark: 'bar' }, { intent, hour: pattern.hour, mark: 'area' }]) {
        expect(hourlyReply({ plan }, pattern)).toStrictEqual({ plan });
      }
      const selected = { ...pattern, intent };
      expect(hourlyRequest({ question, context: selected })).toEqual({ question, context: selected });
    }
    expect(hourlyReply({ plan: { intent: 'evidence' } }, pattern)).toEqual({ plan: { intent: 'evidence' } });
    expect(hourlyReply({ plan: { intent: 'compare', hour: 0, other: 23 } }, pattern, question)).toEqual({ question: expect.stringContaining('0 时没有前一小时') });
  });

  it('只有跨日重复要求多天数据，单日不自动放宽范围', () => {
    const selected = { ...pattern, day: TEMPERATURE_DAYS[0] };
    for (const plan of [{ intent: 'recurring' }, { intent: 'recurring', hour: 0, mark: 'area' }]) {
      expect(hourlyReply({ plan }, selected)).toEqual({ question: expect.stringContaining('至少需要 3 天') });
    }
    for (const intent of ['patterns', 'isolated', 'sustained']) expect(hourlyReply({ plan: { intent } }, selected)).toEqual({ plan: { intent } });
  });

  it('四种模式可限定单一方向，双向或不限方向的追问不沿用上轮限制', () => {
    for (const intent of HOURLY_INTENTS.filter(isPatternIntent)) {
      for (const side of ['high', 'low'] as const) {
        const plan = { intent, side };
        const selected = { ...pattern, ...plan };
        expect(hourlyRequest({ question, context: selected })).toStrictEqual({ question, context: selected });
        expect(hourlyReply({ plan }, pattern)).toStrictEqual({ plan });
        for (const prompt of ['偏高或偏低的都看看', '再找一次偏离']) {
          expect(hourlyReply({ plan: { intent } }, selected, prompt)).toStrictEqual({ plan: { intent } });
        }
      }
    }
  });

  it('请求和计划都拒绝非模式图形、额外参照小时、读数、结论和坐标', () => {
    for (const intent of HOURLY_INTENTS.filter((candidate) => !isPatternIntent(candidate))) {
      expect(() => hourlyRequest({ question, context: { ...pattern, intent } })).toThrow();
      expect(() => hourlyReply({ plan: { intent, mark: 'line' } }, pattern)).toThrow();
      expect(() => hourlyRequest({ question, context: { day: 'all', intent, side: 'high' } })).toThrow();
      expect(() => hourlyReply({ plan: { intent, side: 'low' } }, pattern)).toThrow();
    }
    for (const extra of [{ intent: 'redraw' }, { mark: 'pie' }, { mark: null }, { mark: ['bar'] }, { side: 'both' }, { side: null }, { side: ['high'] }, { other: 3 }, { value: 8 }, { text: '结论' }, { y: 9 }, { rows: [] }]) {
      expect(() => hourlyRequest({ question, context: { ...pattern, ...extra } })).toThrow();
      expect(() => hourlyReply({ plan: { intent: 'patterns', hour: 0, mark: 'bar', ...extra } }, pattern)).toThrow();
    }
  });

  it('前一小时按主小时计算，保留指定对比方向，不跨午夜或猜测缺失选区', () => {
    expect(hourlyReply({ plan: { intent: 'compare' } }, context)).toEqual(compare);
    expect(hourlyReply({ plan: { intent: 'compare', other: 0 } }, context)).toEqual({ plan: { intent: 'compare', hour: 14, other: 0 } });
    expect(hourlyReply({ plan: { intent: 'compare', hour: 1 } }, context)).toEqual({ plan: { intent: 'compare', hour: 1, other: 0 } });
    expect(hourlyReply({ plan: { intent: 'compare', hour: 0 } }, context)).toMatchObject({ question: expect.stringContaining('0 时') });
    for (const intent of ['compare', 'explain', 'evidence']) expect(hourlyReply({ plan: { intent } }, { day: 'all', intent: 'outliers' })).toHaveProperty('question');
  });

  it('相对比较由宿主算参照小时，明确指定的两个小时仍可横跨日界', () => {
    const wrong = { plan: { intent: 'compare', hour: 0, other: 23 } };
    const selected = { intent: 'explain', hour: 0, day: 'all' } as const;
    for (const prompt of ['再和前一个小时比呢？', '相较上个小时呢', '0 点跟前一小时比', 'compare with the previous hour']) {
      expect(hourlyReply(wrong, selected, prompt)).toEqual({ question: expect.stringContaining('0 时没有前一小时') });
    }
    expect(hourlyReply(wrong, selected, '0 点和 23 点哪个更高？')).toEqual(wrong);
    expect(hourlyReply(wrong, context, '跟上一小时比呢？')).toEqual(compare);
    expect(hourlyReply({ plan: { intent: 'compare', hour: 9, other: 23 } }, context, '九点和前一个小时相比呢？')).toEqual({ plan: { intent: 'compare', hour: 9, other: 8 } });
    expect(hourlyReply(wrong, selected, '比较 0 时、23 时和前一小时')).toHaveProperty('question');
  });

  it('拒绝夹带数据、任意筛选、错误小时、重复目标和混合回复', () => {
    for (const plan of [{ intent: 'query' }, { intent: 'guide', hour: 12 }, { intent: 'evidence', hour: 0 }, { intent: 'median', other: 9 }, { intent: 'compare', other: 14 }, { intent: 'compare', hour: 9, other: 9 }, { intent: 'spread', value: 9 }, { intent: 'explain', x: 3 }, { intent: 'overview', filter: 'all' }, ...[-1, 24, null, 2.5, '2', NaN].map((hour) => ({ intent: 'explain', hour }))]) {
      expect(() => hourlyReply({ plan }, context)).toThrow();
    }
    for (const invalid of [null, { ...compare, question }, { ...compare, answer: '错' }, { question: '  ' }, { question: '第一行\n第二行' }]) expect(() => hourlyReply(invalid, context)).toThrow();
  });

  it('请求前校验，返回后再次校验，忽略已取消的回复', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ...compare, model }))
      .mockResolvedValueOnce(Response.json({ plan: { intent: 'median', value: 8 } }))
      .mockResolvedValueOnce(Response.json({ message: '未配置' }, { status: 503 }))
      .mockResolvedValueOnce(Response.json(compare));
    vi.stubGlobal('fetch', send);
    const controller = new AbortController();
    const { signal } = controller;
    await expect(requestHourly(' ', context, signal)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
    await expect(requestHourly(question, context, signal)).resolves.toEqual(compare);
    expect(send).toHaveBeenCalledWith(HOURLY_PATH, expect.objectContaining({ method: 'POST', signal, body: JSON.stringify(request) }));
    await expect(requestHourly(question, context, signal)).rejects.toThrow();
    await expect(requestHourly(question, context, signal)).rejects.toThrow('未配置');
    const pending = requestHourly(question, context, signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

// 直接把请求送到本机中间件，既不监听端口也不连接模型。
async function post(body: unknown, path = HOURLY_PATH) {
  vi.stubEnv('DEEPSEEK_API_KEY', 'mock');
  vi.stubEnv('DEEPSEEK_MODEL', model);
  vi.stubEnv('RENDX_DEEPSEEK_ENV_FILE', undefined);
  const req = new IncomingMessage(new Socket());
  Object.defineProperty(req.socket, 'remoteAddress', { value: '127.0.0.1' });
  req.url = path;
  req.method = 'POST';
  req.headers = { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json' };
  req.push(Buffer.from(JSON.stringify(body)));
  req.push(null);
  const res = new ServerResponse(req);
  const end = vi.spyOn(res, 'end');
  await agentMiddleware('/mock-rendx-root')(req, res);
  return { status: res.statusCode, body: JSON.parse(String(end.mock.calls[0][0])) };
}

function action(args: unknown) {
  return { tool: { name: 'read_hourly' as const, arguments: JSON.stringify(args) }, args };
}

describe('本机小时箱线图服务', () => {
  it('只暴露一个工具，给模型的数据仅有版本、日期范围、当前选区和本轮问题', async () => {
    const usage = { input: 10, output: 2, total: 12 };
    upstream.mockImplementationOnce(async ({ onText, onUsage }) => {
      onText('不可展示的猜测');
      onUsage?.(usage);
      return action({ intent: 'compare' });
    });
    expect(await post(request)).toEqual({ status: 200, body: { ...compare, model, usage } });
    const { messages, tools } = upstream.mock.calls[0][0];
    expect(tools).toEqual([{ type: 'function', function: expect.objectContaining({ name: 'read_hourly', parameters: expect.objectContaining({ additionalProperties: false }) }) }]);
    expect(messages).toEqual([
      { role: 'system', content: expect.stringContaining('四分位距') },
      { role: 'user', content: question },
    ]);
    expect(JSON.parse(messages[0].content.split('\n').at(-1)!)).toEqual({ version: HOURLY_VERSION, start: TEMPERATURE_DAYS[0], end: TEMPERATURE_DAYS.at(-1), context });
  });

  it('挂载后的短路径同样生效，归因、筛选和不明目标只能返回宿主澄清文案', async () => {
    for (const intent of ['cause', 'scope', 'need_hour', 'need_pair']) {
      upstream.mockResolvedValueOnce(action({ intent }));
      expect(await post(request, '/hourly')).toEqual({ status: 200, body: { model, question: expect.any(String) } });
    }
    upstream.mockResolvedValueOnce(action({ intent: 'cause', question: '模型猜测' }));
    expect((await post(request)).status).toBe(422);
  });

  it('换图用页面已显示的模式和小时，不向模型提供观测或计算结果', async () => {
    const prompt = '换成柱状图';
    upstream.mockResolvedValueOnce(action({ intent: 'redraw', mark: 'bar' }));
    const { body, status } = await post({ context: pattern, question: prompt });
    expect(status).toBe(200);
    expect(body).toEqual({ model, plan: { intent: 'isolated', hour: 0, mark: 'bar' } });
    expect(hourlyReply(body, pattern)).toEqual({ plan: body.plan });
    const { messages, tools } = upstream.mock.calls[0][0];
    expect(messages).toHaveLength(2);
    expect(JSON.parse(messages[0].content.split('\n').at(-1)!)).toEqual({ version: HOURLY_VERSION, start: TEMPERATURE_DAYS[0], end: TEMPERATURE_DAYS.at(-1), context: pattern });
    expect(messages[1]).toEqual({ role: 'user', content: prompt });
    const properties = { intent: { enum: expect.arrayContaining(['patterns', 'isolated', 'sustained', 'recurring', 'redraw']) }, mark: { enum: ['line', 'bar', 'area'] }, side: { enum: ['high', 'low'] } };
    expect(tools).toMatchObject([{ function: { name: 'read_hourly', parameters: { properties } } }]);
  });

  it('换图保留明确指定的偏低方向，模型不得替换或为其他意图指定方向', async () => {
    const plan = { intent: 'sustained', side: 'low' };
    upstream.mockResolvedValueOnce(action(plan));
    expect(await post({ question: '只看持续偏低', context })).toEqual({ status: 200, body: { model, plan } });
    const selected = { ...pattern, ...plan };
    upstream.mockResolvedValueOnce(action({ intent: 'redraw', mark: 'bar' }));
    expect(await post({ question: '换柱状图', context: selected })).toEqual({ status: 200, body: { model, plan: { ...plan, hour: 0, mark: 'bar' } } });
    for (const args of [{ intent: 'redraw', mark: 'bar' }, { intent: 'cause' }, { intent: 'evidence' }]) {
      upstream.mockResolvedValueOnce(action({ ...args, side: 'high' }));
      expect((await post({ question: '换柱状图', context: selected })).status).toBe(422);
    }
  });

  it('没有模式图可换时先澄清，换图工具不能改小时或附加模型结论', async () => {
    for (const selected of [context, { ...pattern, mark: undefined }, { ...pattern, hour: undefined }]) {
      upstream.mockResolvedValueOnce(action({ intent: 'redraw', mark: 'area' }));
      expect(await post({ question: '换成面积图', context: selected })).toEqual({ status: 200, body: { model, question: expect.stringContaining('模式') } });
    }
    for (const extra of [{}, { mark: null }, { mark: 'pie' }, { mark: 'bar', hour: 1 }, { mark: 'bar', other: 3 }, { mark: 'area', text: '猜测' }]) {
      upstream.mockResolvedValueOnce(action({ intent: 'redraw', ...extra }));
      expect((await post({ question: '换成柱状图', context: pattern })).status).toBe(422);
    }
  });

  it('意外请求在调用前拒绝，模型参数越界、无工具和服务中断分别报告', async () => {
    expect((await post({ ...request, rows: [] })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
    upstream
      .mockResolvedValueOnce(action({ intent: 'spread', hour: 24 }))
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new DeepSeekError('服务不可用'));
    expect((await post(request)).status).toBe(422);
    expect((await post(request)).status).toBe(422);
    expect(await post(request)).toMatchObject({ status: 502, body: { message: '服务不可用' } });
  });
});
