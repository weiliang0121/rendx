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
