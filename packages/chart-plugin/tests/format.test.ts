import { describe, expect, it } from 'vitest';

import { formatNumber, formatSI } from '../src/main';

describe('format / number', () => {
  it('默认零位小数', () => {
    expect(formatNumber(3.6)).toBe('4');
    expect(formatNumber(-3.4)).toBe('-3');
  });

  it('fixed 精度', () => {
    // 1.005 在二进制里略小于 1.005，toFixed 给 1.00——这里只说明语义与 toFixed 一致，不额外做舍入修正
    expect(formatNumber(1.005, { precision: 2 })).toBe('1.00');
    expect(formatNumber(1.2345, { precision: 2 })).toBe('1.23');
    expect(formatNumber(1.235, { precision: 2 })).toBe('1.24');
  });

  it('trim 去掉尾部多余的 0，但不动整数', () => {
    expect(formatNumber(1.5, { precision: 2, trim: true })).toBe('1.5');
    expect(formatNumber(2, { precision: 2, trim: true })).toBe('2');
    expect(formatNumber(100, { precision: 0, trim: true })).toBe('100');
  });

  it('千分位分组', () => {
    expect(formatNumber(1234567)).toBe('1234567');
    expect(formatNumber(1234567, { thousands: true })).toBe('1,234,567');
    expect(formatNumber(-1234.5, { thousands: true, precision: 1 })).toBe('-1,234.5');
    expect(formatNumber(1234567, { thousands: true, group: ' ' })).toBe('1 234 567');
  });

  it('小数符号可换，便于本地化', () => {
    expect(formatNumber(1234.5, { thousands: true, group: '.', decimal: ',', precision: 1 })).toBe('1.234,5');
  });

  it('百分比先乘 100 再加 %', () => {
    expect(formatNumber(0.1234, { percent: true, precision: 1 })).toBe('12.3%');
  });

  it('SI 前缀', () => {
    expect(formatSI(1234)).toBe('1.2k');
    expect(formatSI(1234567)).toBe('1.2M');
    expect(formatSI(-1500, 1)).toBe('-1.5k');
    expect(formatSI(0)).toBe('0');
    expect(formatNumber(2500, { si: true, precision: 0 })).toBe('3k');
  });

  it('非有限值原样输出', () => {
    expect(formatNumber(Number.NaN)).toBe('NaN');
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe('Infinity');
  });

  it('精度被夹到 [0, 20]', () => {
    expect(formatNumber(1, { precision: -3 })).toBe('1');
    expect(formatNumber(1, { precision: 99 }).length).toBe(22);
  });
});
