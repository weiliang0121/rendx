import { describe, expect, it } from 'vitest';

import { cartesian, polar, polarRadiusRange } from '../src/main';

const PLOT = { x: 20, y: 10, width: 300, height: 200 };

describe('coord / cartesian', () => {
  it('把 plot 内的像素平移到画布坐标，反向能还原', () => {
    const coord = cartesian(PLOT);
    expect(coord.map(0, 0)).toEqual([20, 10]);
    expect(coord.map(150, 100)).toEqual([170, 110]);
    expect(coord.invert(170, 110)).toEqual([150, 100]);
  });

  it('允许越界：负坐标落在 plot 之外，不做夹取', () => {
    const coord = cartesian(PLOT);
    expect(coord.map(-10, -10)).toEqual([10, 0]);
  });
});

describe('coord / polar', () => {
  const coord = polar({ plot: PLOT });
  const cx = PLOT.x + PLOT.width / 2;
  const cy = PLOT.y + PLOT.height / 2;

  it('角度 0 指向正右，π/2 指向正上（y 轴向下）', () => {
    const [rightX, rightY] = coord.map(0, 50);
    expect(rightX).toBeCloseTo(cx + 50, 10);
    expect(rightY).toBeCloseTo(cy, 10);

    const [topX, topY] = coord.map(Math.PI / 2, 50);
    expect(topX).toBeCloseTo(cx, 10);
    expect(topY).toBeCloseTo(cy - 50, 10);
  });

  it('半径为 0 时落在圆心，与角度无关', () => {
    expect(coord.map(1.234, 0)).toEqual([cx, cy]);
  });

  it('invert 还原角度与半径', () => {
    const [angle, radius] = coord.invert(cx, cy - 40);
    expect(angle).toBeCloseTo(Math.PI / 2, 10);
    expect(radius).toBeCloseTo(40, 10);
  });

  it('支持自定义扫掠区间，反解也按该区间折算', () => {
    const half = polar({ plot: PLOT, startAngle: -Math.PI / 2, endAngle: Math.PI / 2 });
    // 起点在正下方，终点在正上方
    const [startX, startY] = half.map(-Math.PI / 2, 30);
    expect(startX).toBeCloseTo(cx, 10);
    expect(startY).toBeCloseTo(cy + 30, 10);

    const [angle] = half.invert(cx + 30, cy);
    expect(angle).toBeCloseTo(0, 10);
  });

  it('半径范围默认取短边一半，可显式挖洞', () => {
    expect(polarRadiusRange({ plot: PLOT })).toEqual([0, 100]);
    expect(polarRadiusRange({ plot: PLOT, innerRadius: 30 })).toEqual([30, 100]);
    expect(polarRadiusRange({ plot: PLOT, innerRadius: 30, outerRadius: 80 })).toEqual([30, 80]);
  });
});
