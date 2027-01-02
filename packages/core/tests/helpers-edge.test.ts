import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  // array
  count,
  minBy,
  maxBy,
  sum,
  extent,
  extentBy,
  range,
  ascending,
  descending,
  quantile,
  arrayFromRange,
  // number
  numDelta,
  financial,
  financialFormat,
  // object
  defaultsDeep,
  groupBy,
  flatGroupBy,
  attrOf,
  // string
  lowercase,
  uppercase,
  // guards
  isEmpty,
  isHTMLElement,
  // ticks
  niceForce,
  tickSpec,
  ticks,
  // bisector
  Bisector,
  // bin
  Bin,
  // function
  throttle,
} from '../src/main';

/**
 * 这一组补的是「参数有一半不传」和「数据里有脏值」时的行为。
 * 它们都是公开导出的工具，被 chart 的标度、聚合与 playground 直接调用，
 * 之前的用例只走了最规整的那条路。
 */

describe('array：脏值与可选参数', () => {
  describe('count', () => {
    it('strict（默认）跳过 null / undefined', () => {
      expect(count([1, null, 2, undefined, 3])).toBe(3);
    });

    it('strict=false 时全部计数', () => {
      expect(count([1, null, 2, undefined, 3], false)).toBe(5);
    });

    it('空数组是 0', () => {
      expect(count([])).toBe(0);
    });
  });

  describe('minBy / maxBy 跳过非数值', () => {
    const rows = [{ v: 5 }, { v: Number.NaN }, { v: 'x' as unknown as number }, { v: 2 }];

    it('minBy 忽略 NaN 与非数字，取最小值那一项', () => {
      expect(minBy(rows, (d) => d.v)).toBe(rows[3]);
    });

    it('maxBy 忽略 NaN 与非数字，取最大值那一项', () => {
      expect(maxBy(rows, (d) => d.v)).toBe(rows[0]);
    });
  });

  it('sum / extent / extentBy 都跳过 NaN', () => {
    expect(sum([1, Number.NaN, 2])).toBe(3);
    expect(extent([1, Number.NaN, 5])).toEqual([1, 5]);
    expect(extentBy([{ v: 3 }, { v: Number.NaN }, { v: 9 }], (d) => d.v)).toEqual([{ v: 3 }, { v: 9 }]);
  });

  it('range 只给一个参数时按 [0, stop) 处理', () => {
    // 签名写的是 (start, stop, step?)，实现里支持只给 stop——这是 Python 的老习惯
    const rangeOf = range as unknown as (stop: number) => number[];

    expect(rangeOf(3)).toEqual([0, 1, 2]);
  });

  it('ascending / descending 支持字符串，也把 null 判成不可比', () => {
    expect(['b', 'a'].sort(ascending)).toEqual(['a', 'b']);
    expect(['b', 'a'].sort(descending)).toEqual(['b', 'a']);
    expect(ascending(null, 1)).toBeNaN();
    expect(descending(undefined, 1)).toBeNaN();
  });

  it('quantile 只有一个值时原样返回（不再做插值）', () => {
    expect(quantile([7], 0.5)).toBe(7);
  });

  it('arrayFromRange 只有一个值时给出零宽区间', () => {
    expect(arrayFromRange([5])).toEqual([[5, 5]]);
  });
});

describe('number / string 的可选精度', () => {
  it('numDelta 按数值相减', () => {
    expect(numDelta('3', '1')).toBe(2);
  });

  it('financial 不给精度时原样返回，超出范围时夹在 0–100 位', () => {
    expect(financial(3.14159)).toBe(3.14159);
    expect(financial(1.5, -5)).toBe(2);
    expect(financial(1.5, 1e3)).toBe(1.5);
  });

  it('financialFormat 不给精度时直接字符串化', () => {
    expect(financialFormat(3.14159)).toBe('3.14159');
    expect(financialFormat(1.5, 0)).toBe('2');
  });

  it('lowercase / uppercase 可以只作用一个位置或一段范围', () => {
    expect(lowercase('ABCD', 1)).toBe('AbCD');
    expect(lowercase('ABCD', 1, 3)).toBe('AbcD');
    expect(uppercase('abcd', 1)).toBe('aBcd');
    expect(uppercase('abcd', 1, 3)).toBe('aBCd');
  });
});

describe('object：默认值合并与多级分组', () => {
  it('defaultsDeep 跳过空的 source，不因为数组里有个 undefined 就停下', () => {
    const target = {};
    defaultsDeep(target, [undefined as unknown as Record<string, unknown>, { a: 1 }]);

    expect(target).toEqual({ a: 1 });
  });

  it('defaultsDeep 遇到「已有值不是对象」时把它变成对象再往下合', () => {
    const target: Record<string, unknown> = { a: 1 };
    defaultsDeep(target, [{ a: { b: 2 } }]);

    expect(target).toEqual({ a: { b: 2 } });
  });

  it('groupBy 不给 key 时原样返回数组', () => {
    const data = [{ a: 1 }, { a: 2 }];

    expect(groupBy(data)).toBe(data);
  });

  it('groupBy 多个 key 时逐层分组', () => {
    const data = [
      { t: 'a', u: 'x' },
      { t: 'a', u: 'y' },
      { t: 'b', u: 'x' },
    ];

    expect(Object.keys(groupBy(data, 't', 'u'))).toEqual(['a', 'b']);
    expect(Object.keys((groupBy(data, 't', 'u') as Record<string, Record<string, unknown>>).a)).toEqual(['x', 'y']);
  });

  it('flatGroupBy 把多个 key 拼成一层', () => {
    const data = [
      { t: 'a', u: 'x' },
      { t: 'a', u: 'x' },
      { t: 'b', u: 'y' },
    ];

    expect(Object.keys(flatGroupBy(data, 't', 'u'))).toEqual(['a-x', 'b-y']);
    expect(flatGroupBy(data, 't', 'u')['a-x']).toHaveLength(2);
  });

  it('attrOf 受 undefined / 函数 / 字符串三种取值方式', () => {
    expect(attrOf({ a: 1 }, undefined)).toBeUndefined();
    expect(attrOf({ a: 1 }, (d) => d.a)).toBe(1);
    expect(attrOf({ a: 1 }, 'a')).toBe(1);
  });
});

describe('guards：isEmpty 与 isHTMLElement', () => {
  it('isEmpty 对非空的基本类型返回 false', () => {
    expect(isEmpty(0)).toBe(false);
    expect(isEmpty(false)).toBe(false);
    expect(isEmpty(1)).toBe(false);
  });

  it('isHTMLElement 认元素、不认普通对象', () => {
    expect(isHTMLElement(document.createElement('div'))).toBe(true);
    expect(isHTMLElement({})).toBe(false);
    expect(isHTMLElement(null)).toBe(false);
  });
});

describe('ticks：niceForce 的两种步长方向', () => {
  it('跨度小于 1 时步长为负（表示倒数），结果仍落在整数倍上', () => {
    const [start, stop] = niceForce(0, 0.001, 10);

    expect(start).toBeLessThanOrEqual(0);
    expect(stop).toBeGreaterThanOrEqual(0.001);
    // 结果必须以 1e-4 为单位对齐
    expect(Math.round(start / 1e-4)).toBeCloseTo(start / 1e-4, 6);
  });

  it('正向跨度找不到正好 count 个步长时，会往后补一格再比对', () => {
    const [start, stop] = niceForce(0, 10, 3);

    expect(start).toBeLessThanOrEqual(0);
    expect(stop).toBeGreaterThanOrEqual(10);
    // 3 个步长：0..12 之类，总之正好是 3 的整数倍刻度
    expect((stop - start) % 1).toBe(0);
  });

  it('tickSpec 对小数跨度给出负数步长与倍数', () => {
    const [a, b, inc] = tickSpec(0, 1, 5);

    expect(inc).toBeLessThan(0);
    expect(b).toBeGreaterThan(a);
    expect(ticks(0, 1, 5)).toHaveLength(b - a + 1);
  });

  it('粗步长在区间里一个倍数都没夹到时，会把 count 加倍重算', () => {
    // (4.1-0.1)/1 = 4 → 步长取 5，而 [0.1, 4.1] 里一个 5 的倍数都没有（0 < 1）
    // → 递归一次，count 加倍后步长降到 2
    const [a, b, inc] = tickSpec(0.1, 4.1, 1);

    expect(inc).toBe(2);
    expect([a, b]).toEqual([1, 2]);
    expect(b).toBeGreaterThanOrEqual(a);
  });
});

describe('Bisector：自反性检查挡住不可比的值', () => {
  it('x 自身不可比（NaN）时 left / right 都直接返回 hi', () => {
    const bisect = new Bisector();
    const arr = [1, 2, 3];

    expect(bisect.left(arr, Number.NaN)).toBe(arr.length);
    expect(bisect.right(arr, Number.NaN)).toBe(arr.length);
  });

  it('center 在 field 存在且靠右时退一格', () => {
    const bisect = new Bisector().setField((d: unknown) => (d as { v: number }).v);
    const arr = [{ v: 0 }, { v: 10 }, { v: 20 }];

    // 10 与 20 之间取靠左的那一项（x 与 field 的返回值同类型：number）
    expect(bisect.center(arr, 12)).toBe(1);
    expect(bisect.center(arr, 8)).toBe(0);
  });
});

describe('Bin：三种阈值来源与两种步长方向', () => {
  const data = [1, 2, 3, 4, 5, 6, 7, 8];

  it('setValue / setDomain / setThresholds 都可链式调用', () => {
    const bin = new Bin();

    expect(bin.setValue((d) => d)).toBe(bin);
    expect(bin.setDomain([0, 10])).toBe(bin);
    expect(bin.setThresholds(4)).toBe(bin);
  });

  it('阈值给数组时按给定切分，步长走二分查找那条路', () => {
    const bin = new Bin().setThresholds([3, 6]);
    const bins = bin.bin(data);

    expect(bins.map((b) => b.x1)).toEqual([3, 6, 8]);
    expect(bins.map((b) => b.length)).toEqual([2, 3, 3]);
  });

  it('阈值给数字时按数量分箱，每个点都落在某一箱里', () => {
    const bins = new Bin().setThresholds(3).bin(data);
    const total = bins.reduce((n, b) => n + b.length, 0);

    expect(total).toBe(data.length);
    expect(bins[0].x0).toBeLessThanOrEqual(1);
    expect(bins[bins.length - 1].x1).toBeGreaterThanOrEqual(8);
  });

  it('按访问器取值的对象数组也能分箱', () => {
    const rows = data.map((v) => ({ v }));
    const bins = new Bin()
      .setValue((d) => (d as { v: number }).v)
      .setThresholds([4])
      .bin(rows);

    expect(bins[0]).toHaveLength(3);
    expect(bins[1]).toHaveLength(5);
  });

  it('跨度小于 1 时步长为负，边界点归到右侧那一箱', () => {
    const bins = new Bin().setThresholds(5).bin([0.1, 0.2, 0.3, 0.4]);

    expect(bins.reduce((n, b) => n + b.length, 0)).toBe(4);
  });

  it('极小步长按实际刻度分箱，内部边界归右箱，域末端归末箱', () => {
    const values = [1e-310, 1.5e-310, 2e-310, 2.5e-310, 3e-310];
    const bins = new Bin().setDomain([1e-310, 3e-310]).setThresholds(4).bin(values);

    expect(bins.map((b) => [...b])).toEqual([[], [1e-310], [1.5e-310], [2e-310], [2.5e-310, 3e-310]]);
    const auto = new Bin().setThresholds(4).bin(values);
    expect(auto.map((b) => [...b])).toEqual([[], ...values.map((v) => [v])]);
    expect(auto[auto.length - 1].x1).toBeGreaterThan(3e-310);
  });

  it('显式 domain 比数据更宽时，两端的空箱也保留', () => {
    const bins = new Bin().setDomain([0, 100]).setThresholds([50]).bin(data);

    expect(bins).toHaveLength(2);
    expect(bins[0]).toHaveLength(8);
    expect(bins[1]).toHaveLength(0);
  });

  it('显式 domain + 数值阈值：落在域末尾的那个刻度被丢掉', () => {
    // domain 已给定就不再 nice()，ticks(0,100,3) 的末位正好等于 100，于是它被 pop 掉；
    // 而首位的 0 与 domain 起点重合，会多出一只零宽的箱子——这是给定 domain 的代价，
    // 想要没有空箱就把 domain 收紧到数据范围
    const bins = new Bin().setDomain([0, 100]).setThresholds(3).bin(data);

    expect(bins.map((b) => [b.x0, b.x1])).toEqual([
      [0, 0],
      [0, 50],
      [50, 100],
    ]);
  });

  it('非数组输入给空结果', () => {
    expect(new Bin().bin(null as unknown as number[])).toEqual([]);
  });
});

describe('throttle：冷却期内的第二次调用会换掉排队的定时器', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('同一冷却期内连按三次，只有最后一次会执行', () => {
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    // 首次调用时 now - last === 0，也在冷却期内：先排队
    throttled('a');
    expect(fn).not.toHaveBeenCalled();

    // 冷却期内连按：每次把上一次排队的定时器清掉重排
    vi.advanceTimersByTime(10);
    throttled('b');
    vi.advanceTimersByTime(10);
    throttled('c');
    vi.advanceTimersByTime(200);

    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenLastCalledWith('c');
  });

  it('冷却期过后立刻执行，不再排队', () => {
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    throttled('a');
    vi.advanceTimersByTime(200);
    expect(fn).toHaveBeenCalledTimes(1);

    // 距上次执行已超过冷却期
    throttled('b');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenLastCalledWith('b');
  });
});

describe('图表宿主的输入与运行环境', () => {
  it('没有 HTMLElement 全局变量时能正常判定', () => {
    vi.stubGlobal('HTMLElement', undefined);
    try {
      expect(isHTMLElement({})).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([groupBy, flatGroupBy])('分类名称可以和对象内置属性重名', (group) => {
    const data = [{ name: 'constructor' }, { name: 'toString' }, { name: 'constructor' }];
    const result = group(data, 'name');
    expect(Object.keys(result)).toEqual(['constructor', 'toString']);
    expect(result.constructor).toEqual([data[0], data[2]]);
  });
});
