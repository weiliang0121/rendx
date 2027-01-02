// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { DATASET_ID, datasetContext, resolveQuery } from '../../agent/src/dataset';
import { ChartActionError } from '../../agent/src/protocol';

const base = { datasetId: DATASET_ID, metric: '订单量' };
const byCity = { ...base, groupBy: '城市' };

describe('2025 年门店经营模拟数据', () => {
  it('默认只描述字段、取值范围与单位，全量对照组额外提供每个维度组合的唯一明细', () => {
    const { columns, rows, ...metadata } = datasetContext(true);
    expect(datasetContext(false)).toStrictEqual(metadata);
    expect(metadata).toMatchObject({ datasetId: 'retail-2025-v1', rowCount: 1200, metrics: { 订单量: '单', 实收: '元', 退款: '元' } });
    expect(columns).toEqual(['月份', '城市', '渠道', '品类', '订单量', '实收', '退款']);
    expect(rows).toHaveLength(metadata.rowCount);
    expect(new Set(rows.map((row) => row.slice(0, 4).join('/'))).size).toBe(metadata.rowCount);
    for (const [i, name] of columns.slice(0, 4).entries()) expect([...new Set(rows.map((row) => row[i]))]).toEqual(metadata.dimensions[name]);
    expect(rows.every((row) => row.length === 7 && row.slice(4).every(Number.isSafeInteger))).toBe(true);
    expect(rows[0]).toEqual(['01月', '北京', '线上', '数码', 121, 33275, 1331]);
    expect(rows.at(-1)).toEqual(['12月', '广州', '线下', '运动', 145, 22330, 670]);
  });

  it('修改调用者拿到的元数据或行不影响之后的查询', () => {
    const context = datasetContext(true);
    context.dimensions.渠道.pop();
    context.metrics.订单量 = '元';
    context.rows[0][4] = 0;
    expect(datasetContext(false).dimensions.渠道).toEqual(['线上', '线下']);
    expect(resolveQuery({ ...base, filters: { 月份: ['01月'], 城市: ['北京'], 渠道: ['线上'], 品类: ['数码'] } })).toStrictEqual({ text: '121单' });
  });

  it.each([
    ['订单量', '211248单'],
    ['实收', '30996108元'],
    ['退款', '1232740元'],
  ])('不分组时只回复%s的合计和单位', (metric, text) => {
    expect(resolveQuery({ ...base, metric })).toStrictEqual({ text });
    expect(resolveQuery({ ...base, metric, filters: {} })).toStrictEqual({ text });
  });

  it('同列取并集，跨列取交集。先筛选再分组，维度顺序不受筛选参数顺序影响', () => {
    const filters = { 月份: ['03月', '02月', '01月'], 城市: ['杭州', '上海'], 渠道: ['线上'] };
    const args = { ...base, filters, groupBy: '月份', mark: 'line' };
    const before = structuredClone(args);
    const result = resolveQuery(args);
    if (!('view' in result)) throw new Error('应当收到新图');
    expect(result.view).toMatchObject({ source: 'custom', selection: [], chart: { labels: ['01月', '02月', '03月'], unit: '单', mark: 'line', series: [{ name: '订单量', values: [1708, 1722, 1773] }] } });
    for (const part of ['30 条记录', '杭州', '上海', '线上', '月份', '订单量']) expect(result.caption).toContain(part);
    expect(args).toStrictEqual(before);
    expect(resolveQuery({ ...base, filters })).toStrictEqual({ text: '5203单' });
    expect(resolveQuery(JSON.parse(JSON.stringify(args)))).toStrictEqual(JSON.parse(JSON.stringify(result)));
  });

  it('按组内合计排序后再截取，默认用柱状图，截取数量可以高于实际组数', () => {
    const args = { ...byCity, metric: '实收', order: 'desc' };
    expect(resolveQuery({ ...args, limit: 3 })).toMatchObject({ view: { chart: { unit: '元', labels: ['深圳', '西安', '南京'], mark: 'bar', series: [{ name: '实收', values: [3563737, 3528018, 3310810] }] } } });
    expect(resolveQuery({ ...args, limit: 48 })).toStrictEqual(resolveQuery(args));
    expect(resolveQuery({ ...base, metric: '退款', groupBy: '品类', mark: 'area', filters: { 城市: ['北京'] }, order: 'asc', limit: 2 })).toMatchObject({ view: { chart: { labels: ['食品', '服饰'], mark: 'area', series: [{ name: '退款', values: [7293, 14565] }] } } });
  });

  it.each(['asc', 'desc'])('按 %s 排序时并列的城市保持维度顺序', (order) => {
    const filters = { 月份: ['11月'], 城市: ['苏州', '北京'], 渠道: ['线下'], 品类: ['食品'] };
    const args = { ...byCity, metric: '退款', filters, order };
    expect(resolveQuery(args)).toMatchObject({ view: { chart: { labels: ['北京', '苏州'], series: [{ values: [252, 252] }] } } });
    expect(resolveQuery({ ...args, limit: 1 })).toMatchObject({ view: { chart: { labels: ['北京'] } } });
  });

  it('拒绝未知版本、字段、额外数据和与输出方式不匹配的参数', () => {
    const invalid = [null, [], {}, { metric: '订单量' }, { ...base, datasetId: 'retail-2025-v2' }, { ...base, metric: '利润' }, { ...base, metric: 'constructor' }, { ...base, groupBy: 'toString' }, { ...base, groupBy: ['渠道', '城市'] }, { ...base, rows: [] }, { ...base, aggregate: 'mean' }, { ...base, order: 'desc' }, { ...base, mark: 'bar' }, { ...base, limit: 1 }, { ...byCity, order: 'DESC' }, { ...byCity, mark: 'pie' }, { ...byCity, limit: 3 }, ...[0, 49, -1, 2.5, NaN, Infinity, '2', null].map((limit) => ({ ...byCity, order: 'asc', limit }))];
    for (const args of invalid) expect(() => resolveQuery(args)).toThrow(ChartActionError);
  });

  it('无效筛选不能退化成查询全部记录', () => {
    const invalid = [null, '北京', [], { 地区: ['北京'] }, { 城市: '北京' }, { 月份: ['1月'] }, { 品类: [] }, { 品类: ['数码', '数码'] }, { 渠道: ['线上', '未知'] }, { 城市: [1] }, { 城市: Array(1) }, JSON.parse('{"__proto__": ["北京"]}')];
    for (const filters of invalid) expect(() => resolveQuery({ ...base, filters })).toThrow(ChartActionError);
  });
});
