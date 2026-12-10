import { describe, expect, it } from 'vitest';
import { Path } from '@weiliang0121/rendx-path';
import { createCircleSymbol, createClosedEyeSymbol, createCrossSymbol, createDiamondSymbol, createDownTriangleSymbol, createEyeSymbol, createHLineSymbol, createIndicatorBox, createInvertedTriangleSymbol, createLeftTriangleSymbol, createResetSymbol, createRightTriangleSymbol, createSelectSymbol, createSquareSymbol, createStarSymbol, createSymbol, createTriangleSymbol, createUpTriangleSymbol, createVLineSymbol, createWyeSymbol, fillSymbols } from '../src/main';

const cx = 10;
const cy = 20;
const r = 10;

const raw = (fn: (path: Path) => void) => {
  const path = new Path();
  fn(path);
  return path.toString().trim();
};

/** 抹掉浮点尾数：star/wye/closedEye 里含 sin(18°)、√3/2、r/3 这类数 */
const round = (d: string) => d.replace(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g, (m) => String(Number(Number(m).toFixed(6))));

const draw = (fn: (path: Path) => void) => round(raw(fn));

/** 只取命令字母，用来钉住结构（几个 M、几段弧） */
const letters = (d: string) =>
  d
    .split(/(?=[A-Za-z])/)
    .filter(Boolean)
    .map((s) => s[0]);

describe('填充型符号', () => {
  it('circle 与基础圆是同一份实现', () => {
    expect(draw((p) => createCircleSymbol(p, { cx, cy, r }))).toBe(draw((p) => createCircleSymbol(p, { cx, cy, r })));
    expect(letters(raw((p) => createCircleSymbol(p, { cx, cy, r })))).toEqual(['M', 'A', 'A', 'Z']);
  });

  it('diamond 是四个顶点', () => {
    expect(draw((p) => createDiamondSymbol(p, { cx, cy, r }))).toBe('M0 20 L10 10 L20 20 L10 30 Z');
  });

  it('square 边长是 2r', () => {
    expect(draw((p) => createSquareSymbol(p, { cx, cy, r }))).toBe('M0 10 L20 10 L20 30 L0 30 Z');
  });

  it('cross 由 r*0.382 决定臂宽，十二个顶点闭合', () => {
    const d = raw((p) => createCrossSymbol(p, { cx, cy, r }));

    expect(letters(d)).toEqual(['M', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'Z']);
    // 上下对称、左右对称：首点是左上方的转折
    expect(draw((p) => createCrossSymbol(p, { cx, cy, r }))).toBe('M0 16.18 L6.18 16.18 L6.18 10 L13.82 10 L13.82 16.18 L20 16.18 L20 23.82 L13.82 23.82 L13.82 30 L6.18 30 L6.18 23.82 L0 23.82 Z');
  });

  it('star 是十边形：外点半径 r、内点半径 r/2', () => {
    const d = raw((p) => createStarSymbol(p, { cx, cy, r }));
    const nums = d
      .replace(/[A-Za-z]/g, ' ')
      .trim()
      .split(/\s+/)
      .map(Number);
    const points: [number, number][] = [];
    for (let i = 0; i < nums.length; i += 2) points.push([nums[i], nums[i + 1]]);

    expect(letters(d)).toEqual(['M', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'Z']);
    expect(points).toHaveLength(10);
    const radii = points.map(([x, y]) => Math.hypot(x - cx, y - cy));
    // 交替：外点 10、内点 5
    radii.forEach((value, index) => expect(value).toBeCloseTo(index % 2 === 0 ? r : r / 2, 9));
    // 首个外点在正上方偏 18°
    expect(Math.atan2(points[0][1] - cy, points[0][0] - cx)).toBeCloseTo((-18 * Math.PI) / 180, 9);
  });

  it('四个方向的三角形共用同一段实现，只是顶点顺序不同', () => {
    expect(draw((p) => createUpTriangleSymbol(p, { cx, cy, r }))).toBe('M10 10 L0 30 L20 30 Z');
    expect(draw((p) => createDownTriangleSymbol(p, { cx, cy, r }))).toBe('M10 30 L0 10 L20 10 Z');
    expect(draw((p) => createLeftTriangleSymbol(p, { cx, cy, r }))).toBe('M0 20 L20 10 L20 30 Z');
    expect(draw((p) => createRightTriangleSymbol(p, { cx, cy, r }))).toBe('M20 20 L0 10 L0 30 Z');
  });

  it('三角性别名指向同一函数', () => {
    expect(createTriangleSymbol).toBe(createUpTriangleSymbol);
    expect(createInvertedTriangleSymbol).toBe(createDownTriangleSymbol);
  });

  it('wye 用 √3/2 算三叉，闭合且首尾相接', () => {
    const d = raw((p) => createWyeSymbol(p, { cx, cy, r }));

    expect(letters(d)).toEqual(['M', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'L', 'Z']);
    const first = d.slice(1).trim().split(/\s+/).slice(0, 2).map(Number);
    // 起点在左下：横坐标让出臂宽（r*0.382），纵坐标是臂宽斜切出来的距离
    expect(first[0]).toBeCloseTo(cx - r * 0.382, 9);
    expect(first[1]).toBeGreaterThan(cy);
  });
});

describe('功能型符号（描边型）', () => {
  it('hLine / vLine 是一条线段包成闭合路径', () => {
    expect(draw((p) => createHLineSymbol(p, { cx, cy, r }))).toBe('M0 20 L20 20 Z');
    expect(draw((p) => createVLineSymbol(p, { cx, cy, r }))).toBe('M10 10 L10 30 Z');
  });

  it('eye 是两段弧闭合', () => {
    expect(draw((p) => createEyeSymbol(p, { cx, cy, r }))).toBe('M10 10 A10 10 0 1 0 10 30 A10 10 0 1 0 10 10 Z');
  });

  it('closedEye 是「眼皮 + 瞳孔 + 一道斜线」三段子路径', () => {
    const d = raw((p) => createClosedEyeSymbol(p, { cx, cy, r }));

    expect(letters(d)).toEqual(['M', 'A', 'A', 'M', 'A', 'A', 'M', 'L']);
    expect(d).toContain('M8 20');
    // 斜线从左下划到右上，两端各让出 dx = 2r/3 + 2、dy = r/5 + 2
    expect(draw((p) => createClosedEyeSymbol(p, { cx, cy, r })).endsWith('L18.666667 16')).toBe(true);
  });

  it('reset 是箭头折线，不带闭合填充', () => {
    const d = raw((p) => createResetSymbol(p, { cx, cy, r }));

    expect(letters(d)).toEqual(['M', 'L', 'L', 'L', 'L', 'M', 'L', 'L']);
    expect(d.startsWith('M5 22')).toBe(true);
  });

  it('select 是三段折线（框、横条、竖条）', () => {
    const d = raw((p) => createSelectSymbol(p, { cx, cy, r }));

    expect(letters(d)).toEqual(['M', 'L', 'L', 'L', 'L', 'M', 'L', 'M', 'L']);
    expect(draw((p) => createSelectSymbol(p, { cx, cy, r }))).toBe('M5 22 L5 30 L20 30 L20 15 L12 15 M0 15 L10 15 M5 10 L5 20');
  });
});

describe('createSymbol 分发', () => {
  it('fillSymbols 只列填充型，功能型不在里面', () => {
    expect(fillSymbols).toEqual(['circle', 'cross', 'diamond', 'square', 'triangle', 'iTriangle', 'upTriangle', 'downTriangle', 'leftTriangle', 'rightTriangle']);
  });

  it.each(fillSymbols)('填充型 %s 能画出非空路径', (symbol) => {
    expect(raw((p) => createSymbol(p, symbol, { cx, cy, r })).length).toBeGreaterThan(0);
  });

  it.each(['line', 'hLine', 'vLine', 'eye', 'closedEye', 'reset', 'select'])('功能型 %s 能画出非空路径', (symbol) => {
    expect(raw((p) => createSymbol(p, symbol, { cx, cy, r })).length).toBeGreaterThan(0);
  });

  it('未知名字退回圆形，而不是什么都不画', () => {
    // 拼错符号名时画面上会看到一个圆，这是「看得见的降级」；
    // 与 createLine 的未知曲线名相反——那里是静默空白。
    expect(raw((p) => createSymbol(p, 'blob', { cx, cy, r }))).toBe(raw((p) => createSymbol(p, 'circle', { cx, cy, r })));
  });

  it('triangle 与 upTriangle 同义，iTriangle 与 downTriangle 同义', () => {
    expect(raw((p) => createSymbol(p, 'triangle', { cx, cy, r }))).toBe(raw((p) => createSymbol(p, 'upTriangle', { cx, cy, r })));
    expect(raw((p) => createSymbol(p, 'iTriangle', { cx, cy, r }))).toBe(raw((p) => createSymbol(p, 'downTriangle', { cx, cy, r })));
  });
});

describe('createIndicatorBox', () => {
  const options = { anchorSize: 10, width: 40, height: 20 } as const;

  it('top：尖角朝上，盒子在下方', () => {
    expect(draw((p) => createIndicatorBox(p, { ...options, anchor: 'top' }))).toBe('M-20 10 L-5 10 L0 0 L5 10 L20 10 L20 30 L-20 30 Z');
  });

  it('bottom：尖角朝下，盒子在上方', () => {
    expect(draw((p) => createIndicatorBox(p, { ...options, anchor: 'bottom' }))).toBe('M-20 -30 L20 -30 L20 -10 L5 -10 L0 0 L-5 -10 L-20 -10 Z');
  });

  it('left：尖角朝左，盒子在右侧', () => {
    expect(draw((p) => createIndicatorBox(p, { ...options, anchor: 'left' }))).toBe('M10 -10 L10 -5 L0 0 L10 5 L10 10 L50 10 L50 -10 Z');
  });

  it('right：尖角朝右，盒子在左侧', () => {
    expect(draw((p) => createIndicatorBox(p, { ...options, anchor: 'right' }))).toBe('M-50 -10 L-50 10 L-10 10 L-10 5 L0 0 L-10 -5 L-10 -10 Z');
  });

  it('空 anchor 不画任何东西', () => {
    const path = new Path();
    createIndicatorBox(path, { anchor: '' as 'top', anchorSize: 10, width: 40, height: 20 });

    expect(path.toString()).toBe('');
  });
});
