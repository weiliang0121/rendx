import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, createBarMark, domainKeys, linearScale, timeScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { RectShape } from '@weiliang0121/rendx-engine';
import type { MarkContext, MarkDefinition, Scale } from '../src/main';

beforeEach(installMockCanvas);

const coord = cartesian({ x: 10, y: 20, width: 380, height: 380 });
const category = bandScale({ domain: ['A', 'B'], range: [0, 380] });
const value = linearScale({ domain: [-50, 50], range: [100, 0] });
const slots = bandScale({ domain: [1, '1'], range: [0, 1], paddingInner: 0.1 });

describe('分组柱图', () => {
  it.each(['y', 'x'] as const)('数值轴 %s 的柱按色域留槽，width 相对槽宽缩放并保持居中', (valueAxis) => {
    const vertical = valueAxis === 'y';
    const mark = createBarMark({ grouped: true, valueAxis, width: 0.5 });
    const ctx: MarkContext = { coord, encoding: {}, baselines: {}, scales: { x: vertical ? category : value, y: vertical ? value : category, color: slots } };
    const node = mark.create();
    const rect = node.shape as RectShape;
    // 主带宽 190，组内两槽宽 90、间隔 10。B 只有第二组，不能向前补位。
    for (const [label, color, start] of [
      ['A', 1, 22.5],
      ['A', '1', 122.5],
      ['B', '1', 312.5],
    ] as const) {
      const values = vertical ? { x: label, y: -30, color, y0: -10 } : { x: -30, y: label, color, x0: -10 };
      mark.update(node, { datum: {}, key: 0, index: 0, values }, ctx);
      expect(node.visible).toBe(true);
      expect(vertical ? rect.x : rect.y).toBeCloseTo(start + (vertical ? 10 : 20));
      expect(vertical ? rect.width : rect.height).toBeCloseTo(45);
      expect(vertical ? rect.y : rect.x).toBeCloseTo(60 + (vertical ? 20 : 10));
      expect(vertical ? rect.height : rect.width).toBeCloseTo(20);
    }
  });

  it('无效标度、缺失或域外的色类隐藏节点，恢复后仍可使用', () => {
    const mark = createBarMark({ grouped: true });
    const node = mark.create();
    function draw(color: unknown, scale?: Scale) {
      const scales = { x: category, y: value, ...(scale && { color: scale }) };
      mark.update(node, { datum: {}, key: 0, index: 0, values: { x: 'A', y: 20, color } }, { coord, scales, baselines: {}, encoding: {} });
      return node.visible;
    }
    expect(draw(1)).toBe(false);
    expect(draw(1, value)).toBe(false);
    expect(draw('A', category)).toBe(false);
    expect(draw(null, slots)).toBe(false);
    expect(draw(2, slots)).toBe(false);
    expect(draw(1, slots)).toBe(true);
  });
});

const data = [{ id: 1, x: 1, y: 20, color: 1 }];
type Row = (typeof data)[number];

function animate(definition: MarkDefinition<Row>, scale?: Scale) {
  const app = new App({ width: 400, height: 400, renderer: 'svg' });
  onTestFinished(() => app.dispose());
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.id,
    coord,
    channels: {
      x: { field: 'x', scale: bandScale({ domain: [1, 2, 3], range: [0, 360] }) },
      y: { field: 'y', scale: linearScale({ domain: [0, 100], range: [100, 0] }) },
      color: { field: 'color', type: 'ordinal', scale: scale ?? ((domain) => bandScale({ domain: domainKeys(domain), range: [0, 1] })) },
      extra: { field: 'y' },
      timestamp: { field: 'y', scale: timeScale({ domain: [0, 100], range: [0, 100] }) },
      date: { field: (row) => new Date(row.y) },
    },
    children: [{ type: definition.type, definition }],
    transition: { enter: { duration: 100 }, update: { duration: 100, easing: 'linear' } },
  });
  app.use(chart);
  app.advance(0);
  app.advance(100);
  return { app, chart };
}

describe('分组柱过渡', () => {
  it('同一行键改用数字类别和数字分组，只有柱高经过中间值', () => {
    const { app, chart } = animate(createBarMark({ grouped: true }), bandScale({ domain: [1, 2, 3], range: [0, 1] }));
    const node = chart.nodes.get(1)!;
    chart.setData([{ id: 1, x: 3, y: 80, color: 3 }]).render();
    expect(chart.nodes.get(1)).toBe(node);
    for (const t of [0, 50, 100]) {
      app.advance(200 + t);
      expect(node.visible).toBe(true);
      expect((node.shape as RectShape).x).toBeCloseTo(330);
      expect((node.shape as RectShape).height).toBeCloseTo(20 + 0.6 * t);
    }
  });

  it('色域变化时，复用行和入场行从首帧起共用新槽位', () => {
    const { app, chart } = animate({ ...createBarMark<Row>({ grouped: true }) });
    chart
      .setData([
        { ...data[0], color: 3 },
        { ...data[0], id: 2, color: 2 },
      ])
      .render();
    for (const t of [200, 250, 300]) {
      app.advance(t);
      for (const id of [1, 2]) {
        const node = chart.nodes.get(id)!;
        expect(node.visible).toBe(true);
        expect((node.shape as RectShape).x).toBeCloseTo(10 + 60 * (id - 1));
        expect((node.shape as RectShape).width).toBeCloseTo(60);
      }
    }
  });

  it('自定义标记的 color 标度照常重排，时间戳与其他数值插值，Date 沿用目标值', () => {
    let width = 0;
    let values: Readonly<Record<string, unknown>> = {};
    const { app, chart } = animate({
      ...createBarMark<Row>(),
      update(_node, row, ctx) {
        if (row.key !== 1) return;
        width = ctx.scales.color.bandwidth!();
        values = row.values;
      },
    });
    chart
      .setData([
        { ...data[0], y: 80 },
        { ...data[0], id: 2, color: 2 },
      ])
      .render();
    app.advance(200);
    app.advance(250);
    expect(width).toBeCloseTo(0.75);
    expect(values).toMatchObject({ extra: 50, timestamp: 50, date: new Date(80) });
  });
});
