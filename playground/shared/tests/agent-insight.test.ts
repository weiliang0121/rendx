// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { createSeriesDataset } from '../../agent/src/binding';
import { BINDING_SAMPLES } from '../../agent/src/binding-samples';
import { insightReply, resolveInsight } from '../../agent/src/insight';

const schema = {
  datasetId: 'visits',
  version: 'v3',
  fields: [
    { id: 'period', name: '日期', type: 'time' },
    { id: 'store', name: '门店', type: 'category' },
    { id: 'a', name: '收入', type: 'number', unit: '元' },
    { id: 'b', name: '支出', type: 'number', unit: '元' },
    { id: 'c', name: '订单', type: 'number', unit: '单' },
  ],
} as const;
function prepare(a: number[], b = a) {
  return createSeriesDataset(
    schema,
    a.map((value, i) => ({ period: 'D' + (10 - i), store: 'S' + i, a: value, b: b[i], c: i })),
  );
}
const plan = { datasetId: 'visits', version: 'v3', label: 'period', series: ['a'], mark: 'line', reading: 'auto' };

describe('图表解读只使用原表中的位置和数值', () => {
  it('相邻变化按原表顺序计算，首尾概括不掩盖期间回落', () => {
    const dataset = prepare([100, 105, 90, 103]);
    const local = resolveInsight(dataset, plan);
    expect(local.focus).toEqual({ series: 0, index: 2, reference: { series: 0, index: 1 } });
    expect(local.insight).toMatchObject({ kind: 'swing', headline: 'D9 到 D8，收入减少 15 元', delta: -15, base: 105, value: 90 });
    expect(local.insight.detail).toContain('D7 回升至 103 元');
    const net = resolveInsight(dataset, { ...plan, reading: 'change' });
    expect(net.insight).toMatchObject({ kind: 'change', delta: 3 });
    expect(net.insight.detail).toContain('1 次回落');
    expect(net.view.chart).toEqual(local.view.chart);
    expect(net.view.chart.labels).toEqual(['D10', 'D9', 'D8', 'D7']);
  });
  it('同一行比较先找最大绝对差，交换指标时方向与两端一致变更', () => {
    const dataset = prepare([0.2, 0.1, 0.4], [0.3, 0.3, 0.2]);
    const a = resolveInsight(dataset, { ...plan, series: ['a', 'b'] });
    expect(a.insight).toMatchObject({ kind: 'gap', headline: 'D9，收入比支出少 0.2 元', delta: -0.2 });
    expect(a.insight.detail).toContain('并列');
    expect(a.focus).toEqual({ series: 0, index: 1, reference: { series: 1, index: 1 } });
    const b = resolveInsight(dataset, { ...plan, series: ['b', 'a'], reading: 'gap' });
    expect(b.insight).toMatchObject({ delta: 0.2, value: 0.3, base: 0.1, headline: 'D9，支出比收入多 0.2 元' });
  });
  it('并列、无变化、首尾持平各自说明，不能把净变化当作全程走势', () => {
    const category = resolveInsight(prepare([-3, -1, -3, -1]), { ...plan, label: 'store' });
    expect(category.insight).toMatchObject({ kind: 'range', delta: 2, baseLabel: 'S0', valueLabel: 'S1' });
    expect(category.insight.detail).toContain('并列');
    const tied = resolveInsight(prepare([0.3, 0.2, 0.1]), plan);
    expect(tied.insight).toMatchObject({ delta: -0.1, base: 0.3, value: 0.2 });
    expect(tied.insight.detail).toContain('并列');
    for (const reading of ['change', 'swing', 'range', 'gap']) {
      const res = resolveInsight(prepare([0, 0, 0]), { ...plan, reading, series: reading === 'gap' ? ['a', 'b'] : ['a'] });
      expect(res.insight.delta).toBe(0);
      expect(res.insight.headline).not.toMatch(/增长|增加|减少|下降|相差|更多/);
      expect(res.focus.reference).not.toEqual({ series: res.focus.series, index: res.focus.index });
    }
    expect(resolveInsight(prepare([1, 2, 1]), { ...plan, reading: 'change' }).insight.detail).toContain('波动');
  });
  it('拒绝伪造结论、越界操作、不同单位、过期及不适用于当前字段的问题', () => {
    const dataset = prepare([1, 2]);
    for (const extra of [{ version: 'v0' }, { series: ['c', 'a'] }, { series: ['a', 'a'] }, { label: 'a' }, { series: ['other'] }, { reading: 'swing', label: 'store' }, { reading: 'change', label: 'store' }, { reading: 'gap' }, { reading: 'range', series: ['a', 'b'] }, { reading: 'forecast' }, { focus: { series: 'a', point: 'max' } }, { order: 'desc' }, { headline: '不实结论' }, { delta: 123 }]) {
      const request = { ...plan, ...extra };
      expect(() => insightReply({ plan: request }, schema)).toThrow();
      expect(() => resolveInsight(dataset, request)).toThrow();
    }
    expect(() => resolveInsight(prepare([1]), plan)).toThrow('只有一行');
    expect(resolveInsight(prepare([1], [2]), { ...plan, series: ['a', 'b'] }).insight.delta).toBe(-1);
  });
  it('示例中标注值与结论对应，时间点与区域名不会互换', () => {
    const [orders, delivery] = BINDING_SAMPLES;
    const first = resolveInsight(orders.dataset, { ...orders.initial, series: ['web'], reading: 'auto' });
    expect(first.insight).toMatchObject({ base: 269, value: 188, delta: -81, baseLabel: 'W04', valueLabel: 'W05' });
    expect(resolveInsight(orders.dataset, { ...orders.initial, reading: 'gap' }).insight).toMatchObject({ base: 212, value: 396, delta: 184 });
    const range = resolveInsight(delivery.dataset, { ...delivery.initial, series: ['hours'], reading: 'auto' });
    expect(range.insight).toMatchObject({ baseLabel: '华东', valueLabel: '西北', delta: 16 });
  });
});
