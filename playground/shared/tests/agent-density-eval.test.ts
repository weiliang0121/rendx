// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import offline from '../../../bench/agent-visualization/baselines/offline-v1.json';
import { evaluateDensity } from '../../../bench/agent-visualization/density';
import * as chart from '../../agent/src/chart';
import * as density from '../../agent/src/density';
import * as host from '../../agent/src/presentation';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('一份计划复用三种详略和两种宽度，离线核对 12 题的实际主图标注及局部图', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const plan = await evaluateDensity(['--live', '--repeat', '2', '--plan']);
  expect(plan).toMatchObject({ suite: 'density', version: 1, hash: offline.suites.density.hash, maxRequests: 24 });
  expect(new Set(plan.cases).size).toBe(12);
  expect(plan).not.toHaveProperty('attempted');
  const compact = { mode: 'compact', checked: 12, labels: 0, steps: 0, lenses: 0, tooFew: 8, tooMany: 0 };
  const adaptive = { mode: 'adaptive', checked: 12, labels: 14, steps: 14, tooFew: 0, tooMany: 0 };
  const expanded = { mode: 'expanded', checked: 12, labels: 18, steps: 14, lenses: 2, tooFew: 0 };
  expect(await evaluateDensity([])).toMatchObject({
    maxRequests: 0,
    attempted: 12,
    passed: 12,
    misses: [],
    tokens: null,
    byMode: [
      { ...compact, width: 760 },
      { ...adaptive, width: 760, lenses: 0 },
      { ...expanded, width: 760, tooMany: 3 },
      { ...compact, width: 320 },
      { ...adaptive, width: 320, lenses: 2 },
      { ...expanded, width: 320, tooMany: 2 },
    ],
  });
  await expect(evaluateDensity(['--live', '--url', 'https://example.org/agent/'])).rejects.toThrow();
  await expect(evaluateDensity(['--live', '--repeat', '6'])).rejects.toThrow();
  expect(fetch).not.toHaveBeenCalled();
});

it('即使决策正确，SVG 中端点偏移、标签缺失、持平误计为上升或高于仍判错', async () => {
  const render = chart.renderAgentChartSVG;
  vi.spyOn(chart, 'renderAgentChartSVG').mockImplementation((...args) => {
    const svg = render(...args);
    if (args[3]?.width !== 320) return svg;
    return svg.replace('data-annotation-anchor="context" cx="', 'data-annotation-anchor="context" cx="-').replace('data-annotation-label="reference"', '').replace('data-direction="equal"', 'data-direction="up"').replace('data-chart-higher="6"', 'data-chart-higher="7"');
  });
  const report = await evaluateDensity([]);
  expect(report).toMatchObject({ passed: 3 });
  if (!('misses' in report)) throw new Error('缺少离线报告');
  expect(report.misses).toEqual(
    expect.arrayContaining([
      { round: 1, id: 'turn', failure: 'compact-320-anchors' },
      { round: 1, id: 'gap', failure: 'adaptive-320-labels' },
      { round: 1, id: 'fallback', failure: 'adaptive-320-steps' },
      { round: 1, id: 'higher', failure: 'compact-320-higher' },
    ]),
  );
});

it('按原表检查焦点和副图，局部图必须平移全表选定的相邻两点', async () => {
  const resolve = host.resolvePresentation;
  vi.spyOn(host, 'resolvePresentation').mockImplementation((...args) => {
    const result = resolve(...args);
    if (result.format === 'number') result.amount.indices = [6];
    else if (result.format === 'pair') result.brief.offset = 0;
    else if (result.reading === 'streak') result.focus!.span!.to++;
    return result;
  });
  const scene = density.densityScene;
  vi.spyOn(density, 'densityScene').mockImplementation((...args) => {
    const result = scene(...args);
    if (result.zoom && !result.zoom.focus.span) result.zoom.focus.index = 3;
    return result;
  });
  expect(await evaluateDensity([])).toMatchObject({
    passed: 8,
    misses: [
      { id: 'number', failure: 'readout' },
      { id: 'streak', failure: 'focus' },
      { id: 'swing', failure: 'expanded-760-window' },
      { id: 'pair', failure: 'companion' },
    ],
  });
});

it('每题仅发送字段与问题一次，伪造标注或交换列顺序均不能通过', async () => {
  const fetch = vi.fn(async (url: URL, init: RequestInit) => {
    expect(url.href).toBe('http://localhost:5180/api/rendx-agent/presentation');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', headers: { origin: url.origin } });
    const body = JSON.parse(String(init.body));
    expect(Object.keys(body).sort()).toEqual(['question', 'schema']);
    expect(Object.keys(body.schema).sort()).toEqual(['datasetId', 'fields', 'version']);
    expect(init.body).not.toMatch(/160|190|values|labels|adaptive/);
    const { datasetId, version } = body.schema;
    const meta = { model: 'mock', usage: { input: 10, output: 2, total: 12 } };
    const plan = { datasetId, version, format: 'chart', label: 'day', series: ['south'], mark: 'line', reading: 'plain' };
    if (body.question.includes('不加')) return Response.json({ ...meta, plan });
    if (body.question.includes('最高点')) return Response.json({ ...meta, plan: { ...plan, reading: 'max', labels: ['point'] } });
    if (body.question.includes('严格高于')) return Response.json({ ...meta, plan: { ...plan, reading: 'higher', series: ['north', 'south'] } });
    return Response.json({ ...meta, question: '先看全表吗？' });
  });
  vi.stubGlobal('fetch', fetch);
  const report = await evaluateDensity(['--live', '--url', 'http://localhost:5180/agent/']);
  expect(fetch).toHaveBeenCalledTimes(12);
  expect(report).toMatchObject({ attempted: 12, passed: 1, usageReports: 12, tokens: { input: 120, output: 24, total: 144 } });
  if (!('misses' in report)) throw new Error('缺少实测报告');
  expect(report.byMode.every((row) => row.checked === 1)).toBe(true);
  expect(report.misses).toContainEqual({ round: 1, id: 'point', failure: 'invalid-plan' });
  expect(report.misses).toContainEqual({ round: 1, id: 'higher', failure: 'series' });
  expect(JSON.stringify(report)).not.toMatch(/南馆|北馆|先看全表/);
});
