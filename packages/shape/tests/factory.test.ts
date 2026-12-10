import { describe, expect, it } from 'vitest';
import { Path } from '@weiliang0121/rendx-path';
import { createArc, createArea, createBoxX, createBoxY, createCircle, createLine, createRect, createSector, createSegmentArea, createSegmentLine, createShape } from '../src/main';

const draw = (fn: (path: Path) => void) => {
  const path = new Path();
  fn(path);
  return path.toString();
};

/**
 * 工厂的价值只有一条：`createShape(p, type, opts)` 与直接调对应函数逐字符相同。
 * 间接调用多一层查表，若哪天某条映射写错（或漏了默认参数），只有这里能发现。
 */
describe('createShape 与直接调用等价', () => {
  it('circle', () => {
    expect(draw((p) => createShape(p, 'circle', { cx: 5, cy: 6, r: 7 }))).toBe(draw((p) => createCircle(p, { cx: 5, cy: 6, r: 7 })));
  });

  it('rect', () => {
    expect(draw((p) => createShape(p, 'rect', { x: 1, y: 2, width: 30, height: 40 }))).toBe(draw((p) => createRect(p, { x: 1, y: 2, width: 30, height: 40 })));
  });

  it('arc', () => {
    const options = { cx: 10, cy: 10, r: 20, startAngle: 0, endAngle: 1, radius: 1 };
    expect(draw((p) => createShape(p, 'arc', options))).toBe(draw((p) => createArc(p, options)));
  });

  it('sector', () => {
    // 分开构造：createSector 曾经会写回 options，共用一份对象会让这条用例失真
    const options = () => ({ cx: 10, cy: 10, r: 20, startAngle: 0, endAngle: Math.PI / 2, innerRadius: 0.5, outerRadius: 1, padAngle: 0.1 });
    expect(draw((p) => createShape(p, 'sector', options()))).toBe(draw((p) => createSector(p, options())));
  });

  it('line', () => {
    const points: [number, number][] = [
      [0, 0],
      [5, 5],
    ];
    expect(draw((p) => createShape(p, 'line', { points }))).toBe(draw((p) => createLine(p, { points })));
  });

  it('segmentLine', () => {
    const segments: [number, number][][] = [
      [
        [0, 0],
        [5, 5],
      ],
      [
        [10, 10],
        [15, 15],
      ],
    ];
    expect(draw((p) => createShape(p, 'segmentLine', { segments }))).toBe(draw((p) => createSegmentLine(p, { segments })));
  });

  it('area', () => {
    const upper: [number, number][] = [
      [0, 0],
      [10, 0],
    ];
    const lower: [number, number][] = [
      [0, 5],
      [10, 5],
    ];
    expect(draw((p) => createShape(p, 'area', { upperPoints: upper, lowerPoints: lower }))).toBe(draw((p) => createArea(p, { upperPoints: upper, lowerPoints: lower })));
  });

  it('segmentArea', () => {
    const upperSegments: [number, number][][] = [
      [
        [0, 0],
        [10, 0],
      ],
    ];
    const lowerSegments: [number, number][][] = [
      [
        [0, 5],
        [10, 5],
      ],
    ];
    expect(draw((p) => createShape(p, 'segmentArea', { upperSegments, lowerSegments }))).toBe(draw((p) => createSegmentArea(p, { upperSegments, lowerSegments })));
  });

  it('boxX', () => {
    const options = { cx: 30, minY: 10, maxY: 90, q1Y: 30, q2Y: 50, q3Y: 70, x: 20, y: 10, width: 20, height: 80 };
    expect(draw((p) => createShape(p, 'boxX', options))).toBe(draw((p) => createBoxX(p, options)));
  });

  it('boxY', () => {
    const options = { cy: 50, minX: 10, maxX: 90, q1X: 30, q2X: 50, q3X: 70, x: 10, y: 20, width: 80, height: 20 };
    expect(draw((p) => createShape(p, 'boxY', options))).toBe(draw((p) => createBoxY(p, options)));
  });

  it('未知类型抛错，且错误信息带上类型名', () => {
    const loose = createShape as unknown as (path: Path, type: string, options: unknown) => void;

    expect(() => loose(new Path(), 'hexagon', {})).toThrow('Unknown shape type: hexagon');
  });
});
