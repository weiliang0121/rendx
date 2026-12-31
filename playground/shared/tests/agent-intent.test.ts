// @vitest-environment node

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { ChartActionError, modelMessages, readRequest, resolveChart } from '../../agent/server/intent';
import { MAX_HISTORY, MAX_PROMPT, orderChart, orders } from '../../agent/src/protocol';

import type { View } from '../../agent/src/protocol';

const messages = [{ role: 'user' as const, content: '按渠道拆开' }];
const daily: View = { source: 'daily', chart: orderChart('daily', ['周五', '周六', '周日'], 'line'), selection: ['周日', '周五'] };
const custom: View = {
  source: 'custom',
  chart: {
    mark: 'bar',
    title: '温差',
    unit: '°C',
    labels: ['乙', '甲', '丙'],
    series: [
      { name: '早', values: [-2.5, 0, 3.25] },
      { name: '晚', values: [4, 11, -7] },
    ],
  },
  selection: ['丙', '乙'],
};

describe('读取对话和当前图表', () => {
  it('从本地订单快照恢复图表，保留选区，只转发历史消息的角色与正文', () => {
    const chart = { ...daily.chart, title: '另一张图', series: [{ name: '其他', values: [0, 0, 0] }] };
    const request = readRequest({ messages: [{ ...messages[0], name: '忽略' }], view: { ...daily, chart } });
    expect(request).toEqual({ messages, view: daily });
  });

  it('模型收到有序对话和当前选区中的标签、数值及本地订单上下文', () => {
    const history = [{ role: 'assistant', content: '上次选了甲' }, ...messages];
    const [system, ...conversation] = modelMessages(readRequest({ messages: history, view: custom }));
    expect(system.role).toBe('system');
    const context = JSON.parse(system.content.slice(system.content.indexOf('{')));
    expect(context).toMatchObject({ view: custom, orders });
    expect(conversation).toEqual(history);
    expect(readRequest({ messages })).toEqual({ messages });
  });

  it('默认仅加载 Skill 正文，关闭时保留相同对话、工具约束和数据', () => {
    const skill = readFileSync(new URL('../../../skills/rendx-visualize/SKILL.md', import.meta.url), 'utf8')
      .split(/^---\s*$/m)[2]
      .trim();
    const request = { messages, view: daily };
    const enabled = modelMessages(readRequest(request));
    const baseline = modelMessages(readRequest({ ...request, skill: false }));
    expect(modelMessages(readRequest({ ...request, skill: true }))).toEqual(enabled);
    expect(enabled[0].content).toContain(skill);
    expect(enabled[0].content).not.toContain('name: rendx-visualize');
    expect(enabled[0].content.replace(skill + '\n', '')).toBe(baseline[0].content);
    expect(baseline[0].content).not.toContain('scope=selection');
    expect(baseline[0].content).toContain('draw_chart');
    expect(JSON.parse(baseline[0].content.slice(baseline[0].content.indexOf('{')))).toEqual({ orders, view: daily });
    expect(baseline.slice(1)).toEqual(messages);
  });

  it('初次绘制失败时只携带上轮问题和校验反馈，不将其作为提示指令', () => {
    const feedback = { question: '看选中部分', reason: '没有选区，请先明确范围。' };
    const request = readRequest({ messages, skill: false, feedback: { ...feedback, ignored: '忽略' } });
    expect(request).toEqual({ messages, skill: false, feedback });
    const [system] = modelMessages(request);
    expect(JSON.parse(system.content.slice(system.content.indexOf('{')))).toEqual({ orders, view: null, feedback });
  });

  it.each([
    ['空历史', { messages: [] }],
    ['历史过长', { messages: Array.from({ length: MAX_HISTORY + 1 }, () => messages[0]) }],
    ['消息过长', { messages: [{ role: 'user', content: '字'.repeat(MAX_PROMPT + 1) }] }],
    ['缺少用户输入', { messages: [{ role: 'assistant', content: '好' }] }],
    ['无效角色', { messages: [{ role: 'system', content: '文本' }, ...messages] }],
    ['选区超出当前图', { messages, view: { ...daily, selection: ['周一'] } }],
    ['无效 Skill 开关', { messages, skill: 'false' }],
    ['空反馈', { messages, feedback: null }],
    ['缺少上轮问题', { messages, feedback: { reason: '无效数据' } }],
    ['上轮问题过长', { messages, feedback: { question: '字'.repeat(MAX_PROMPT + 1), reason: '数据无效' } }],
    ['空白反馈原因', { messages, feedback: { question: '画图', reason: ' ' } }],
    ['反馈原因过长', { messages, feedback: { question: '画图', reason: '字'.repeat(301) } }],
  ])('拒绝%s', (_, body) => {
    expect(() => readRequest(body)).toThrow();
  });
});

describe('从绘图动作生成图表', () => {
  it('按选区取数时，模型附带的日期不能扩大选区', () => {
    const operation = { source: 'channel', mark: 'bar', scope: 'selection', days: ['周一', '周五', '周日'] };
    expect(resolveChart(operation, daily).view.chart.labels).toEqual(['周五', '周日']);
    expect(() => resolveChart(operation, { ...daily, selection: [] })).toThrow();
    expect(() => resolveChart(operation, custom)).toThrow('选区标签与订单日期不匹配');
  });

  it.each([
    { selection: ['周六'], labels: ['周六'], app: [71], web: [52] },
    { selection: ['周日', '周五'], labels: ['周五', '周日'], app: [90, 54], web: [21, 55] },
  ])('将选中的 $selection 按原始日期顺序拆成两个渠道', ({ selection, labels, app, web }) => {
    const { view } = resolveChart({ source: 'channel', mark: 'bar', scope: 'selection' }, { ...daily, selection });
    expect(view).toEqual({
      source: 'channel',
      selection: [],
      chart: {
        mark: 'bar',
        title: '分渠道订单',
        unit: '单',
        labels,
        series: [
          { name: 'App', values: app },
          { name: 'Web', values: web },
        ],
      },
    });
  });

  it('只换图形时保留可见范围与选区，明确给出日期时重新读取对应订单', () => {
    const { view } = resolveChart({ source: 'current', mark: 'area', scope: 'current' }, daily);
    expect(view).toEqual({ ...daily, chart: { ...daily.chart, mark: 'area' } });
    const { view: monday } = resolveChart({ source: 'current', mark: 'bar', scope: 'current', days: ['周一'] }, view);
    expect(monday).toMatchObject({ selection: [], chart: { labels: ['周一'], series: [{ name: '订单量', values: [78] }] } });
    const { view: fullWeek } = resolveChart({ source: 'current', mark: 'bar', scope: 'all' }, monday);
    expect(fullWeek.chart.labels).toEqual(orders.map((row) => row.day));
    expect(fullWeek.chart.series[0].values).toEqual(orders.map((row) => row.total));
  });

  it('自定义图的选区保留系列顺序、负数、小数和零值，图注由实际系列生成', () => {
    const caption = '<b>温差</b> · 仅供比较';
    const created = resolveChart({ source: 'custom', scope: 'all', ...custom.chart, caption });
    expect(created).toEqual({ view: { ...custom, selection: [] }, caption: '按 3 个分类对比早、晚。' });
    const { view } = resolveChart({ source: 'current', mark: 'line', scope: 'current' }, custom);
    expect(view).toEqual({ ...custom, chart: { ...custom.chart, mark: 'line' } });
    const focused = resolveChart({ source: 'current', mark: 'area', scope: 'selection' }, view);
    expect(focused.view).toEqual({
      source: 'custom',
      selection: [],
      chart: {
        ...custom.chart,
        mark: 'area',
        labels: ['乙', '丙'],
        series: [
          { name: '早', values: [-2.5, 3.25] },
          { name: '晚', values: [4, -7] },
        ],
      },
    });
  });

  it.each([
    { source: 'daily', mark: 'line' },
    { source: 'daily', scope: 'all' },
    { mark: 'line', scope: 'all' },
    { source: 'daily', mark: 'line', scope: ['selection'] },
    { source: 'daily', mark: 'line', scope: 'selection' },
    { source: 'current', mark: 'bar', scope: 'current' },
    { source: 'daily', mark: 'bar', scope: 'all', days: ['周八'] },
  ])('缺少所需字段、选区或上下文，或枚举值错误时拒绝动作 %#', (args) => {
    expect(() => resolveChart(args)).toThrow(ChartActionError);
  });

  it.each([{ unit: undefined }, { labels: ['乙', '乙', '丙'] }, { series: [] }, { series: [{ name: '早', values: [-2.5, 0] }] }, { series: [{ name: '早', values: [1, null, 3] }] }])('自定义数据不完整时拒绝模型动作及浏览器快照 %#', (fields) => {
    const chart = { ...custom.chart, ...fields };
    expect(() => resolveChart({ source: 'custom', scope: 'all', ...chart })).toThrow(ChartActionError);
    expect(() => readRequest({ messages, view: { ...custom, chart } })).toThrow();
  });
});
