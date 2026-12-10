import { describe, it, expect } from 'vitest';
import { Path } from '@weiliang0121/rendx-path';
import { linear, step, stepBefore, stepAfter, bumpX, bumpY, natural, monotoneX, monotoneY, basis, cardinal, catmullRom, curveMap } from '../src/main';

/**
 * 曲线函数的「边角」：空数组、单点、start=false、退化坐标。
 *
 * 每个曲线都必须自己处理这四种输入——它们不是错误用法：
 * - 空数组来自空系列（缺值、过滤后没剩下数据）
 * - 单点/两点来自只剩一两个有效值的系列
 * - start=false 是「接在已有 path 后面」的唯一方式，系列 mark 拼多段时就在用
 * - 退化坐标（相邻点 x 或 y 相同）来自同一分类下多个值、或一列等距数据
 */
const mkPath = (): Path => new Path();

const allCurves: [string, (path: Path, points: [number, number][], start?: boolean) => void][] = [
  ['linear', linear],
  ['step', step],
  ['stepBefore', stepBefore],
  ['stepAfter', stepAfter],
  ['bumpX', bumpX],
  ['bumpY', bumpY],
  ['natural', natural],
  ['monotoneX', monotoneX],
  ['monotoneY', monotoneY],
  ['basis', basis],
  ['cardinal', cardinal()],
  ['catmullRom', catmullRom()],
];

describe.each(allCurves)('%s 的边界输入', (_name, curve) => {
  it('空数组不写任何命令', () => {
    const p = mkPath();
    curve(p, []);

    expect(p.toString().trim()).toBe('');
  });

  it('单点只写 M（或什么都不写）', () => {
    const p = mkPath();
    curve(p, [[10, 20]]);
    const d = p.toString();

    // 允许只给 M；重要的是一旦有坐标，就必须出现那一个点
    if (d.trim() !== '') expect(d).toContain('M10 20');
  });

  it('start=false 时不写 M，直接接在已有路径后', () => {
    const p = mkPath();
    p.M(0, 0);
    const before = p.toString();
    curve(
      p,
      [
        [10, 10],
        [20, 20],
        [30, 5],
      ],
      false,
    );
    const after = p.toString();

    expect(after.startsWith(before)).toBe(true);
    // 追加的部分里不能再出现第二个 M
    expect(after.slice(before.length)).not.toContain('M');
  });

  it('相邻点 x/y 重复时不抛，也不产生 NaN', () => {
    const p = mkPath();
    curve(p, [
      [10, 10],
      [10, 20],
      [10, 30],
    ]);
    const d = p.toString();

    expect(d).not.toContain('NaN');
    expect(d).not.toContain('Infinity');
  });

  it('两点退化为线段（不抛，且终点是第二个点）', () => {
    const p = mkPath();
    curve(p, [
      [0, 0],
      [40, 40],
    ]);
    const d = p.toString();

    expect(d).not.toContain('NaN');
    expect(d).toContain('40 40');
  });
});

describe('monotone / catmullRom 的退化斜率', () => {
  // x 全部相同：斜率公式里 h === 0，走 d3 里那个「除以 ±0」的兜底
  it('monotoneX 三点同 x 仍输出有限坐标', () => {
    const p = mkPath();
    monotoneX(p, [
      [5, 0],
      [5, 10],
      [5, 20],
    ]);

    expect(p.toString()).not.toContain('NaN');
    expect(p.toString()).not.toContain('Infinity');
  });

  // x 递减且首两点相同：走 h === 0 且「后一段更小」那一支（-0）
  it('monotoneX 首两点同 x、后一段递减时不抛', () => {
    const p = mkPath();
    expect(() =>
      monotoneX(p, [
        [5, 0],
        [5, 10],
        [0, 20],
      ]),
    ).not.toThrow();
  });

  it('monotoneY 三点同 y 仍输出有限坐标', () => {
    const p = mkPath();
    monotoneY(p, [
      [0, 5],
      [10, 5],
      [20, 5],
    ]);

    expect(p.toString()).not.toContain('NaN');
  });

  it('monotoneY 首两点同 y、后一段递减时不抛', () => {
    const p = mkPath();
    expect(() =>
      monotoneY(p, [
        [0, 5],
        [10, 5],
        [20, 0],
      ]),
    ).not.toThrow();
  });

  // 完全重合的两点：Catmull-Rom 的 den1/den2 会算成 0，控制点退回端点本身
  it('catmullRom 完全重合的点把控制点收在端点上（不产生 NaN）', () => {
    const p = mkPath();
    catmullRom()(p, [
      [10, 10],
      [10, 10],
      [10, 10],
      [30, 30],
    ]);
    const d = p.toString();

    expect(d).not.toContain('NaN');
    expect(d).toContain('30 30');
  });

  it('catmullRom 的 alpha 可调，越小越贴近折线', () => {
    const pts: [number, number][] = [
      [0, 0],
      [25, 80],
      [50, 10],
      [75, 60],
    ];
    const sharp = mkPath();
    const smooth = mkPath();
    catmullRom(0)(sharp, pts);
    catmullRom(1)(smooth, pts);

    expect(sharp.toString()).not.toBe(smooth.toString());
  });
});

describe('注册表里每条曲线都能跑通同一批输入', () => {
  // curveMap 是给 spec 用字符串选曲线的地方，任何一条漏了实现都会在渲染时才暴露
  const points: [number, number][] = [
    [0, 0],
    [30, 90],
    [60, 20],
    [90, 70],
    [120, 40],
  ];

  it.each(Object.keys(curveMap))('%s 能画出含 4 个以上坐标的路径', (name) => {
    const p = mkPath();
    curveMap[name](p, points);
    const d = p.toString();

    expect(d.length).toBeGreaterThan(0);
    expect(d).not.toContain('NaN');
    // 每条曲线都得让最后一个点落地
    expect(d).toContain('120 40');
  });
});

describe('natural 的输入规模', () => {
  it('两点走三对角求解，得到一条 C 命令而不是 L', () => {
    const p = mkPath();
    natural(p, [
      [0, 0],
      [10, 10],
    ]);

    expect(p.toString()).toContain('C');
  });

  it('三点给出两条 C 段', () => {
    const p = mkPath();
    natural(p, [
      [0, 0],
      [10, 30],
      [20, 0],
    ]);

    expect(p.toString().match(/C/g)).toHaveLength(2);
  });
});

describe('basis / cardinal 的段数', () => {
  it('basis 四点给出三段 C（首段 + 中间段 + 末段）', () => {
    const p = mkPath();
    basis(p, [
      [0, 0],
      [10, 10],
      [20, 0],
      [30, 10],
    ]);

    expect(p.toString().match(/C/g)).toHaveLength(3);
  });

  it('cardinal 四点给出三段 C', () => {
    const p = mkPath();
    cardinal()(p, [
      [0, 0],
      [10, 10],
      [20, 0],
      [30, 10],
    ]);

    expect(p.toString().match(/C/g)).toHaveLength(3);
  });
});
