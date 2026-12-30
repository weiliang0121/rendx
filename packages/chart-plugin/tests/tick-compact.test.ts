import { describe, expect, it } from 'vitest';

import { formatTick } from '../src/guide/format';
import { chartSpecSchema, compileChartSpec, guideTicks, linearScale, parseChartRequest, renderChartSVG, safeParseChartRequest } from '../src/main';

import type { ChartSpec, NumberTickFormat } from '../src/main';

const zh = { type: 'number', compact: 'zh' } as const;
const si = { type: 'number', compact: 'si' } as const;
const range = [0, 480] as const;
function labels(values: number[], format?: NumberTickFormat) {
  const scale = linearScale({ domain: [Math.min(...values), Math.max(...values)], range });
  return guideTicks(scale, 480, { values, format }).map((tick) => tick.label);
}

describe('整轴数值单位与精度', () => {
  it('只按可见刻度选择单位，保留原值、位置和过滤前下标', () => {
    const scale = linearScale({ domain: [10_000, -10_000], range });
    const ticks = guideTicks(scale, 480, { values: [1e9, '10000', 5000, 0, -10_000], format: zh });
    expect(ticks.map((tick) => tick.label)).toEqual(['1万', '0.5万', '0万', '-1万']);
    expect(ticks[0]).toMatchObject({ index: 1, value: '10000', position: 0 });
    expect(formatTick(5000, zh)).toBe('5000');
    expect(formatTick('12345', zh)).toBe('1.23万');
  });

  it('正负值共用万、亿、万亿或 SI 单位，原 si 仍按单值处理', () => {
    expect(labels([-1e8, 1e7], zh)).toEqual(['-1亿', '0.1亿']);
    expect(labels([1e12, 2.5e12], zh)).toEqual(['1万亿', '2.5万亿']);
    expect(labels([500, 1000], si)).toEqual(['0.5k', '1k']);
    expect(labels([5e5, 1e6], si)).toEqual(['0.5M', '1M']);
    expect(labels([1e9, -1.5e9], si)).toEqual(['1G', '-1.5G']);
    expect(labels([500, 1000], { type: 'number', si: true })).toEqual(['500', '1k']);
    expect(labels([0, 0], zh)).toEqual(['0', '0']);
  });

  it('自动增加精度以区分窄域，显式精度优先且保留指定尾零', () => {
    expect(labels([11000, 11000.000000000002], zh)).toEqual(['1.1万', '1.1000000000000002万']);
    expect(labels([10000, 10001, 10002], zh)).toEqual(['1万', '1.0001万', '1.0002万']);
    expect(labels([10000, 10001], { ...zh, precision: 1 })).toEqual(['1.0万', '1.0万']);
    expect(labels([12.5, 20], { ...si, percent: true, precision: 2, decimal: ',', prefix: '≈', suffix: ' YoY' })).toEqual(['≈1,25k% YoY', '≈2,00k% YoY']);
  });

  it('不同数量级共用单位时，非零数不会显示为零，缩放下溢时保留十进制指数', () => {
    expect(labels([-1, 0, 1e4], { ...zh, precision: 0 })).toEqual(['-0.0001万', '0万', '1万']);
    expect(labels([Number.MIN_VALUE, 1e9], si)).toEqual(['5e-333G', '1G']);
    expect(labels([1e308], { ...si, percent: true })).toEqual(['1e+292E%']);
  });

  it('缺省格式只在数值不同而文本相同时提高有效位数，间隔很小时不合并刻度', () => {
    expect(labels([1.23456789, 1.23456789])).toEqual(['1.23457', '1.23457']);
    expect(labels([1.00000001, 1.00000002, 1])).toEqual(['1.00000001', '1.00000002', '1']);
    expect(labels([1, 1 + Number.EPSILON])).toEqual(['1', '1.0000000000000002']);
    const scale = linearScale({ domain: [1, 1.0000000000002], range });
    const ticks = guideTicks(scale, 480, { interval: 1e-13 });
    expect(ticks.map((tick) => tick.label)).toEqual(['1', '1.0000000000001', '1.0000000000002']);
  });

  const data = [{ x: '一月', y: 15_000 }];
  const request = { data, channels: { x: 'x', y: 'y' } };
  it('声明式请求与静态 SVG 使用同一组单位和前后缀', () => {
    const schema = chartSpecSchema.$defs.tickFormat.anyOf?.find((option) => option.type === 'object');
    expect(schema?.properties?.compact).toEqual({ type: 'string', enum: ['zh', 'si'] });
    const tick = { values: [5000, 15000], format: { ...zh, prefix: '¥', suffix: '元' } };
    const { spec } = parseChartRequest({ ...request, guides: [{ type: 'axis', axis: 'y', tick }] });
    const svg = renderChartSVG(spec);
    expect(svg).toContain('>¥0.5万元</text>');
    expect(svg).toContain('>¥1.5万元</text>');
  });

  it.each([
    { ...zh, si: true },
    { ...zh, compact: 'en' },
    { ...zh, compact: true },
  ])('非法选项 %j 指向完整路径', (format) => {
    const input = { ...request, guides: [{ type: 'grid' }, { type: 'axis', axis: 'y', tick: { format } }] };
    const path = 'guides[1].tick.format.compact';
    expect(safeParseChartRequest(input)).toMatchObject({ success: false, error: { path } });
    expect(() => compileChartSpec({ ...input, plot: { width: 400, height: 200 } } as ChartSpec)).toThrow(path);
  });
});
