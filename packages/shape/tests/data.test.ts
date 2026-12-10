import { describe, expect, it } from 'vitest';
import { Path } from '@weiliang0121/rendx-path';
import { createArea, createBoxX, createBoxY, createLine, createSegmentArea, createSegmentLine } from '../src/main';

const draw = (fn: (path: Path) => void) => {
  const path = new Path();
  fn(path);
  return path.toString().trim();
};

describe('createLine', () => {
  const points: [number, number][] = [
    [0, 0],
    [10, 5],
    [20, 0],
  ];

  it('linear 依次连线', () => {
    expect(draw((p) => createLine(p, { points }))).toBe('M0 0 L10 5 L20 0');
  });

  it('closed 在末尾补 Z', () => {
    expect(draw((p) => createLine(p, { points, closed: true }))).toBe('M0 0 L10 5 L20 0 Z');
  });

  it('只有一个点时补 Z，画成一个点而不是空路径', () => {
    expect(draw((p) => createLine(p, { points: [[3, 4]] }))).toBe('M3 4 Z');
  });

  it('曲线名走 curveMap 里的实现', () => {
    // step 在每两点之间插入水平段
    expect(draw((p) => createLine(p, { points, curve: 'step' }))).toBe('M0 0 L5 0 L5 5 L10 5 L15 5 L15 0 L20 0');
  });

  it('未知曲线名不写任何命令：路径保持为空，而不是画一条直线', () => {
    // 这是「拼错曲线名」唯一的症状——不报错、也不画。
    // 之所以钉住它：若哪天改成静默降级为 linear，这里会立刻失败。
    const path = new Path();
    createLine(path, { points, curve: 'smooth' });

    expect(path.toString()).toBe('');
  });
});

describe('createSegmentLine', () => {
  it('每段各自起笔（各有自己的 M）', () => {
    const d = draw((p) =>
      createSegmentLine(p, {
        segments: [
          [
            [0, 0],
            [10, 0],
          ],
          [
            [20, 0],
            [30, 0],
          ],
        ],
      }),
    );

    expect(d).toBe('M0 0 L10 0 M20 0 L30 0');
  });

  it('closed 只在整个末尾补一次 Z', () => {
    const d = draw((p) =>
      createSegmentLine(p, {
        segments: [
          [
            [0, 0],
            [10, 0],
          ],
          [
            [20, 0],
            [30, 0],
          ],
        ],
        closed: true,
      }),
    );

    expect(d.match(/Z/g)).toHaveLength(1);
    expect(d.endsWith('Z')).toBe(true);
  });

  it('空分段列表什么都不画', () => {
    expect(draw((p) => createSegmentLine(p, { segments: [] }))).toBe('');
  });
});

describe('createArea', () => {
  const upper: [number, number][] = [
    [0, 0],
    [10, 5],
    [20, 0],
  ];
  const lower: [number, number][] = [
    [0, 10],
    [10, 15],
    [20, 10],
  ];

  it('上边界正走、下边界倒走，两端连起来闭合', () => {
    expect(draw((p) => createArea(p, { upperPoints: upper, lowerPoints: lower }))).toBe('M0 0 L10 5 L20 0 L20 10 L10 15 L0 10 Z');
  });

  it('同一个 points 复用两次，画出来完全一样', () => {
    // 之前下边界用 lowerPoints.reverse() 原地反转：把调用方手里的数组翻过来，
    // 第二次画方向就反了（引擎的 AreaShape 正是复用同一批数组）。
    const lowerCopy = [...lower];
    const first = draw((p) => createArea(p, { upperPoints: upper, lowerPoints: lowerCopy }));
    const second = draw((p) => createArea(p, { upperPoints: upper, lowerPoints: lowerCopy }));

    expect(second).toBe(first);
    expect(lowerCopy).toEqual(lower);
  });

  it('上下边界可以各用不同曲线', () => {
    const d = draw((p) => createArea(p, { upperPoints: upper, lowerPoints: lower, upperCurve: 'step', lowerCurve: 'linear' }));

    // 上边界被 step 拆出折点，下边界仍是直线
    expect(d.startsWith('M0 0 L5 0 L5 5')).toBe(true);
    expect(d.endsWith('L20 10 L10 15 L0 10 Z')).toBe(true);
  });

  it('未知曲线名不写命令，但收尾的 L 与 Z 仍会写进去', () => {
    // 与 createLine 的「什么都不写」不同：这里先读下边界的最后一个点。
    // 现状如此，钉住以免被误当成两条路径都空。
    expect(draw((p) => createArea(p, { upperPoints: upper, lowerPoints: lower, curve: 'smooth' }))).toBe('L20 10 Z');
  });
});

describe('createSegmentArea', () => {
  it('逐段画，段数取上下边界的较小值', () => {
    const d = draw((p) =>
      createSegmentArea(p, {
        upperSegments: [
          [
            [0, 0],
            [10, 0],
          ],
          [
            [20, 0],
            [30, 0],
          ],
        ],
        lowerSegments: [
          [
            [0, 5],
            [10, 5],
          ],
        ],
      }),
    );

    expect(d).toBe('M0 0 L10 0 L10 5 L0 5 Z');
  });

  it('重复调用稳定，且不改写坐标数组', () => {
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
    const first = draw((p) => createSegmentArea(p, { upperSegments, lowerSegments }));
    const second = draw((p) => createSegmentArea(p, { upperSegments, lowerSegments }));

    expect(second).toBe(first);
    expect(lowerSegments[0]).toEqual([
      [0, 5],
      [10, 5],
    ]);
  });

  it('空分段什么都不画', () => {
    expect(draw((p) => createSegmentArea(p, { upperSegments: [], lowerSegments: [] }))).toBe('');
  });
});

describe('createBoxX（垂直箱线）', () => {
  const options = { cx: 30, minY: 10, maxY: 90, q1Y: 30, q2Y: 50, q3Y: 70, x: 20, y: 10, width: 20, height: 80 };

  it('箱体 + 两根须 + 三条横线', () => {
    expect(draw((p) => createBoxX(p, options))).toBe('M20 10 H40 V90 H20 Z M30 90 V70 M30 10 V30 M20 90 H40 M20 50 H40 M20 10 H40');
  });

  it('先 clear 再画：复用一个 Path 不会叠出上一个箱', () => {
    const path = new Path();
    path.M(0, 0).L(1, 1);
    createBoxX(path, options);

    expect(path.toString().trim()).toBe('M20 10 H40 V90 H20 Z M30 90 V70 M30 10 V30 M20 90 H40 M20 50 H40 M20 10 H40');
  });
});

describe('createBoxY（水平箱线）', () => {
  const options = { cy: 50, minX: 10, maxX: 90, q1X: 30, q2X: 50, q3X: 70, x: 10, y: 20, width: 80, height: 20 };

  it('箱体 + 两根须 + 三条竖线', () => {
    expect(draw((p) => createBoxY(p, options))).toBe('M10 20 H90 V40 H10 Z M90 50 H70 M10 50 H30 M90 20 V40 M50 20 V40 M10 20 V40');
  });

  it('同样先 clear', () => {
    const path = new Path();
    path.M(0, 0).L(1, 1);
    createBoxY(path, options);

    expect(path.toString().trim().startsWith('M10 20')).toBe(true);
    expect(path.toString()).not.toContain('L1 1');
  });
});
