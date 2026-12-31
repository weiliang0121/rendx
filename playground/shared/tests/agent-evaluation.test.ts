// @vitest-environment node

import { expect, it } from 'vitest';

import { checkTable, matchesRequest, plan, summarize } from '../../../bench/agent-visualization/evaluate';
import { orderChart, orders } from '../../agent/src/protocol';

import type { ChatRequest } from '../../agent/src/protocol';

it('默认不调用模型，只有显式 --live 才启用。每对交换顺序，限定本机和次数', () => {
  expect(plan([])).toMatchObject({ live: false, maxRequests: 4, pairs: [[false, true]] });
  expect(plan(['--live', '--repeat', '2', '--url', 'http://127.0.0.1:5500/agent/'])).toMatchObject({
    live: true,
    maxRequests: 8,
    pairs: [
      [false, true],
      [true, false],
    ],
  });
  for (const repeat of ['0', '1.5', '6', 'NaN']) expect(() => plan(['--repeat', repeat])).toThrow();
  for (const url of ['http://localhost.example/agent/', 'http://localhost@host/agent/', 'http://localhost:5174/agent/?token=x']) expect(() => plan(['--url', url])).toThrow();
});

it('发送前核对选区、问题和实验分组，拦截意外请求', () => {
  const view = {
    source: 'daily' as const,
    chart: orderChart(
      'daily',
      orders.map(({ day }) => day),
      'area',
    ),
    selection: ['周三', '周四', '周五'],
  };
  const request: ChatRequest = { view, messages: [{ role: 'user', content: '这几天按渠道拆开看' }], skill: false };
  const diagram = {
    source: 'diagram' as const,
    diagram: {
      title: '出库',
      kind: 'flowchart' as const,
      nodes: [
        { id: 'A', label: '打包' },
        { id: 'B', label: '发货' },
      ],
      edges: [{ from: 'A', to: 'B' }],
    },
  };
  expect(matchesRequest(request, 1, false)).toBe(true);
  expect(matchesRequest({ ...request, repair: true }, 1, false)).toBe(false);
  expect(matchesRequest({ ...request, view: diagram }, 1, false)).toBe(false);
  expect(matchesRequest(request, 1, true)).toBe(false);
  expect(matchesRequest({ ...request, skill: undefined }, 1, false)).toBe(false);
  expect(matchesRequest({ ...request, view: { ...view, selection: ['周四'] } }, 1, false)).toBe(false);
  expect(matchesRequest(request, 2, false)).toBe(false);
  request.messages.push({ role: 'user', content: '把范围恢复到整周，保持渠道对比' });
  expect(matchesRequest(request, 2, false)).toBe(true);
  expect(matchesRequest({ ...request, view: diagram }, 2, false)).toBe(false);
  expect(matchesRequest(request, 3, false)).toBe(false);
});

it('按表头找渠道，按日期核对每个数。全周、三天、缺列、等总量错拆不能混淆', () => {
  const header = ['分类', 'Web', 'App'];
  const week = orders.map(({ day, Web, App }) => [day, String(Web), String(App)]);
  const selected = week.slice(2, 5);
  expect(checkTable([header, ...selected], 1)).toBeNull();
  expect(checkTable([header, ...week], 2)).toBeNull();
  expect(checkTable([header, ...week], 1)).toBe('days');
  expect(checkTable([header, ...selected], 2)).toBe('days');
  expect(checkTable([header, selected[0], selected[0], selected[2]], 1)).toBe('days');
  expect(checkTable([['分类', '订单量'], ...selected], 1)).toBe('channels');
  expect(checkTable([header, ['周三', '47', '49'], ...selected.slice(1)], 1)).toBe('values');
  expect(checkTable([], 1)).toBe('no-chart');
});

it('只统计正确可见图的时延，失败轮次也计费，缺少用量不记作零，超时不算整链成功', () => {
  const usage = { input: 17, output: 3, total: 20 };
  const success = { turn: 1, failure: null, usage, visibleMs: 700 };
  const samples: Parameters<typeof summarize>[0] = [
    { pair: 1, skill: false, turns: [{ turn: 1, failure: 'timeout', usage: null, visibleMs: null }] },
    { pair: 1, skill: true, turns: [success, { ...success, turn: 2, visibleMs: 800 }] },
    {
      pair: 2,
      skill: true,
      turns: [
        { ...success, failure: 'days', visibleMs: 80 },
        { ...success, turn: 2, usage: null, visibleMs: 900 },
      ],
    },
  ];
  expect(summarize(samples, true)).toMatchObject({ chains: 2, passedChains: 1, attemptedTurns: 4, passedTurns: 3, p50ValidChartMs: 800, usageReports: 3, tokens: { input: 51, output: 9, total: 60 } });
  expect(summarize(samples, false)).toMatchObject({ chains: 1, passedChains: 0, p50ValidChartMs: null, usageReports: 0, tokens: null });
});
