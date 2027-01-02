import { expect, it } from 'vitest';

import { answerHourly } from '../../agent/src/hourly-answer';
import { hourlyBoxes, TEMPERATURE_READINGS } from '../../agent/src/hourly-data';
import { hourlyFigure } from '../../agent/src/hourly-figure';
import { hourlySvg } from '../../agent/src/hourly-svg';

const boxes = hourlyBoxes(TEMPERATURE_READINGS);

it('持续偏移按方向独立选择片段，不能从另一侧的最长段推断没有结果', () => {
  const high = answerHourly(boxes, { intent: 'sustained', hour: 13, side: 'high' });
  const low = answerHourly(boxes, { intent: 'sustained', hour: 13, side: 'low' });
  expect(high.pattern?.traces[0].span).toEqual({ cycle: '2026-06-07', start: 2, end: 8, side: 'high' });
  expect(low.pattern?.traces[0].span).toEqual({ cycle: '2026-06-09', start: 4, end: 9, side: 'low' });
  expect(low.headline).toContain('6 次低于下四分位数 4.30 ℃');
  expect(low.pattern?.traces.every((t) => t.span.side === 'low')).toBe(true);
  expect(answerHourly(boxes, { intent: 'sustained', side: 'low' }).plan.hour).toBe(15);
});

it('相同日期范围可以有不同的高低重复时段，限定方向要在找共同窗口之前完成', () => {
  const high = answerHourly(boxes, { intent: 'recurring', hour: 13, side: 'high' });
  const low = answerHourly(boxes, { intent: 'recurring', hour: 13, side: 'low' });
  expect(high.pattern?.traces).toHaveLength(5);
  expect(low.pattern?.traces).toHaveLength(3);
  expect(low.headline).toContain('13:05 – 13:15');
  for (const { span, plot } of low.pattern!.traces) {
    expect(span).toMatchObject({ side: 'low', start: 1, end: 3 });
    expect(plot.values.slice(1, 4).every((v) => v < boxes[13].q1)).toBe(true);
  }
});

it('18 时末次测温虽离群，缺少同小时的下一条测量，不能标成孤立低谷', () => {
  const answer = answerHourly(boxes, { intent: 'isolated', hour: 18, side: 'low' });
  expect(answer.headline).toContain('没有符合条件的偏低记录');
  expect(answer.pattern).toBeUndefined();
  expect(hourlyFigure(boxes, answer.plan, 840, false)).not.toContain('data-annotation');
  expect(answerHourly(boxes, { intent: 'patterns', hour: 18 }).plan).toEqual({ intent: 'isolated', hour: 18, mark: 'line' });
  expect(answerHourly(boxes, { intent: 'patterns', hour: 9 }).plan.intent).toBe('sustained');
  expect(() => answerHourly(hourlyBoxes(TEMPERATURE_READINGS.slice(1)), { intent: 'sustained' })).toThrow('12 条');
});

it('导出选择的第二处证据、当前图形和原始日期，不回到第一条或把交互热区带进文件', () => {
  const request = { intent: 'isolated', hour: 18, mark: 'area' } as const;
  const answer = answerHourly(boxes, request);
  const svg = hourlySvg(boxes, { request, answer, trace: 1, question: '临时提问' }, '14 天模拟数据', true);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror, [data-hour]')).toBeNull();
  expect(svg).toContain('2026-06-08');
  expect(svg).not.toContain('临时提问');
  expect(doc.querySelector('[data-annotation]')?.textContent).toContain('18:15 · 5.18 ℃');
  expect(doc.querySelector('[data-pattern-start="3"][data-pattern-end="3"]')).not.toBeNull();
  expect(doc.querySelector('[data-boundary="4.59"]')).not.toBeNull();
});
