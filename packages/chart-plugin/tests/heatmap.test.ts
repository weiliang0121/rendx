import { describe, expect, it } from 'vitest';

import { bandScale, cartesian, builtinMarks, createHeatmapMark, defaultSeries, heatmapMark, linearScale } from '../src/main';

import type { MarkContext } from '../src/main';

const ctx: MarkContext = {
  coord: cartesian({ x: 10, y: 20, width: 100, height: 60 }),
  scales: {
    x: bandScale({ domain: ['', 'B'], range: [0, 100] }),
    y: bandScale({ domain: [0, 1], range: [60, 0] }),
    value: linearScale({ domain: [-4, 4], range: [0, 1] }),
  },
  baselines: {},
  encoding: {},
};

function row(value: unknown, x = '', y = 0) {
  return { key: 'cell', index: 0, datum: {}, values: { x, y, value } };
}

describe('heatmap mark', () => {
  it('内置色阶低值浅、高值深，反向 y 轴与绘图区偏移共同决定格子位置', () => {
    expect(builtinMarks).toContain(heatmapMark);
    const node = heatmapMark.create();
    const colors = defaultSeries('light');
    heatmapMark.update(node, row(-4), ctx);
    expect(node.shape).toMatchObject({ x: 10.5, y: 50.5, width: 49, height: 29 });
    expect(node.attrs.get('fill')).toBe(colors.at(-1));
    heatmapMark.update(node, row(4, 'B', 1), ctx);
    expect(node.shape).toMatchObject({ x: 60.5, y: 20.5, width: 49, height: 29 });
    expect(node.attrs.get('fill')).toBe(colors[0]);
  });

  it('归一化后的值等宽分档，超出域时取首尾色，间隙可为零', () => {
    const palette = ['#eee', '#aaa', '#666', '#222'];
    const mark = createHeatmapMark({ palette, gap: 0 });
    const node = mark.create();
    const fills = [-8, -4, -2.1, -2, 0, 2, 4, 8].map((value) => {
      mark.update(node, row(value), ctx);
      return node.attrs.get('fill');
    });
    expect(fills).toEqual(['#eee', '#eee', '#eee', '#aaa', '#666', '#222', '#222', '#222']);
    expect(node.shape).toMatchObject({ x: 10, y: 50, width: 50, height: 30 });
  });

  it('缺值、未映射的类别和无带宽的轴隐藏节点，恢复时更新位置和填充', () => {
    const mark = createHeatmapMark({ palette: ['#eee', '#111'] });
    const node = mark.create();
    for (const invalid of [row(null), row(''), row(undefined), row(NaN), row(2, 'C'), row(2, '', 2)]) {
      mark.update(node, row(-2), ctx);
      expect(node.visible).toBe(true);
      mark.update(node, invalid, ctx);
      expect(node.visible).toBe(false);
    }
    mark.update(node, row(-2), ctx);
    mark.update(node, row(0), { ...ctx, scales: { ...ctx.scales, y: ctx.scales.value } });
    expect(node.visible).toBe(false);
    mark.update(node, row(0, 'B', 1), ctx);
    expect(node.visible).toBe(true);
    expect(node.attrs.get('fill')).toBe('#111');
    expect(node.shape).toMatchObject({ x: 60.5, y: 20.5 });
  });

  it('翻转坐标后各方向独立限制间隙，窄于一像素的格子仍留在自己的带宽内', () => {
    const mark = createHeatmapMark({ gap: 4 });
    const node = mark.create();
    mark.update(node, row(0), {
      ...ctx,
      coord: { ...ctx.coord, map: (x, y) => [110 - x, 80 - y] },
      scales: { ...ctx.scales, x: bandScale({ domain: ['', 'B'], range: [0, 1] }) },
    });
    expect(node.visible).toBe(true);
    expect(node.shape).toMatchObject({ x: 109.5, y: 22, width: 0.5, height: 26 });
  });
});
