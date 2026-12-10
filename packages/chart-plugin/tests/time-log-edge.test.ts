import { describe, expect, it } from 'vitest';

import { logScale, timeInterval } from '../src/main';

/**
 * 这两个模块是「小工具，但算错没人报」的典型：
 * - 时间间隔的 `range()` / `offset(负值)` / `every(非正数)` 都还没人用过；
 * - 对数标度的 `base` 分支（2 / e / 任意底）与反向域、负域只在别的用例里被顺带扫过。
 *
 * 它们都是纯函数，错了的表现是刻度落在奇怪的位置上，而不是抛错。
 */

const iso = (d: Date) => d.toISOString();
const at = (s: string) => new Date(s).getTime();

describe('timeInterval：range 与 offset 的边界', () => {
  it('range 给出 [start, stop) 内的所有边界，且含起点所在的那个边界', () => {
    const day = timeInterval('day');
    const values = day.range(at('2024-03-05T12:00:00.000Z'), at('2024-03-09T00:00:00.000Z'));

    expect(values.map(iso)).toEqual(['2024-03-06T00:00:00.000Z', '2024-03-07T00:00:00.000Z', '2024-03-08T00:00:00.000Z']);
  });

  it('range 起点正好在边界上时不跳过它（先 ceil 再判小于 stop）', () => {
    const day = timeInterval('day');
    const values = day.range(at('2024-03-05T00:00:00.000Z'), at('2024-03-07T00:00:00.000Z'));

    expect(values.map(iso)).toEqual(['2024-03-05T00:00:00.000Z', '2024-03-06T00:00:00.000Z']);
  });

  it('range 的 stop 不大于 start 时给空数组', () => {
    const day = timeInterval('day');

    expect(day.range(at('2024-03-09T00:00:00.000Z'), at('2024-03-05T00:00:00.000Z'))).toEqual([]);
  });

  it('range 在 every(2) 上只给每隔一个的边界（月：1/3/5…）', () => {
    const every2 = timeInterval('month').every(2);
    const values = every2.range(at('2024-01-15T00:00:00.000Z'), at('2024-06-01T00:00:00.000Z'));

    // range 从「不早于起点的第一个边界」开始：1 月 15 日之后是 3 月 1 日（1 月的边界已过）
    expect(values.map((v) => v.toISOString().slice(0, 7))).toEqual(['2024-03', '2024-05']);
  });

  it('offset 可以给负值往回走', () => {
    const day = timeInterval('day');

    expect(iso(day.offset(new Date('2024-03-05T00:00:00.000Z'), -2))).toBe('2024-03-03T00:00:00.000Z');
  });

  it('offset 默认走一步', () => {
    const hour = timeInterval('hour');

    expect(iso(hour.offset(new Date('2024-03-05T10:00:00.000Z')))).toBe('2024-03-05T11:00:00.000Z');
  });

  it('every(2) 之后 offset(1) 跳到下一个匹配边界', () => {
    const every2 = timeInterval('hour').every(2);

    expect(iso(every2.offset(new Date('2024-03-05T00:00:00.000Z')))).toBe('2024-03-05T02:00:00.000Z');
  });

  it('every 的非法值退回 step = 1', () => {
    const hour = timeInterval('hour');

    expect(hour.every(0).step).toBe(1);
    expect(hour.every(-3).step).toBe(1);
    expect(hour.every(Number.NaN).step).toBe(1);
    expect(hour.every(1).step).toBe(1);
    expect(hour.every(6).step).toBe(6);
  });

  it('count 在 every(step) 下按步长折算并向下取整', () => {
    const every3 = timeInterval('month').every(3);

    // 1 月 1 日 → 12 月 1 日是 11 个月，按 3 个月一步 → 3
    expect(every3.count(at('2024-01-01T00:00:00.000Z'), at('2024-12-01T00:00:00.000Z'))).toBe(3);
    // 不足一步时给 0
    expect(every3.count(at('2024-01-01T00:00:00.000Z'), at('2024-02-15T00:00:00.000Z'))).toBe(0);
  });

  it('每个单位的 floor 都落在自己的自然边界上', () => {
    const t = at('2024-03-05T10:34:56.789Z');

    expect(iso(timeInterval('millisecond').floor(t))).toBe('2024-03-05T10:34:56.789Z');
    expect(iso(timeInterval('second').floor(t))).toBe('2024-03-05T10:34:56.000Z');
    expect(iso(timeInterval('minute').floor(t))).toBe('2024-03-05T10:34:00.000Z');
    expect(iso(timeInterval('hour').floor(t))).toBe('2024-03-05T10:00:00.000Z');
    expect(iso(timeInterval('day').floor(t))).toBe('2024-03-05T00:00:00.000Z');
    expect(iso(timeInterval('month').floor(t))).toBe('2024-03-01T00:00:00.000Z');
    expect(iso(timeInterval('year').floor(t))).toBe('2024-01-01T00:00:00.000Z');
  });

  it('每个单位的 offset 都走日历（月/年不是固定长度）', () => {
    const leap = at('2024-01-31T00:00:00.000Z');

    // 1 月 31 日 + 1 个月 → 2 月 1 日（落到下个月的 1 号，不是 3 月 2 日）
    expect(iso(timeInterval('month').offset(leap))).toBe('2024-02-01T00:00:00.000Z');
    expect(iso(timeInterval('year').offset(leap))).toBe('2025-01-01T00:00:00.000Z');
  });

  it('毫秒单位的 field 是 null，every 按「距 epoch 的第几个」判断', () => {
    const every2 = timeInterval('millisecond').every(2);

    // 距 epoch 为偶数的毫秒才保留
    expect(iso(every2.floor(at('1970-01-01T00:00:00.004Z')))).toBe('1970-01-01T00:00:00.004Z');
    expect(iso(every2.floor(at('1970-01-01T00:00:00.005Z')))).toBe('1970-01-01T00:00:00.004Z');
  });

  it('unit 与 step 原样读回', () => {
    const monthly = timeInterval('month').every(3);

    expect(monthly.unit).toBe('month');
    expect(monthly.step).toBe(3);
  });
});

describe('logScale：底数与反向域', () => {
  const ticksOf = (options: Parameters<typeof logScale>[0]) => logScale(options).ticks!(6) as number[];

  it('底数 2 / e / 自定义都走各自的取幂实现', () => {
    const base2 = ticksOf({ domain: [1, 16], range: [0, 100], base: 2 });
    expect(base2).toEqual([1, 2, 4, 8, 16]);

    const baseE = ticksOf({ domain: [1, Math.E ** 3], range: [0, 100], base: Math.E });
    expect(baseE.every((v) => Number.isFinite(v))).toBe(true);

    const base3 = ticksOf({ domain: [1, 81], range: [0, 100], base: 3 });
    expect(base3).toContain(81);
  });

  it('跨度过小时逐个给出 1..base-1 的倍数，太少则退回线性刻度', () => {
    // 跨度小于 count：走「每个幂次的倍数」分支
    const dense = ticksOf({ domain: [1, 10], range: [0, 100], base: 10 });
    expect(dense[0]).toBe(1);
    expect(dense[dense.length - 1]).toBe(10);

    // 倍数太少（z.length * 2 < n）时退回线性
    const sparse = logScale({ domain: [1, 10], range: [0, 100], base: 10 }).ticks!(100) as number[];
    expect(sparse.length).toBeGreaterThan(2);
  });

  it('负域从负方向取刻度', () => {
    const ticks = ticksOf({ domain: [-100, -1], range: [0, 100] });

    expect(ticks.every((v) => v < 0)).toBe(true);
    expect(ticks).toContain(-100);
  });

  it('反向域给出反序刻度', () => {
    const forward = ticksOf({ domain: [1, 100], range: [0, 100] });
    const reverse = ticksOf({ domain: [100, 1], range: [0, 100] });

    expect(reverse).toEqual([...forward].reverse());
  });

  it('跨零的域没有对数刻度', () => {
    expect(ticksOf({ domain: [-1, 1], range: [0, 100] })).toEqual([]);
  });

  it('nice() 把两端取到整数次幂，反向域也保持方向', () => {
    // nice() 不就地改，返回一把新标度
    const scale = logScale({ domain: [2, 90], range: [0, 100] });
    expect(scale.nice!().domain).toEqual([1, 100]);
    expect(scale.domain).toEqual([2, 90]);

    const reversed = logScale({ domain: [90, 2], range: [0, 100] });
    expect(reversed.nice!().domain).toEqual([100, 1]);
  });

  it('负域的 nice 往「更负」的方向扩，而不是塌成零宽域', () => {
    const scale = logScale({ domain: [-90, -2], range: [0, 100] });

    // 曾经这里是 [-10, -10]：取整方向没跟着符号翻，负域的直接后果是域宽度 0，
    // map() 于是把所有点都画在中间
    expect(scale.nice!().domain).toEqual([-100, -1]);

    const reversed = logScale({ domain: [-2, -90], range: [0, 100] });
    expect(reversed.nice!().domain).toEqual([-1, -100]);
  });
});
