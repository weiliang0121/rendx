// @vitest-environment node
import { expect, it } from 'vitest';
import { inspectRelation, resolveRelation } from '../../agent/src/relation';
import { RELATION_SAMPLES } from '../../agent/src/relation-samples';
import { initialRelation, parseRelationTable } from '../../agent/src/relation-table';

it('CSV 中的双引号和拼写保留在本地，不把原始值发给读图计划', () => {
  const table = parseRelationTable('\uFEFF编号,"重量, kg",工时,线路\r\n0001,"1.25",3,"A""线"\r\n0002,0,2.3,B\r\n0003,-1e-2,,"A""线"\r\n0004,4,3.1,B\r\n');
  expect(table.labels).toEqual(['0001', '0002', '0003', '0004']);
  expect(table.rows[0]).toEqual(['0001', 1.25, 3, 'A"线']);
  expect(table.rows[2]).toEqual(['0003', -0.01, null, 'A"线']);
  expect(table.schema.fields.map((f) => f.name)).toEqual(['重量, kg', '工时', '线路']);
  const result = resolveRelation(table, initialRelation(table));
  expect(result.plot.points.map((p) => p.id)).toEqual([1, 2, 4]);
  expect(result.plot.points[1].x).toBe(0);
  expect(result.stats.groups.map((g) => g.stats.r)).toEqual([null, null]);
  expect(result.detail).toContain('2 组无法计算');
});

it('行数、列数、字段重复、数值、双引号及分隔符均在接入时检查', () => {
  const head = 'a,b\n1,2\n3,4\n';
  for (const s of ['a,a\n1,2\n3,4\n5,6', 'a,b\n1,2', head + '1,2,3', head + '1e500,1', head + '1e-500,1', head + '1e13,0', head + '"56,1', head + '2"2,8', head + '"2"x,9', head + '2,\0', head + 'A,4', head + '1,2\n'.repeat(499), '0'.repeat(120001)]) expect(() => parseRelationTable(s)).toThrow();
  expect(parseRelationTable(head + '1,2\n'.repeat(498)).rows).toHaveLength(500);
});

it('可切换列的缺测表只按实际选择跳过记录。默认选择可用的成对字段', () => {
  const table = parseRelationTable('甲\t乙\t丙\t班次\n1\t\t7\t早\n2\t\t14\t晚\n3\t\t21\t\n\t1\t5\t早');
  const plan = initialRelation(table);
  expect(plan).toEqual({ x: 'f1', y: 'f3', reading: 'overall' });
  expect(resolveRelation(table, plan).stats.overall.r).toBeCloseTo(1);
  expect(resolveRelation(table, { ...plan, group: 'f4', reading: 'groups' }).stats.overall.n).toBe(2);
  expect(() => resolveRelation(table, { ...plan, y: 'f2' })).toThrow(/成对|配对/);
  expect(() => initialRelation(parseRelationTable('x,y\n1,\n2,\n,3'))).toThrow(/成对/);
});

it('分拣用时表的换轴会改变最大偏差记录，核对单点时保留原表、全量相关性与拟合线', () => {
  const table = parseRelationTable('任务,班次,包裹数,分拣用时（分钟）\n工单A,早班,57,20\n工单B,早班,67,26\n工单C,早班,79,27\n工单D,早班,85,31\n工单E,晚班,60,27\n工单F,晚班,70,30\n工单G,晚班,76,48\n工单H,晚班,80,32\n工单I,晚班,85,31\n工单J,晚班,,31');
  const plan = { ...initialRelation(table), reading: 'deviation' };
  const answer = resolveRelation(table, plan);
  const before = JSON.stringify(answer);
  expect(answer.plot.focus?.id).toBe(7);
  expect(answer.detail).toContain('高 13.93');
  const check = inspectRelation(answer, 7);
  expect(check.caption).toMatch(/0\.31.*0\.90/);
  expect(check.reduced.n).toBe(4);
  expect(JSON.stringify(answer)).toEqual(before);
  expect(() => inspectRelation(answer, 10)).toThrow();
  const reverse = resolveRelation(table, { ...plan, x: plan.y, y: plan.x });
  expect(reverse.plot.focus?.id).toBe(5);
  expect(reverse.stats.overall.r).toBeCloseTo(answer.stats.overall.r!, 12);
});

it('小偏差的拟合值和实测值保留足以区分方向的精度', () => {
  const detail = (a: number, b: number, c: number) => {
    const table = parseRelationTable('X,Y\n1,' + a + '\n2,' + b + '\n3,' + c);
    return resolveRelation(table, { ...initialRelation(table), reading: 'deviation' }).detail;
  };
  expect(detail(1.001, 1.001, 1.004)).toContain('Y为 1.001，比整体拟合值 1.002 低 0.001');
  expect(detail(1.005, 1.007, 1.005)).toContain('Y为 1.007，比整体拟合值 1.00567 高 0.00133');
  expect(detail(1, 2, 3.001)).toContain('Y为 2，比整体拟合值 2.000333 低 0.000333');
  expect(detail(1e-200, 4e-200, 1e-200)).toContain('Y为 4e-200，比整体拟合值 2e-200 高 2e-200');
});

it('分组反向的摘要要求每组都能计算。总体接近零、样本过少和无偏差分别说明', () => {
  const energy = RELATION_SAMPLES[0].table;
  const sites = initialRelation(energy);
  expect(resolveRelation(energy, sites).headline).toMatch(/负相关.*正相关/);
  expect(resolveRelation(energy, { ...sites, x: 'f5' }).headline).toContain('接近零');
  const mixed = parseRelationTable('班次,距离,用时\n甲,1,5\n甲,2,6\n甲,3,7\n乙,6,1\n乙,7,2');
  const plan = initialRelation(mixed);
  const result = resolveRelation(mixed, plan);
  expect(result.headline).not.toContain('都呈');
  expect(result.detail).toContain('1 组无法计算');
  const linear = resolveRelation(mixed, { ...plan, reading: 'deviation' });
  expect(linear.plot.focus).toBeUndefined();
  expect(linear.detail).toContain('未纳入');
  expect(inspectRelation(result, 1).caption).toContain('不足 3 条');
  const constant = parseRelationTable('X,Y\n1,4\n2,4\n3,4');
  expect(resolveRelation(constant, initialRelation(constant)).detail).toContain('没有变化');
});
