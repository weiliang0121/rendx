import { expect, it } from 'vitest';

import { answerHourly, degrees } from '../../agent/src/hourly-answer';
import { hourlyBoxes, TEMPERATURE_READINGS } from '../../agent/src/hourly-data';

const all = hourlyBoxes(TEMPERATURE_READINGS);
const second = hourlyBoxes(TEMPERATURE_READINGS.filter((row) => row.date === '2026-06-02'));

it('概览分别解释中位温度、连续升降和箱体跨度，不把离群最高值当作中位数', () => {
  const overview = answerHourly(all, { intent: 'overview' });
  expect(overview.plan).toEqual({ intent: 'overview', hour: 14, other: 9 });
  expect(overview.headline).toContain('4.58 ℃');
  expect(overview.detail).toMatch(/04 时.*3\.66.*14 时.*23 时.*3\.85.*09 时.*0\.62/);
  expect(answerHourly(second, { intent: 'overview' }).plan).toEqual({ intent: 'overview', hour: 15, other: 10 });
  expect(
    answerHourly(
      all.filter((b) => b.hour !== 13),
      { intent: 'overview' },
    ).detail,
  ).not.toContain('逐时');
});

it('指定某个箱体不会套用全天排名。第一小时不跨日，选择零时作参照合法', () => {
  const focus = answerHourly(all, { intent: 'median', hour: 0 });
  expect(focus.headline).toContain('3.78 ℃');
  expect(focus.headline).not.toContain('最高');
  expect(() => answerHourly(all, { intent: 'compare' }, focus)).toThrow();
  expect(() => answerHourly(all, { intent: 'compare', hour: 0, other: 0 })).toThrow();
  expect(answerHourly(all, { intent: 'compare', hour: 1, other: 0 }).headline).toContain('低 0.05 ℃');
  expect(answerHourly(all, { intent: 'guide' }, focus).plan.hour).toBe(0);
});

it('连续追问沿用已解析的选区，核对依据后仍能比较，重新排名不受前一次选区影响', () => {
  const spread = answerHourly(all, { intent: 'spread' });
  expect(spread.detail).toContain('其次是');
  const compare = answerHourly(all, { intent: 'compare' }, spread);
  expect(compare.plan).toEqual({ intent: 'compare', hour: 9, other: 8 });
  expect(compare.detail).toContain('大 0.2475 ℃');
  const proof = answerHourly(all, { intent: 'evidence' }, compare);
  expect(proof).toEqual({ ...compare, evidence: true });
  expect(answerHourly(all, { intent: 'explain' }, proof).plan.hour).toBe(9);
  expect(answerHourly(all, { intent: 'outliers' }, proof).plan.hour).toBe(18);
  expect(() => answerHourly(all, { intent: 'evidence' })).toThrow();
});

it('没有离群读数的日期不虚构第一名，指定小时则可以回答零次', () => {
  const first = hourlyBoxes(TEMPERATURE_READINGS.filter((row) => row.date === '2026-06-01'));
  const empty = answerHourly(first, { intent: 'outliers' });
  expect(empty.plan.hour).toBeUndefined();
  expect(empty.headline).toContain('没有');
  expect(answerHourly(first, { intent: 'outliers', hour: 5 }).headline).toContain('0 次');
  expect(answerHourly(second, { intent: 'outliers' }).plan.hour).toBe(4);
});

it('相同中位数和跨度不强分先后，稀疏小时也按实际小时查找', () => {
  const tied = hourlyBoxes([0, 6, 22].map((hour) => ({ date: '2026-06-01', time: String(hour).padStart(2, '0') + ':00', value: 4 })));
  const answer = answerHourly(tied, { intent: 'overview' });
  expect(answer.headline).toContain('所有小时');
  expect(answer.detail).toContain('都为零');
  expect(answer.plan.other).toBeUndefined();
  expect(answerHourly(tied, { intent: 'compare', hour: 22, other: 6 }).headline).toContain('相同');
  expect(() => answerHourly(tied, { intent: 'explain', hour: 2 })).toThrow();
  expect(() => answerHourly([], { intent: 'overview' })).toThrow();
});

it('正文保留四分位和界限的插值精度', () => {
  expect([3, 0, 4.2, 3.805, 4.0875, 3.42875].map(degrees)).toEqual(['3.00', '0.00', '4.20', '3.805', '4.0875', '3.42875']);
});
