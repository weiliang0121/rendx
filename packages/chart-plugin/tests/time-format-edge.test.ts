import { describe, expect, it } from 'vitest';

import { formatTime, timeInterval, timeTickInterval, timeTicks } from '../src/main';

/**
 * 时间间隔 / 时间刻度 / 时间格式化的**边缘分支**。
 *
 * 这三块都是「算错没人报」的纯函数：错了的表现是刻度落在奇怪的日期上、标签少一位，
 * 而不是抛错。所以每条断言都写死真实日历结果（UTC），而不是断言「和上次一样」。
 *
 * 全部按 UTC 解释：同一份用例在任何时区跑出同样的结果。
 */

const iso = (value: Date) => value.toISOString();
const at = (text: string) => new Date(text).getTime();

/** 2024-03-05 10:34:56.789Z 是周二 */
const T = at('2024-03-05T10:34:56.789Z');

describe('time / 每个单位的 floor / ceil / offset / range / count / every', () => {
  it('millisecond：floor / ceil 原样，offset 按毫秒加减，every(10) 对齐到 10 的整数倍', () => {
    const ms = timeInterval('millisecond');

    expect(iso(ms.floor(T))).toBe('2024-03-05T10:34:56.789Z');
    expect(iso(ms.ceil(T))).toBe('2024-03-05T10:34:56.789Z');
    expect(iso(ms.offset(T, 5))).toBe('2024-03-05T10:34:56.794Z');
    expect(iso(ms.offset(T, -5))).toBe('2024-03-05T10:34:56.784Z');
    expect(ms.count(T, T + 100)).toBe(100);

    // 毫秒单位没有「自然字段」（field 是 null），every 按「距 epoch 的第几毫秒」判断
    const every10 = ms.every(10);
    expect(every10.step).toBe(10);
    expect(iso(every10.floor(at('2024-03-05T10:34:56.795Z')))).toBe('2024-03-05T10:34:56.790Z');
    // range 不含 stop：到 ...820 为止只给到 ...810
    expect(every10.range(at('2024-03-05T10:34:56.790Z'), at('2024-03-05T10:34:56.820Z')).map(iso)).toEqual(['2024-03-05T10:34:56.790Z', '2024-03-05T10:34:56.800Z', '2024-03-05T10:34:56.810Z']);
  });

  it('second：进位到整秒，offset 按秒走，every(15) 只留 0/15/30/45 秒', () => {
    const second = timeInterval('second');

    expect(iso(second.floor(T))).toBe('2024-03-05T10:34:56.000Z');
    expect(iso(second.ceil(T))).toBe('2024-03-05T10:34:57.000Z');
    expect(iso(second.offset(T, 45))).toBe('2024-03-05T10:35:41.789Z');
    expect(iso(second.offset(T, -45))).toBe('2024-03-05T10:34:11.789Z');
    expect(second.count(at('2024-03-05T00:00:00.000Z'), at('2024-03-05T00:05:00.000Z'))).toBe(300);

    const quarter = second.every(15);
    // 56 秒不在 15 的整数倍上 → 往回退到 45 秒
    expect(iso(quarter.floor(T))).toBe('2024-03-05T10:34:45.000Z');
    expect(quarter.range(at('2024-03-05T10:34:40.000Z'), at('2024-03-05T10:35:10.000Z')).map(iso)).toEqual(['2024-03-05T10:34:45.000Z', '2024-03-05T10:35:00.000Z']);
  });

  it('minute：ceil 落在下一分钟，every(15) 只留 0/15/30/45 分', () => {
    const minute = timeInterval('minute');

    expect(iso(minute.floor(T))).toBe('2024-03-05T10:34:00.000Z');
    expect(iso(minute.ceil(T))).toBe('2024-03-05T10:35:00.000Z');
    expect(iso(minute.offset(T, 3))).toBe('2024-03-05T10:37:56.789Z');
    expect(iso(minute.offset(T, -3))).toBe('2024-03-05T10:31:56.789Z');
    expect(minute.count(at('2024-03-05T10:00:00.000Z'), at('2024-03-05T13:00:00.000Z'))).toBe(180);
    // 34 分 → 退到 30 分
    expect(iso(minute.every(15).floor(T))).toBe('2024-03-05T10:30:00.000Z');
  });

  it('hour：ceil 落在下一小时，every(6) 只留 0/6/12/18 点', () => {
    const hour = timeInterval('hour');

    expect(iso(hour.floor(T))).toBe('2024-03-05T10:00:00.000Z');
    expect(iso(hour.ceil(T))).toBe('2024-03-05T11:00:00.000Z');
    expect(iso(hour.offset(T, -2))).toBe('2024-03-05T08:34:56.789Z');
    expect(hour.count(at('2024-03-05T00:00:00.000Z'), at('2024-03-06T00:00:00.000Z'))).toBe(24);
    expect(hour.every(6).range(at('2024-03-05T00:00:00.000Z'), at('2024-03-06T00:00:00.000Z')).map(iso)).toEqual(['2024-03-05T00:00:00.000Z', '2024-03-05T06:00:00.000Z', '2024-03-05T12:00:00.000Z', '2024-03-05T18:00:00.000Z']);
  });

  it('day：边界是 UTC 午夜，every(2) 只留「距 epoch 偶数天」', () => {
    const day = timeInterval('day');

    expect(iso(day.floor(T))).toBe('2024-03-05T00:00:00.000Z');
    expect(iso(day.ceil(T))).toBe('2024-03-06T00:00:00.000Z');
    expect(iso(day.offset(T, 10))).toBe('2024-03-15T10:34:56.789Z');
    expect(iso(day.offset(T, -10))).toBe('2024-02-24T10:34:56.789Z'); // 2024 是闰年，2 月有 29 日
    expect(day.count(at('2024-03-01T00:00:00.000Z'), at('2024-03-08T00:00:00.000Z'))).toBe(7);
    // 3 月 5 日是 epoch 后第 19787 天（奇数）→ 退到第 19786 天 = 3 月 4 日
    expect(iso(day.every(2).floor(at('2024-03-05T10:00:00.000Z')))).toBe('2024-03-04T00:00:00.000Z');
  });

  it('week：floor 落在周日 00:00 UTC，every(2) 只留偶数周', () => {
    const week = timeInterval('week');

    // 3 月 5 日是周二 → 回到 3 月 3 日（周日）
    expect(iso(week.floor(T))).toBe('2024-03-03T00:00:00.000Z');
    expect(iso(week.ceil(T))).toBe('2024-03-10T00:00:00.000Z');
    expect(iso(week.offset(T, 2))).toBe('2024-03-19T10:34:56.789Z');
    expect(iso(week.offset(T, -2))).toBe('2024-02-20T10:34:56.789Z');
    expect(week.count(at('2024-03-03T00:00:00.000Z'), at('2024-03-24T00:00:00.000Z'))).toBe(3);
    expect(week.range(at('2024-03-03T00:00:00.000Z'), at('2024-03-24T00:00:00.000Z')).map(iso)).toEqual(['2024-03-03T00:00:00.000Z', '2024-03-10T00:00:00.000Z', '2024-03-17T00:00:00.000Z']);
    // every(2) 判断的是「距 epoch 的周数四舍五入后是否为偶数」：3 月 3 日 ≈ 第 2826 周（偶数）保留，
    // 3 月 10 日 ≈ 第 2827 周（奇数）跳过 —— 所以相邻两档差两周，不是一周
    expect(iso(week.every(2).floor(at('2024-03-06T12:00:00.000Z')))).toBe('2024-03-03T00:00:00.000Z');
    expect(week.every(2).range(at('2024-03-03T00:00:00.000Z'), at('2024-03-24T00:00:00.000Z')).map(iso)).toEqual(['2024-03-03T00:00:00.000Z', '2024-03-17T00:00:00.000Z']);
  });

  it('month：边界是每月 1 日，every(3) 只留 1/4/7/10 月', () => {
    const month = timeInterval('month');

    expect(iso(month.floor(T))).toBe('2024-03-01T00:00:00.000Z');
    expect(iso(month.ceil(T))).toBe('2024-04-01T00:00:00.000Z');
    // 日历推进不是加 30 天：1 月 31 日 + 1 个月落在 2 月 1 日（直接落到 1 号，日期被丢掉）
    expect(iso(month.offset(at('2024-01-31T00:00:00.000Z'), 1))).toBe('2024-02-01T00:00:00.000Z');
    expect(iso(month.offset(T, -1))).toBe('2024-02-01T00:00:00.000Z');
    expect(month.count(at('2024-01-01T00:00:00.000Z'), at('2024-07-01T00:00:00.000Z'))).toBe(6);

    const quarterly = month.every(3);
    expect(iso(quarterly.floor(at('2024-02-15T00:00:00.000Z')))).toBe('2024-01-01T00:00:00.000Z');
    expect(quarterly.range(at('2024-01-01T00:00:00.000Z'), at('2024-11-01T00:00:00.000Z')).map((value) => iso(value).slice(0, 7))).toEqual(['2024-01', '2024-04', '2024-07', '2024-10']);
  });

  it('year：floor 是 1 月 1 日，count 是跨年的年差，every(2) 只留偶数年', () => {
    const year = timeInterval('year');

    expect(iso(year.floor(T))).toBe('2024-01-01T00:00:00.000Z');
    expect(iso(year.ceil(T))).toBe('2025-01-01T00:00:00.000Z');
    expect(iso(year.offset(T, 3))).toBe('2027-01-01T00:00:00.000Z');
    expect(iso(year.offset(T, -3))).toBe('2021-01-01T00:00:00.000Z');
    // 跨年差值只看年份：2020 年 6 月 → 2024 年 1 月是 4 年，不是 3.6
    expect(year.count(at('2020-06-01T00:00:00.000Z'), at('2024-01-01T00:00:00.000Z'))).toBe(4);
    expect(iso(year.every(2).floor(at('2023-06-01T00:00:00.000Z')))).toBe('2022-01-01T00:00:00.000Z');
    expect(
      year
        .every(2)
        .range(at('2020-01-01T00:00:00.000Z'), at('2026-01-01T00:00:00.000Z'))
        .map((value) => value.getUTCFullYear()),
    ).toEqual([2020, 2022, 2024]);
  });
});

describe('time / 刻度粒度', () => {
  it('500 年跨度选出年粒度，并按 50 年一档（首尾都含）', () => {
    const interval = timeTickInterval(Date.UTC(1500, 0, 1), Date.UTC(2000, 0, 1), 10);

    // 目标间隔比表里最长的「年」还大 → 落表尾，步长由 tickStep 在年刻度上算
    expect(interval?.unit).toBe('year');
    expect(interval?.step).toBe(50);

    expect(timeTicks(Date.UTC(1500, 0, 1), Date.UTC(2000, 0, 1), 10).map((value) => value.getUTCFullYear())).toEqual([1500, 1550, 1600, 1650, 1700, 1750, 1800, 1850, 1900, 1950, 2000]);
  });

  it('毫秒级跨度选出毫秒粒度：目标步长不到 1 毫秒时按 1 毫秒给', () => {
    const interval = timeTickInterval(0, 9, 10);

    // tickStep 给 0.1ms：刻度落在非整数毫秒上没有意义，夹到 1
    expect(interval?.unit).toBe('millisecond');
    expect(interval?.step).toBe(1);

    const ticks = timeTicks(0, 9, 10);
    expect(ticks).toHaveLength(10);
    expect(ticks[0].getTime()).toBe(0);
    expect(ticks[9].getTime()).toBe(9);
  });

  it('端点非有限时返回空数组，不编一串刻度出来', () => {
    expect(timeTicks(Number.NaN, Date.UTC(2024, 0, 2))).toEqual([]);
    expect(timeTicks(Date.UTC(2024, 0, 1), Number.POSITIVE_INFINITY)).toEqual([]);
    expect(timeTickInterval(Number.NaN, Date.UTC(2024, 0, 2))).toBeUndefined();
  });

  it('反向域给出反序刻度：与正序逐项相反', () => {
    const forward = timeTicks(Date.UTC(1500, 0, 1), Date.UTC(2000, 0, 1), 10).map((value) => value.getTime());
    const backward = timeTicks(Date.UTC(2000, 0, 1), Date.UTC(1500, 0, 1), 10).map((value) => value.getTime());

    expect(backward).toEqual([...forward].reverse());
  });
});

describe('format / time：全 token 与未支持的占位符', () => {
  /** 2024-03-05 是周二、13:04 是下午、年内第 65 天（31 + 29 + 5） */
  const afternoon = new Date('2024-03-05T13:04:05.007Z');

  it('一次格式化全部 token，每一位都对得上', () => {
    expect(formatTime(afternoon, '%Y|%y|%m|%d|%e|%H|%I|%M|%S|%L|%b|%B|%a|%A|%p|%j|%%')).toBe('2024|24|03|05| 5|13|01|04|05|007|Mar|March|Tue|Tuesday|PM|065|%');
  });

  it('%I 是 12 小时制：0 点给 12、13 点给 01、12 点仍是 12', () => {
    expect(formatTime(new Date('2024-03-05T00:04:00.000Z'), '%I')).toBe('12');
    expect(formatTime(new Date('2024-03-05T12:04:00.000Z'), '%I')).toBe('12');
    expect(formatTime(new Date('2024-03-05T13:04:00.000Z'), '%I')).toBe('01');
  });

  it('%e 个位日补一个空格、两位数不补', () => {
    // 补空格而不是补 0：“05” 在日月并排的轴上会和月份撞脸；空格补位既能对齐又不加一倍数字量
    expect(formatTime(new Date('2024-03-05T00:00:00.000Z'), '[%e]')).toBe('[ 5]');
    expect(formatTime(new Date('2024-03-15T00:00:00.000Z'), '[%e]')).toBe('[15]');
  });

  it('%L 固定三位毫秒', () => {
    expect(formatTime(new Date('2024-03-05T00:00:00.007Z'), '%L')).toBe('007');
    expect(formatTime(new Date('2024-03-05T00:00:00.042Z'), '%L')).toBe('042');
    expect(formatTime(new Date('2024-03-05T00:00:00.000Z'), '%L')).toBe('000');
  });

  it('%A 给星期全称、%a 给缩写', () => {
    expect(formatTime(new Date('2024-03-05T00:00:00.000Z'), '%A')).toBe('Tuesday');
    expect(formatTime(new Date('2024-03-03T00:00:00.000Z'), '%A')).toBe('Sunday');
    expect(formatTime(new Date('2024-03-05T00:00:00.000Z'), '%a')).toBe('Tue');
  });

  it('%p 在中午之前是 AM，之后是 PM', () => {
    expect(formatTime(new Date('2024-03-05T00:00:00.000Z'), '%p')).toBe('AM');
    expect(formatTime(new Date('2024-03-05T12:00:00.000Z'), '%p')).toBe('PM');
  });

  it('不支持的占位符原样保留；非法日期整串原样返回', () => {
    // 写错占位符要看得见：静默变成空串的话标签会整块消失
    expect(formatTime(afternoon, '%Q %Y')).toBe('%Q 2024');
    // 非法日期给不出任何一段：返回入参的字符串形式，而不是 'undefined' 或空串
    expect(formatTime(new Date(Number.NaN), '%Y-%m-%d')).toBe('Invalid Date');
    expect(formatTime(Number.NaN, '%Y')).toBe('NaN');
  });
});
