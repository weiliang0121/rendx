// @vitest-environment node
import { expect, it } from 'vitest';

import { analysisEvidence, parseAnalysisTable, resolveAnalysis } from '../../agent/src/analysis';
import { createAnalysisSession } from '../../agent/src/analysis-session';
import { ANALYSIS_READINGS, isRankingReading, isRelationReading } from '../../agent/src/analysis-transport';

const source = '期间,外送,到店,自提\n03-01,990,110,100\n03-02,80,90,30\n03-03,85,82,32\n03-04,78,84,29\n03-05,165,53,26\n03-06,88,70,23\n03-07,82,52,26\n03-08,75,35,15\n03-09,499,1,5';
const table = parseAnalysisTable(source, true);

it('切换全部读法仍保留相同选区，所有证据使用原表行号', () => {
  for (const reading of ANALYSIS_READINGS) {
    const plan = { reading, ...(!isRankingReading(reading) && { field: 0 }), ...(isRelationReading(reading) && { other: 1 }) };
    const answer = resolveAnalysis(table, plan, 1, 7);
    expect(answer.context).toMatchObject({ start: 1, end: 7, reading });
    expect(analysisEvidence(answer).every((i) => i >= 1 && i <= 7)).toBe(true);
  }
  const get = (reading: string) => resolveAnalysis(table, { reading, field: 0 }, 1, 7);
  expect(analysisEvidence(get('swing'))).toEqual([3, 4]);
  expect(analysisEvidence(get('box'))).toEqual([4]);
  expect(analysisEvidence(get('part'))).toEqual([1, 7]);
  expect(get('part').headline).toContain('原值减少 5，占比上升 20 个百分点');
  const relation = resolveAnalysis(table, { reading: 'deviation', field: 0, other: 1 }, 1, 7);
  expect(analysisEvidence(relation)).toEqual([7]);
  expect(relation.headline).toContain('03-08');
});

it('同一张表可以回到排序前的重点，从旧范围分支，失败不修改 Runtime', () => {
  const session = createAnalysisSession(table);
  const composition = session.append('谁的份额上升最多？', { reading: 'gain' }, 1, 7);
  expect(composition.context.focus).toBe(0);
  const other = session.append('改看 3 月 5 日到 7 日', { reading: 'gain' }, 4, 6);
  expect(other.context.focus).toBe(1);
  session.focus(1);
  expect(session.current).toEqual(composition);
  expect(session.size).toBe(3);
  session.append('看这个渠道的分布', { reading: 'box', field: session.current.context.focus }, 1, 7);
  expect(session.turn(3)?.parent).toBe(1);
  expect(session.turn(2)?.parent).toBe(1);
  const before = session.current;
  expect(() => session.append('太短', { reading: 'change', field: 0 }, 2, 3)).toThrow();
  expect(() => session.append('指定赢家', { reading: 'gain', field: 1 }, 1, 7)).toThrow();
  expect(() => session.append('越界', { reading: 'change', field: 0 }, -1, 7)).toThrow();
  expect(() => session.focus(99)).toThrow();
  expect(session.current).toBe(before);
  expect(session.active).toBe(3);
  expect(session.size).toBe(4);
});

it('预绘失败不追加回答、不切换焦点，随后追问仍接在成功的一轮', () => {
  const shown: number[] = [];
  let fail = false;
  const session = createAnalysisSession(table, (answer) => {
    if (fail) throw new Error('预绘失败');
    return () => shown.push(answer.context.focus);
  });
  const current = session.append('看分布', { reading: 'box', field: 1 }, 1, 7);
  fail = true;
  expect(() => session.append('看趋势', { reading: 'change', field: 2 }, 3, 5)).toThrow('预绘失败');
  expect(() => session.focus(0)).toThrow('预绘失败');
  expect(session.size).toBe(2);
  expect(session.active).toBe(1);
  expect(session.current).toBe(current);
  expect(shown).toEqual([0, 1]);
  fail = false;
  session.append('看趋势', { reading: 'change', field: 2 }, 3, 5);
  expect(session.turn(2)?.parent).toBe(1);
  expect(shown).toEqual([0, 1, 2]);
});

it('有序宽表允许单列、负数和混合单位，构成需显式确认。缺测和混合单位不静默合并', () => {
  const mixed = '日期,气温（℃）,订单（单）\n1,-3,5\n2,1,4\n3,0,7';
  expect(parseAnalysisTable(mixed, false).rows[0]).toEqual([-3, 5]);
  expect(() => parseAnalysisTable(mixed, true)).toThrow(/单位/);
  expect(() => resolveAnalysis(parseAnalysisTable(source, false), { reading: 'shift' }, 0, 5)).toThrow();
  expect(() => parseAnalysisTable('a,b\n1,0\n2,\n3,3', false)).toThrow(/缺测/);
  expect(() => parseAnalysisTable('a,b\n1,1\n2,0', false)).toThrow();
  const full = parseAnalysisTable(['期间,指标', ...Array.from({ length: 60 }, (_, i) => i + ',' + (i - 30))].join('\n'), false);
  expect(resolveAnalysis(full, { reading: 'change', field: 0 }, 0, 59).headline).toContain('增加 59');
  expect(() => resolveAnalysis(full, { reading: 'overall', field: 0, other: 0 }, 0, 59)).toThrow();
});

it('周峰只从选区内的完整周选出，并映射回未截取的表', () => {
  const t = parseAnalysisTable(['日期,A,B', ...Array.from({ length: 28 }, (_, i) => '2026-06-' + String(i + 1).padStart(2, '0') + ',' + ((i % 7) + 1) + ',10')].join('\n'), true);
  const plan = { reading: 'repeat', field: 0 };
  expect(analysisEvidence(resolveAnalysis(t, plan, 7, 27))).toEqual([13, 20, 27]);
  expect(analysisEvidence(resolveAnalysis(t, plan, 8, 27))).toEqual([]);
});
