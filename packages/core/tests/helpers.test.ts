import { afterEach, describe, expect, it, vi } from 'vitest';
import { compose, debounce, identity, throttle, uid, uid8 } from '../src/helpers/function';
import { quickselect } from '../src/helpers/quick-select';
import { nice, niceForce, tickIncrement, tickSpec, tickStep, ticks } from '../src/helpers/ticks';
import { Bisector } from '../src/helpers/bisector';

afterEach(() => {
  vi.useRealTimers();
});

describe('uid', () => {
  it('是 36 位的 UUID v4 形状', () => {
    const id = uid();

    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('两次调用不会撞', () => {
    expect(uid()).not.toBe(uid());
  });

  it('uid8 是前 8 位，可当短 id 用', () => {
    expect(uid8()).toHaveLength(8);
    expect(uid8()).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe('identity / compose', () => {
  it('identity 原样返回', () => {
    expect(identity(3)).toBe(3);
    const obj = { a: 1 };
    expect(identity(obj)).toBe(obj);
  });

  it('compose 从左到右依次执行', () => {
    const f = compose(
      (x: number) => x + 1,
      (x: number) => x * 2,
      (x: number) => `v=${x}`,
    );

    // 先 +1 再 *2 再拼字符串（若顺序反了会得到 v=7）
    expect(f(3)).toBe('v=8');
  });

  it('compose 空参数时是恒等', () => {
    expect(compose()(5)).toBe(5);
  });
});

describe('debounce', () => {
  it('连续调用只执行最后一次，参数也取最后一次的', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = debounce(fn, 50);

    debounced('a');
    debounced('b');
    debounced('c');
    expect(fn).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);

    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('c');
  });

  it('间隔够久的两次调用都会执行', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = debounce(fn, 20);

    debounced(1);
    vi.advanceTimersByTime(20);
    debounced(2);
    vi.advanceTimersByTime(20);

    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('throttle', () => {
  it('冷却期内的调用合并成一次，落在定时器里', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    // 第一次调用时 last 还是 0，与当前时间差为 0 → 走「稍后执行」分支
    throttled('first');
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('first');
  });

  it('冷却期过后立刻执行，不再排队', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const throttled = throttle(fn, 50);

    throttled(1);
    vi.advanceTimersByTime(50);
    fn.mockClear();

    // 此时 now 已经走过 50ms，满足 now - last >= delay
    throttled(2);

    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(2);
  });

  it('返回的定时器句柄可以被清理，不会在 clearTimeout 后仍触发', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const throttled = throttle(fn, 100);

    const timer = throttled(1);
    vi.clearAllTimers();
    vi.advanceTimersByTime(200);

    expect(timer).toBeTruthy();
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('quickselect', () => {
  const sortedAround = (arr: number[], k: number) => {
    const pivot = arr[k];
    for (let i = 0; i < k; i++) expect(arr[i]).toBeLessThanOrEqual(pivot);
    for (let i = k + 1; i < arr.length; i++) expect(arr[i]).toBeGreaterThanOrEqual(pivot);
  };

  it('把第 k 小的元素放到位置 k 上', () => {
    const arr = [7, 1, 5, 3, 9, 2];

    quickselect(arr, 2);

    expect(arr[2]).toBe(3);
    sortedAround(arr, 2);
  });

  it('k 超出范围时原样返回，不做任何重排', () => {
    const arr = [3, 1, 2];

    expect(quickselect(arr, 9)).toBe(arr);
    expect(arr).toEqual([3, 1, 2]);
  });

  it('长数组会走抽样分支（跨度大于 600）', () => {
    const arr = Array.from({ length: 1500 }, (_, i) => (i * 7919) % 1500);
    quickselect(arr, 700);

    expect(arr[700]).toBe(700);
    sortedAround(arr, 700);
  });

  it('可以传自定义比较函数（降序）', () => {
    const arr = [1, 5, 3];
    quickselect(arr, 1, 0, Infinity, (a, b) => b - a);

    // 降序下第 2 小（下标 1）是中间值
    expect(arr[1]).toBe(3);
  });

  it('二分区间 [l, r] 只在给定范围内选择', () => {
    const arr = [9, 9, 5, 1, 9];

    quickselect(arr, 2, 2, 3);

    expect(arr[2]).toBe(1);
  });
});

describe('ticks', () => {
  it('tickIncrement 给出 1/2/5 × 10^k 的步长（小跨度用负值表示倒数）', () => {
    expect(tickIncrement(0, 10, 5)).toBe(2);
    expect(tickIncrement(0, 100, 10)).toBe(10);
    // 跨度小于 1 时返回的是「步长的倒数再取负」：-10 意思是步长 0.1
    expect(tickIncrement(0, 1, 10)).toBe(-10);
  });

  it('tickStep 把负指数翻成正的步长，并保留方向', () => {
    expect(tickStep(0, 1, 10)).toBeCloseTo(0.1, 12);
    // 反向区间得到负步长
    expect(tickStep(10, 0, 5)).toBe(-2);
  });

  it('nice 把两端扩到整数步长上', () => {
    expect(nice(1.2, 9.8, 5)).toEqual([0, 10]);
    expect(nice(0, 1, 10)).toEqual([0, 1]);
  });

  it('niceForce 保证结果正好落在 count 个步长上', () => {
    const [start, stop] = niceForce(1.2, 9.8, 5);

    expect((stop - start) / 2).toBeCloseTo(5, 6);
  });

  it('tickSpec 返回 [起点倍数, 终点倍数, 步长]', () => {
    expect(tickSpec(0, 10, 5)).toEqual([0, 5, 2]);
  });

  it('ticks 给出等距刻度', () => {
    expect(ticks(0, 10, 5)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it('ticks 支持小数步长', () => {
    const values = ticks(0, 1, 5);

    expect(values).toHaveLength(6);
    values.forEach((v, i) => expect(v).toBeCloseTo(i * 0.2, 9));
  });

  it('步长的倒数溢出时仍可生成正向和反向刻度，端点不丢失', () => {
    const values = [1e-310, 1.5e-310, 2e-310, 2.5e-310, 3e-310];
    expect(tickIncrement(1e-310, 3e-310, 4)).toBe(5e-311);
    expect(tickStep(3e-310, 1e-310, 4)).toBe(-5e-311);
    expect(tickSpec(1e-310, 3e-310, 4)).toEqual([2, 6, 5e-311]);
    expect(ticks(1e-310, 3e-310, 4)).toEqual(values);
    expect(ticks(3e-310, 1e-310, 4)).toEqual([...values].reverse());
    expect(ticks(-1e-308, 1e-308, 4)).toEqual([-1e-308, -5e-309, 0, 5e-309, 1e-308]);
    expect(nice(1.03e-310, 2.95e-310, 4)).toEqual([1e-310, 3e-310]);
    expect(niceForce(1e-310, 3e-310, 4)).toEqual([1e-310, 3e-310]);
  });

  it('相邻浮点数之间不插入重复刻度，步长无法推进时停止扩展', () => {
    const unit = Number.MIN_VALUE;
    expect(ticks(0, unit, 5)).toEqual([0, unit]);
    expect(ticks(-unit, unit, 10)).toEqual([-unit, 0, unit]);
    const next = 1.0000000000000001e-307;
    expect(ticks(1e-307, next, 5)).toEqual([1e-307, next]);
    expect(ticks(next, 1e-307, 1)).toEqual([next, 1e-307]);
    expect(nice(1e-307, next, 1)).toEqual([1e-307, next]);
    expect(ticks(1e-307, 1.0000000000000005e-307, 5)).toEqual([1e-307, next, 1.0000000000000003e-307, 1.0000000000000005e-307]);
    const values = ticks(1e-307, 1.0000000000000015e-307, 15);
    expect(values.every((v, i) => i === 0 || v > values[i - 1])).toBe(true);
    expect(niceForce(0, 0, 5)).toEqual([0, 0]);
    expect(niceForce(0, unit, Infinity)).toEqual([0, unit]);
    expect(ticks(0, unit, Infinity)).toEqual([]);
  });

  it('接近最小数时仍保留步长整数倍上的端点，排除范围外的刻度', () => {
    expect(tickSpec(0, 1e-323, 1)).toEqual([0, 1, 1e-323]);
    expect(ticks(0, 3e-323, 3)).toEqual([0, 1e-323, 2e-323, 3e-323]);
    expect(ticks(-1e-323, -3e-323, 2)).toEqual([-1e-323, -2e-323, -3e-323]);
    expect(ticks(Number.MIN_VALUE, 2.5e-323, 2)).toEqual([1e-323, 2e-323]);
  });

  it('倒数仍可表示时，刻度不越界，取整后的区间仍覆盖原值', () => {
    const start = 5e-293;
    const end = 5.0000000000000014e-293;
    for (const [lo, hi] of [
      [start, end],
      [-end, -start],
    ]) {
      expect(tickIncrement(lo, hi, 1)).toBe(-1e308);
      const values = ticks(lo, hi, 1);
      expect(values.length).toBeGreaterThan(0);
      expect(values.every((v) => lo <= v && v <= hi)).toBe(true);
      expect(ticks(hi, lo, 1)).toEqual([...values].reverse());
      for (const round of [nice, niceForce]) {
        const [low, high] = round(lo, hi, 1);
        expect(low).toBeLessThanOrEqual(lo);
        expect(high).toBeGreaterThanOrEqual(hi);
      }
    }
  });

  it('start 与 end 相同时只给一个刻度', () => {
    expect(ticks(5, 5, 3)).toEqual([5]);
  });

  it('反向区间得到反向排列的刻度', () => {
    expect(ticks(10, 0, 5)).toEqual([10, 8, 6, 4, 2, 0]);
  });

  it('count < 1 时没有刻度', () => {
    expect(ticks(0, 10, 0)).toEqual([]);
  });
});

describe('Bisector', () => {
  const arr = [1, 3, 3, 5, 9];

  it('left 找第一个不小于 x 的位置（重复值取最左）', () => {
    const b = new Bisector();

    expect(b.left(arr, 3)).toBe(1);
    expect(b.left(arr, 4)).toBe(3);
    expect(b.left(arr, 0)).toBe(0);
    expect(b.left(arr, 100)).toBe(5);
  });

  it('right 找第一个大于 x 的位置（重复值取最右之后）', () => {
    const b = new Bisector();

    expect(b.right(arr, 3)).toBe(3);
    expect(b.right(arr, 4)).toBe(3);
  });

  it('center 取靠近中间的那个', () => {
    const b = new Bisector();

    // 2 落在 1 与 3 之间，离 1 更近 → 返回下标 0
    expect(b.center(arr, 2)).toBe(0);
    // 4 落在 3 与 5 之间，离 3 更近 → 下标 2 是左边的那个 3 之后的 5？取左边界
    expect(b.center(arr, 4)).toBe(2);
  });

  it('fromField 按字段取值', () => {
    const b = Bisector.fromField((d: unknown) => (d as { v: number }).v);
    const list = [{ v: 1 }, { v: 4 }, { v: 8 }];

    expect(b.left(list, 4)).toBe(1);
  });

  it('fromCompare 自定义比较（降序数据）', () => {
    const b = Bisector.fromCompare((a, b) => (b as number) - (a as number));
    const desc = [9, 5, 3, 1];

    expect(b.left(desc, 5)).toBe(1);
  });

  it('自定义比较函数拿不到可靠的自反性，退化时返回 lo 而不是死循环', () => {
    // setOrder 对非内置比较函数不信任，checkReflexivity 换成恒 0；
    // 于是 compare 返回值全为 NaN 时二分总往左收，最后停在 lo
    const b = Bisector.fromCompare(() => NaN);

    expect(b.left(arr, 3)).toBe(0);
    expect(b.right(arr, 3)).toBe(0);
  });
});
