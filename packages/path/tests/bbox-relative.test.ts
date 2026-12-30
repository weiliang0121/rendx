import { describe, it, expect } from 'vitest';
import { pathBBox } from '../src/main';

/**
 * `pathBBox` 的分词边界。
 *
 * 这类函数只在「真实 path 字符串」上被调用，而真实 path 来自两条路：渲染器写出来的
 * （规整、成对），以及使用者传进来的手写 `d`（可能缺参数、可能只有命令字母）。
 * 下面这几种都是后者——它们以前没有用例，出问题时会静默给出错误的包围盒。
 */
describe('pathBBox 的分词边界', () => {
  it('只有命令字母、没有坐标：给全 0 而不是崩', () => {
    // 缺参数时 num() 在 tokens 用尽后返回 0，包围盒退化成原点
    expect(pathBBox('M')).toEqual([0, 0, 0, 0]);
  });

  it('坐标被截断（M 只给了一个数）：缺的那个按 0 处理', () => {
    expect(pathBBox('M10')).toEqual([10, 0, 10, 0]);
  });

  it('只有 Z 时不产生任何点，返回 null', () => {
    // 「闭合」本身不带来坐标；没有任何绘制点时不该给出 0×0 的盒子
    expect(pathBBox('Z')).toBeNull();
    expect(pathBBox('z')).toBeNull();
  });

  it('未知命令字母被跳过，不吞掉后续坐标', () => {
    expect(pathBBox('M0 0 X5 5 L10 10')).toEqual([0, 0, 10, 10]);
  });
});

describe('pathBBox 的相对命令', () => {
  it('连续 T 和 S 反射上一段同类控制点，相对命令与绝对命令一致', () => {
    expect(pathBBox('M0 0 Q10 20 20 0 T40 0 60 0')).toEqual([0, -20, 60, 20]);
    expect(pathBBox('M0 0 q10 20 20 0 t20 0 20 0')).toEqual([0, -20, 60, 20]);
    expect(pathBBox('M0 0 C5 5 10 20 20 0 S30 0 40 0')).toEqual([0, -20, 40, 20]);
    expect(pathBBox('M0 0 c5 5 10 20 20 0 s10 0 20 0')).toEqual([0, -20, 40, 20]);
  });

  it('换曲线类型、直线和新子路径都中断控制点反射', () => {
    for (const next of ['S30 0 40 0', 'L30 0 T40 0', 'M30 0 T40 0', 'Z t40 0']) {
      expect(pathBBox('M0 0 Q10 20 20 0 ' + next)).toEqual([0, 0, 40, 20]);
    }
  });

  it('弧线按旋转和弦长修正半径，并覆盖大弧远端', () => {
    expect(pathBBox('M10 100 A10 10 0 0 0 170 100Z')![3]).toBeGreaterThanOrEqual(180);
    expect(pathBBox('M50 100 a40 10 90 0 0 20 0Z')![3]).toBeGreaterThanOrEqual(140);
    expect(pathBBox('M0 0 A50 50 0 1 1 10 0')![1]).toBeLessThan(-99);
    expect(pathBBox('M0 0 A50 50 0 1 0 10 0')![3]).toBeGreaterThan(99);
    expect(pathBBox('M0 0 A50 50 0 1010 0')).toEqual(pathBBox('M0 0 A50 50 0 1 0 10 0'));
    expect(pathBBox('M10 20 a0 30 45 0 0 30 40')).toEqual([10, 20, 40, 60]);
    expect(pathBBox('M10 20 A5 10 0 1 1 10 20')).toEqual([10, 20, 10, 20]);
  });

  it('相对 m 之后的隐式 lineto 也按相对处理', () => {
    expect(pathBBox('m10 10 5 5')).toEqual([10, 10, 15, 15]);
  });

  it('相对 s：控制点接在当前点之后', () => {
    // 'M0 0 s 10 10 20 0' → 控制点 (10,10)、终点 (20,0)
    expect(pathBBox('M0 0 s 10 10 20 0')).toEqual([0, 0, 20, 10]);
  });

  it('相对 t：终点是当前点加上偏移', () => {
    expect(pathBBox('M0 0 t 10 10')).toEqual([0, 0, 10, 10]);
  });

  it('相对命令连续出现时各自从上一次的终点起算', () => {
    // m(0,0) → l 累加到 (10,10) → l 再累加到 (30,10)
    expect(pathBBox('m0 0 l10 10 l20 0')).toEqual([0, 0, 30, 10]);
  });
});
