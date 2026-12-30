import { afterEach, describe, expect, it } from 'vitest';
import { bandScale, cartesian, chartPlugin, createArcMark, domainKeys, linearScale, polar } from '@weiliang0121/rendx-chart-plugin';

import { EMPTY, cleanup, mountApp, snapshot } from './helpers';

afterEach(cleanup);

interface Row {
  k: string;
  v: number;
}

const WIDTH = 300;
const HEIGHT = 200;
const plot = { x: 20, y: 10, width: 260, height: 180 };

/**
 * 四根柱子的柱状图。不配 `transition`，默认就没有动画（过渡的时间轴由单元测试管）。
 * 四个类别在 x 方向各占 65px，柱子居中占 39px；y 轴 0–100 映射到 180px 高。
 */
function barChart(renderer: 'canvas' | 'svg', data: Row[]) {
  const app = mountApp({ width: WIDTH, height: HEIGHT, renderer });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.k,
    channels: {
      x: { field: 'k', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.4, paddingOuter: 0.2 }) },
      y: { field: 'v', baseline: 0, scale: () => linearScale({ domain: [0, 100], range: [plot.height, 0] }) },
    },
    coord: cartesian(plot),
    markType: 'bar',
  });
  app.use(chart);
  app.render();
  return { app, chart };
}

const DATA: Row[] = [
  { k: 'a', v: 100 },
  { k: 'b', v: 50 },
  { k: 'c', v: 20 },
  { k: 'd', v: 80 },
];

/** 第 i 根柱子的中线 x */
const barX = (i: number) => Math.round(plot.x + (plot.width / 4) * (i + 0.5));
/** 值 v 对应的 y */
const valueY = (v: number) => plot.y + plot.height * (1 - v / 100);

/** 沿一根柱子的中线从上往下找第一个有颜色的像素 */
function topOf(shot: { at(x: number, y: number): number[] }, x: number) {
  for (let y = 0; y < HEIGHT; y++) if (shot.at(x, y)[3] > 200) return y;
  return -1;
}

describe.each(['canvas', 'svg'] as const)('%s 后端：图表', (renderer) => {
  it('折线图的多条网格线淡入后保持可见', async () => {
    const app = mountApp({ width: 200, height: 200, renderer });
    const chart = chartPlugin({
      data: [{ x: 0 }, { x: 1 }],
      channels: {
        x: { field: 'x', scale: linearScale({ domain: [0, 1], range: [0, 200] }) },
        y: { field: () => 1, scale: linearScale({ domain: [0, 1], range: [200, 0] }) },
      },
      coord: cartesian({ x: 0, y: 0, width: 200, height: 200 }),
      markType: 'line',
      guides: [{ type: 'grid', axis: 'y', tick: { values: [0.25, 0.5, 0.75] }, stroke: '#ff0000', strokeWidth: 4 }],
      transition: { enter: { duration: 100 } },
    });
    app.use(chart);
    app.advance(0);
    app.advance(50);
    // 不等 SVG 解码就画下一帧，确保所有层都取自同一时刻。
    const middle = snapshot(app);
    app.advance(100);
    const [mid, end] = await Promise.all([middle, snapshot(app)]);

    for (const y of [50, 100, 150]) {
      expect(mid.at(100, y)[3]).toBeCloseTo(127.5, -1);
      expect(end.at(100, y)).toEqual([255, 0, 0, 255]);
    }
  });

  it('圆环的平行缝在内沿和外沿拥有相同像素宽度', async () => {
    const app = mountApp({ width: 200, height: 200, renderer });
    const chart = chartPlugin<{ start: number; end: number }>({
      data: [
        { start: 0, end: Math.PI },
        { start: Math.PI, end: 2 * Math.PI },
      ],
      channels: {
        x0: { field: 'start' },
        x: { field: 'end', scale: () => linearScale({ domain: [0, 2 * Math.PI], range: [0, 2 * Math.PI] }) },
        y: { field: () => 1, scale: () => linearScale({ domain: [0, 1], range: [40, 94] }) },
      },
      coord: polar({ plot: { x: 0, y: 0, width: 200, height: 200 } }),
      markType: 'arc',
      marks: [createArcMark({ gap: 8, fill: '#ff0000' })],
    });
    app.use(chart);
    app.render();
    const shot = await snapshot(app);

    for (const x of [145, 188]) {
      expect(Array.from({ length: 8 }, (_, index) => shot.at(x, 96 + index))).toEqual(Array.from({ length: 8 }, () => EMPTY));
      expect(shot.at(x, 95)).toEqual([255, 0, 0, 255]);
      expect(shot.at(x, 104)).toEqual([255, 0, 0, 255]);
    }
  });

  it('柱子的高度与数据成比例，柱间是空的', async () => {
    const { app } = barChart(renderer, DATA);
    const shot = await snapshot(app);

    DATA.forEach((row, i) => {
      expect(Math.abs(topOf(shot, barX(i)) - valueY(row.v)), `柱 ${row.k} 的顶`).toBeLessThanOrEqual(1);
    });
    // 两根柱子之间
    expect(shot.at(Math.round(plot.x + plot.width / 4), 150)).toEqual(EMPTY);
  });

  it('换数据后画面跟上：变矮的柱子上方不留残影，删掉的类别整根消失', async () => {
    const { app, chart } = barChart(renderer, DATA);
    chart
      .setData([
        { k: 'a', v: 30 },
        { k: 'b', v: 90 },
      ])
      .render(); // 重算几何
    app.render(); // 画出来
    const shot = await snapshot(app);

    // 剩两个类别，各占一半宽
    const x0 = Math.round(plot.x + plot.width * 0.25);
    const x1 = Math.round(plot.x + plot.width * 0.75);
    expect(Math.abs(topOf(shot, x0) - valueY(30))).toBeLessThanOrEqual(1);
    expect(Math.abs(topOf(shot, x1) - valueY(90))).toBeLessThanOrEqual(1);
    // 原来 a 柱顶到 100 的位置现在是空的
    expect(shot.at(x0, valueY(100) + 10)).toEqual(EMPTY);
    // 原来 d 柱的位置（最右一格的中线）不在新柱子里的部分是空的
    expect(shot.at(barX(3), valueY(100) + 2)).toEqual(EMPTY);
  });
});
