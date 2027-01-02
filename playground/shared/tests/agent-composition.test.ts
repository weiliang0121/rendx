// @vitest-environment node
import { expect, it } from 'vitest';

import { initialComposition, percentValue, resolveComposition } from '../../agent/src/composition';
import { COMPOSITION_SAMPLES, parseCompositionTable } from '../../agent/src/composition-samples';

const pair = { from: 0, to: 1 };

it('新表保留期间原文、分项顺序、引号与空位，默认比较最后两期', () => {
  const table = parseCompositionTable('\uFEFF期次,"线上,全国（件）","门""店(件)"\r\n001,0,\r\n002,1e2,200\r\n003, 75 ,+2.5e1\r\n');
  expect(table.fields).toEqual(['线上,全国（件）', '门"店(件)']);
  expect(table.periods).toEqual([
    { label: '001', values: [0, null] },
    { label: '002', values: [100, 200] },
    { label: '003', values: [75, 25] },
  ]);
  const plan = initialComposition(table);
  expect(plan).toEqual({ from: 1, to: 2, reading: 'shift' });
  const answer = resolveComposition(table, plan);
  expect(answer.context).toEqual({ ...plan, focus: 0 });
  expect(answer.parts[0]).toMatchObject({ before: 100, after: 75, afterShare: 75, othersBefore: 200, othersAfter: 25 });
  expect(answer.detail).toMatch(/其余分项.*降幅更大.*占比.*上升/);
  table.periods[2].values[0] = 999;
  table.fields[0] = '改名';
  expect(answer.plot.frames[2].values[0]).toBe(75);
  expect(answer.plot.fields[0]).toBe('线上,全国（件）');
});

it('表头不接受合计列、显式混合单位、百分数、重名或空白分项', () => {
  for (const field of ['合计', '总计（件）', '总计 （件）', 'Total (件)', 'sum']) {
    expect(() => parseCompositionTable('期间,甲（件）,乙（件）,' + field + '\nx,1,2,3\ny,4,5,9')).toThrow(/合计/);
  }
  for (const header of ['期间,甲（件）,乙(元)', '期间,甲%,乙', '期间,甲,乙％', '期间,甲, 甲 ', '期间,甲,期间', '期间,,乙', ',甲,乙', '期间,甲,' + '乙'.repeat(41)]) {
    expect(() => parseCompositionTable(header + '\nx,1,2\ny,2,1')).toThrow();
  }
});

it('无效期间、行宽、引号、负数和不可表示的数值都拒绝整表，行列上限可用', () => {
  const prefix = '期间,甲,乙\nx,1,2\n';
  for (const row of ['', 'x,2,3', ',1,2', 'y,3', 'y,3,4,', 'y,"3,4', 'y,0x10,2', 'y,1e-400,1', 'y,1e309,1', 'y,-1,1', 'y,1000000000001,1', 'y,30%,1', 'y,缺测,1', 'y\0,1,1', 'y'.repeat(41) + ',1,1']) {
    expect(() => parseCompositionTable(prefix + row)).toThrow();
  }
  const sheet = (n: number, m: number) => Array.from({ length: n + 1 }, (_, i) => [i, ...Array.from({ length: m }, (_, j) => (i ? '1e12' : '分项' + j))].join('\t')).join('\n');
  expect(parseCompositionTable(sheet(60, 10)).periods[59].values).toEqual(Array(10).fill(1e12));
  for (const text of [sheet(61, 2), sheet(2, 11), sheet(2, 1), '0'.repeat(120001)]) expect(() => parseCompositionTable(text)).toThrow();
});

it('区分原值变化与占比升降，交换参照和本期反转变化方向，保留原始行序', () => {
  const table = parseCompositionTable('月份,线上,门店,其他\n4月,70,20,10\n5月,75,55,20');
  const loss = resolveComposition(table, { ...pair, reading: 'loss' }, 2);
  expect(loss.winners).toEqual([0]);
  expect(loss.parts[0]).toMatchObject({ delta: 5, points: -20 });
  expect(loss.headline).toMatch(/线上.*下降 20 个百分点/);
  expect(loss.detail).toMatch(/其余分项.*增幅更大.*占比.*下降/);
  const gain = resolveComposition(table, { ...pair, reading: 'gain' });
  expect(gain.winners).toEqual([1]);
  expect(gain.headline).toMatch(/门店.*上升 16.67 个百分点/);
  const reversed = resolveComposition(table, { from: 1, to: 0, reading: 'gain' });
  expect(reversed.winners).toEqual(loss.winners);
  expect(reversed.parts[0]).toMatchObject({ delta: -5, points: 20 });
  expect(reversed.plot.frames).toEqual(loss.plot.frames);
  const volume = resolveComposition(table, { from: 1, to: 0, reading: 'volume' });
  expect(volume.winners).toEqual([1]);
  expect(volume.headline).toMatch(/门店.*减少 35/);
  expect(resolveComposition(table, initialComposition(table)).winners).toEqual([0]);
});

it('所有并列项按原表顺序保留，无升降时不把原焦点当成赢家', () => {
  const table = parseCompositionTable('月份,甲,乙,丙\nA,2,2,6\nB,4,4,2\nC,8,8,4\nD,8,8,4');
  for (const reading of ['gain', 'largest']) {
    const answer = resolveComposition(table, { ...pair, reading }, 2);
    expect(answer.winners).toEqual([0, 1]);
    expect(answer.plot.focus).toBe(0);
    expect(answer.headline).toMatch(/2 项并列/);
  }
  for (const reading of ['shift', 'gain', 'loss']) {
    const answer = resolveComposition(table, { from: 1, to: 2, reading }, 2);
    expect(answer.winners).toEqual([]);
    expect(answer.context.focus).toBe(2);
    expect(answer.headline).toContain('持平');
  }
  expect(resolveComposition(table, { from: 1, to: 2, reading: 'volume' }).winners).toEqual([0, 1]);
  const same = resolveComposition(table, { from: 2, to: 3, reading: 'volume' }, 9);
  expect(same.winners).toEqual([]);
  expect(same.plot.focus).toBe(0);
  expect(same.headline).toContain('未变化');
});

it('零合计只比较原值，缺测不填零，参照缺测时仍可读本期最大占比', () => {
  const table = parseCompositionTable('期间\t甲\t乙\t丙\n首期\t0\t0\t0\n本期\t5\t0\t5\n缺报期\t6\t\t7\n末期\t0\t0\t0');
  const zero = resolveComposition(table, { ...pair, reading: 'shift' });
  expect(zero.parts).toEqual([]);
  expect(zero.winners).toEqual([]);
  expect(zero.detail).toMatch(/首期.*合计为零/);
  const amount = resolveComposition(table, { ...pair, reading: 'volume' });
  expect(amount.winners).toEqual([0, 2]);
  expect(amount.headline).toMatch(/甲.*0.*5.*并列/);
  expect(resolveComposition(table, { from: 0, to: 3, reading: 'volume' }).winners).toEqual([]);
  const missing = resolveComposition(table, { from: 1, to: 2, reading: 'volume' });
  expect(missing.winners).toEqual([]);
  expect(missing.plot.frames[2].values).toEqual([6, null, 7]);
  expect(missing.headline).toContain('缺测');
  const largest = resolveComposition(table, { from: 2, to: 1, reading: 'largest' });
  expect(largest.winners).toEqual([0, 2]);
  expect(largest.headline).toMatch(/甲.*50%.*并列/);
  expect(resolveComposition(table, { from: 1, to: 2, reading: 'largest' }).winners).toEqual([]);
});

it('占比和百分点都按十进制舍入，极小占比与实际零值分开显示', () => {
  const table = parseCompositionTable('期次,甲,乙\nA,0,20000\nB,201,19799');
  const answer = resolveComposition(table, { ...pair, reading: 'part', part: 0 });
  expect(percentValue(answer.parts[0].afterShare)).toBe('1.01');
  expect(answer.headline).toContain('上升 1.01 个百分点');
  expect([0, 0.001, 99.999, 100].map(percentValue)).toEqual(['0', '<0.01', '>99.99', '100']);
});

it('追问指定项时解释分母变化，小于百分之一百分点的变化保留方向', () => {
  const table = parseCompositionTable('期次,甲,乙\nA,10000,10000\nB,10000,9999');
  const answer = resolveComposition(table, { ...pair, reading: 'part', part: 0 }, 1);
  expect(answer.context.focus).toBe(0);
  expect(answer.headline).toMatch(/上升.*不足 0.01 个百分点/);
  expect(answer.detail).toMatch(/本项原值没变.*其余分项/);
});

it('单项追问同时回答原值和占比的方向，避免让读者自行推算', () => {
  const table = parseCompositionTable('月份,线上,门店,代销\n4月,80,100,20\n5月,75,35,15');
  const answer = resolveComposition(table, { ...pair, reading: 'part', part: 0 });
  expect(answer.headline).toBe('线上原值减少 5，占比上升 20 个百分点');
  expect(answer.detail).toMatch(/80.*75.*120.*50/);
});

it('追问周峰值时读全表，跳过缺日周并保留原始行号，证据不足时不标峰值', () => {
  const { fields, periods } = COMPOSITION_SAMPLES[0].table;
  const plan = { from: 1, to: 0, reading: 'repeat', part: 0 };
  const partial = periods.filter((_, i) => i !== 10);
  const answer = resolveComposition({ fields, periods: partial }, plan);
  expect(answer.plot.hits).toEqual([6, 19, 26]);
  expect(answer.headline).toMatch(/3 个完整周.*制冷.*周日/);
  expect(answer.detail).toMatch(/1 周.*未参与/);
  const short = resolveComposition({ fields, periods: partial.slice(0, -1) }, plan);
  expect(short.headline).toContain('2 个可比较的完整周');
  expect(short.plot.hits).toBeUndefined();
  const unordered = resolveComposition({ fields, periods: [...periods].reverse() }, plan);
  expect(unordered.plot.hits).toBeUndefined();
  expect(unordered.headline).toContain('无法按自然周');
  expect(unordered.parts).toHaveLength(fields.length);
});
