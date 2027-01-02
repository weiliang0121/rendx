// @vitest-environment node
import { expect, it } from 'vitest';

import { compareComposition, compositionFrames, selectParts, weeklyCoverage, weeklyPeaks } from '../../agent/src/composition-stats';

import type { CompositionTable } from '../../agent/src/composition-stats';

function table(values: (number | null)[][]): CompositionTable {
  return { fields: values[0].map((_, i) => '分项' + i), periods: values.map((values, i) => ({ label: '第' + (i + 1) + '期', values })) };
}

it('保留数量和其余项合计，区分占比上升和数量上升', () => {
  const input = table([
    [300, 500, 200],
    [280, 260, 160],
  ]);
  const frames = compositionFrames(input);
  input.periods[0].values[0] = 999;
  expect(frames[0]).toEqual({ label: '第1期', values: [300, 500, 200], total: 1000, shares: [30, 50, 20] });
  const parts = compareComposition(frames, 0, 1);
  expect(parts[0]).toEqual({ index: 0, before: 300, after: 280, delta: -20, beforeShare: 30, afterShare: 40, points: 10, othersBefore: 700, othersAfter: 420 });
  expect(selectParts(parts, 'largest')).toEqual([0]);
  expect(selectParts(parts, 'shift')).toEqual([1]);
  expect(selectParts(parts, 'gain')).toEqual([0]);
  expect(selectParts(parts, 'loss')).toEqual([1]);
  expect(selectParts(parts, 'volume')).toEqual([1]);
  const reversed = compareComposition(frames, 1, 0);
  expect(reversed[0]).toMatchObject({ points: -10, delta: 20, othersBefore: 420, othersAfter: 700 });
  expect(selectParts(reversed, 'gain')).toEqual([1]);
  expect(selectParts(reversed, 'largest')).toEqual([1]);
});

it('缺一项不重算剩余构成，零合计与零分项处理不同，缺测期不能参与比较', () => {
  const frames = compositionFrames(
    table([
      [0, 0.2],
      [null, 0.2],
      [0, 0],
      [0.1, 0.2],
    ]),
  );
  expect(frames[0]).toMatchObject({ total: 0.2, shares: [0, 100] });
  expect(frames[1]).toMatchObject({ values: [null, 0.2], total: null, shares: null });
  expect(frames[2]).toMatchObject({ total: 0, shares: null });
  expect(frames[3]).toMatchObject({ total: 0.3, shares: [100 / 3, 200 / 3] });
  for (const i of [-1, 0, 1, 2, 4, 1.5, NaN]) expect(() => compareComposition(frames, 0, i)).toThrow(RangeError);
  expect(compareComposition(frames, 0, 3)[0].points).toBe(100 / 3);
});

it('比较十进制原始读数，不按舍入的份额做差或漏掉并列', () => {
  const frames = compositionFrames(
    table([
      [0.1, 0.2, 0.3, 0],
      [0.2, 0.1, 0.2, 0.1],
      [0.4, 0.2, 0.4, 0.2],
    ]),
  );
  const parts = compareComposition(frames, 0, 1);
  expect(parts.map((p) => p.delta)).toEqual([0.1, -0.1, -0.1, 0.1]);
  expect(parts.map((p) => p.points)).toEqual([50 / 3, -50 / 3, -50 / 3, 50 / 3]);
  expect(selectParts(parts, 'gain')).toEqual([0, 3]);
  expect(selectParts(parts, 'loss')).toEqual([1, 2]);
  expect(selectParts(parts, 'largest')).toEqual([0, 2]);
  expect(selectParts(parts, 'volume')).toEqual([0, 1, 2, 3]);
  expect(selectParts(parts, 'shift')).toEqual([0, 1, 2, 3]);
  const same = compareComposition(frames, 1, 2);
  for (const reading of ['gain', 'loss', 'shift'] as const) expect(selectParts(same, reading)).toEqual([]);
  expect(selectParts(same, 'volume')).toEqual([0, 2]);
  expect(
    selectParts(
      same.map((p) => ({ ...p, after: p.before, delta: 0 })),
      'volume',
    ),
  ).toEqual([]);
});

it('极小分项增加时，按未舍入的分子比较，仍能算出另一项的等幅下降', () => {
  const parts = compareComposition(
    compositionFrames(
      table([
        [1e12, 1e-12],
        [1e12, 2e-12],
      ]),
    ),
    0,
    1,
  );
  expect(parts[0]).toMatchObject({ beforeShare: 100, afterShare: 100, othersBefore: 1e-12, othersAfter: 2e-12, points: -1e-22 });
  expect(selectParts(parts, 'shift')).toEqual([0, 1]);
  const tiny = compositionFrames(
    table([
      [Number.MIN_VALUE, Number.MIN_VALUE],
      [1e-221, 3e-221],
    ]),
  );
  expect(tiny.map((frame) => frame.shares)).toEqual([
    [50, 50],
    [25, 75],
  ]);
});

it('分项、时期、行宽和数值无效时拒绝整表', () => {
  const valid = table([
    [1, 2],
    [3, 4],
  ]);
  for (const fields of [['甲'], ['', '乙'], ['甲', ' 甲 '], ['甲', '甲']]) expect(() => compositionFrames({ ...valid, fields })).toThrow(RangeError);
  for (const label of [' ', '第1期']) expect(() => compositionFrames({ ...valid, periods: [valid.periods[0], { label, values: [3, 4] }] })).toThrow(RangeError);
  for (const values of [[4], [-1, 2], [null, NaN], [1, Infinity], [1e12 + 1, 2], Array(2)]) expect(() => compositionFrames(table([[1, 2], values]))).toThrow(RangeError);
  for (const rows of [[[1, 2]], Array(61).fill([1, 2]), Array(2).fill(Array(11).fill(1))]) expect(() => compositionFrames(table(rows))).toThrow(RangeError);
  expect(compositionFrames(table(Array(60).fill(Array(10).fill(1e12))))[0].total).toBe(1e13);
});

function daily(count: number, start = '2026-06-01') {
  return Array.from({ length: count }, (_, i) => ({
    label: new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10),
    // 周五占比最高，周一的原始值最大，其余天并列，不应出现第二个分项的独占峰值。
    values: (i % 7 === 4 ? [3, 1] : i % 7 === 0 ? [8, 8] : [1, 1]) as (number | null)[],
  }));
}
function dailyFrames(periods: CompositionTable['periods']) {
  return compositionFrames({ fields: ['甲', '乙'], periods });
}

it('每周按完整的七天找占比峰值，包含跨月、闰日和年界，排除首尾不完整周', () => {
  for (const monday of ['2026-06-01', '2024-02-19', '2025-12-22']) {
    const frames = dailyFrames(daily(38, monday).slice(2));
    expect(weeklyCoverage(frames)).toEqual({ weeks: 4, possible: 4 });
    expect(weeklyPeaks(frames, 0)).toEqual({ weeks: 4, possible: 4, weekday: 5, hits: [9, 16, 23, 30] });
    expect(weeklyPeaks(frames, 1)).toBeNull();
  }
});

it('跳日、零合计和缺测使当周失去可比性，不插值、不误连，命中沿用原始行号', () => {
  const periods = daily(42);
  periods[10].values = [0, 0];
  periods[23].values = [null, 1];
  periods.splice(33, 1);
  const frames = dailyFrames(periods);
  expect(weeklyCoverage(frames)).toEqual({ weeks: 3, possible: 6 });
  expect(weeklyPeaks(frames, 0)).toEqual({ weeks: 3, possible: 6, weekday: 5, hits: [4, 18, 38] });
  periods[1].values = [6, 2]; // 周二与周五并列最高
  expect(weeklyPeaks(dailyFrames(periods), 0)).toBeNull();
  const short = dailyFrames(daily(20));
  expect(weeklyCoverage(short)).toEqual({ weeks: 2, possible: 2 });
  expect(weeklyPeaks(short, 0)).toBeNull();
});

it('同一星期至少独占三次才入选，两个星期几命中数相同取较早的一天', () => {
  const periods = daily(42);
  for (const start of [0, 7, 21]) periods[start].values = [8, 1];
  const frames = dailyFrames(periods);
  expect(weeklyPeaks(frames, 0)).toEqual({ weeks: 6, possible: 6, weekday: 1, hits: [0, 7, 21] });
  expect(() => weeklyPeaks(frames, 2)).toThrow(RangeError);
});

it('日期错误或逆序时不按自然周推断，其他构成计算仍可用', () => {
  for (const label of ['2026-6-01', '2026-02-29', '2026-04-31', '2027-01-01', 'W01']) {
    const periods = daily(28);
    periods[0].label = label;
    const frames = dailyFrames(periods);
    expect(weeklyCoverage(frames)).toBeNull();
    expect(weeklyPeaks(frames, 0)).toBeNull();
    expect(compareComposition(frames, 0, 1)).toHaveLength(2);
  }
});
