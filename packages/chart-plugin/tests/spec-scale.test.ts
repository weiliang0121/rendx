import { describe, expect, it } from 'vitest';

import { compileScale } from '../src/spec/scale';

import type { ChartScaleSpec } from '../src/spec/scale';
import type { ChannelDomain, PlotRect } from '../src/types';

const PLOT = { x: 20, y: 40, width: 200, height: 120 };
const NUMBERS = { type: 'continuous', min: 1, max: 9, count: 2 } as const;
const KEYS = { type: 'ordinal', keys: ['', 'b'] } as const;

function resolve(compiled: ReturnType<typeof compileScale>, data?: ChannelDomain, plot: PlotRect = PLOT) {
  const { scale, domain = data } = compiled;
  if (typeof scale !== 'function') return scale;
  if (!domain) throw new Error('Expected an explicit domain');
  return scale(domain, plot);
}

describe('声明式标度', () => {
  it('按分面的 plot 解析位置，不把 plot 的偏移算入 range', () => {
    const x = compileScale('linear', 'x', 'channels.x.scale');
    expect(x.type).toBe('continuous');
    expect(x.domain).toBeUndefined();
    expect(resolve(x, NUMBERS).map(9)).toBe(200);
    expect(resolve(x, NUMBERS, { ...PLOT, width: 75 }).map(9)).toBe(75);

    const y = compileScale('linear', 'y', 'channels.y.scale');
    expect(resolve(y, NUMBERS).range).toEqual([120, 0]);
    expect(resolve(y, { ...NUMBERS, min: 9 }).map(9)).toBe(60);
  });

  it('类别保留空字符串和顺序，y 从上到下，间距和舍入交给内置标度', () => {
    const y = compileScale({ type: 'band', paddingInner: 0.5, paddingOuter: 0.25 }, 'y', 'channels.y.scale');
    expect(y.type).toBe('ordinal');
    const band = resolve(y, KEYS);
    expect(band.bandwidth?.()).toBe(30);
    expect(band.map('')).toBe(30);
    expect(band.map('b')).toBe(90);
    const point = compileScale({ type: 'point', padding: 0.5, round: true }, 'x', 'channels.x.scale');
    expect(resolve(point, KEYS).map('')).toBe(50);
    expect(resolve(point, KEYS).bandwidth?.()).toBe(0);
  });

  it('显式域在空数据下可用，聚合端点有序，实际标度保留反向域', () => {
    const time = compileScale({ type: 'time', domain: [new Date(5000), 1000] }, 'x', 'channels.x.scale');
    expect(time.domain).toEqual({ type: 'continuous', min: 1000, max: 5000, count: 0 });
    expect(resolve(time).invert(0)).toEqual(new Date(5000));
    expect(resolve(time, NUMBERS).map(1000)).toBe(200);
    const band = compileScale({ type: 'band', domain: [2, 1] }, 'x', 'channels.x.scale');
    expect(band.domain).toEqual({ type: 'ordinal', keys: [2, 1] });
    expect(resolve(band).map(2)).toBe(50);
  });

  it('极坐标用角度和半径，显式 range 优先', () => {
    expect(resolve(compileScale('band', 'x', 'x', {}), KEYS).range).toEqual([0, 2 * Math.PI]);
    expect(resolve(compileScale('linear', 'y', 'y', {}), NUMBERS).range).toEqual([0, 60]);
    const polar = { startAngle: Math.PI, endAngle: 0, innerRadius: 15, outerRadius: 45 };
    expect(resolve(compileScale('linear', 'x', 'x', polar), NUMBERS).range).toEqual([Math.PI, 0]);
    expect(resolve(compileScale('linear', 'y', 'y', polar), NUMBERS).range).toEqual([15, 45]);
    expect(resolve(compileScale({ type: 'linear', range: [8, 12] }, 'y', 'y', polar), NUMBERS).range).toEqual([8, 12]);
  });

  it('固定域和值域直接产出标度实例，支持取整、夹取和非位置通道', () => {
    const fixed = compileScale({ type: 'linear', domain: [3, 97], range: [1, 3], nice: 5, clamp: true }, 'size', 'size');
    expect(fixed.domain).toBeUndefined();
    expect(typeof fixed.scale).toBe('object');
    expect(resolve(fixed).domain).toEqual([0, 100]);
    expect(resolve(fixed).map(101)).toBe(3);
    expect(resolve(compileScale('identity', 'size', 'size')).map(15)).toBe(15);
    expect(resolve(compileScale({ type: 'sqrt', range: [0, 20] }, 'size', 'size'), NUMBERS).map(4)).toBe(10);
    expect(resolve(compileScale({ type: 'pow', exponent: 3, domain: [0, 2] }, 'x', 'x')).map(1)).toBe(25);
  });

  it('对数域同时检查数据和显式配置，负数域可按底数取整', () => {
    const log = compileScale({ type: 'log', base: 2, nice: true }, 'x', 'channels.x.scale');
    expect(resolve(log, { ...NUMBERS, min: -7, max: -3 }).domain).toEqual([-8, -2]);
    expect(() => resolve(log, { ...NUMBERS, min: 0 })).toThrow('channels.x.scale.domain');
  });

  it.each([
    ['invalid', 'type'],
    [null, 'type'],
    [{ type: 'band', domain: [1, 1] }, 'domain'],
    [{ type: 'band', domain: [null] }, 'domain'],
    [{ type: 'point', align: 2 }, 'align'],
    [{ type: 'point', round: 1 }, 'round'],
    [{ type: 'linear', domain: [0] }, 'domain'],
    [{ type: 'linear', domain: [null, 1] }, 'domain'],
    [{ type: 'time', domain: [0, new Date(NaN)] }, 'domain'],
    [{ type: 'sqrt', exponent: 2 }, 'exponent'],
    [{ type: 'log', base: 1 }, 'base'],
    [{ type: 'log', domain: [-1, 2] }, 'domain'],
    [{ type: 'pow', exponent: 0 }, 'exponent'],
    [{ type: 'linear', range: [0, Infinity] }, 'range'],
    [{ type: 'identity', range: [1, 2] }, 'range'],
    [{ type: 'linear', nice: -1 }, 'nice'],
    [{ type: 'point', clamp: true }, 'clamp'],
  ])('拒绝错误配置 %j，定位到 %s', (spec, key) => {
    expect(() => compileScale(spec as ChartScaleSpec, 'x', 'channels.x.scale')).toThrow(`channels.x.scale.${key}`);
  });

  it('非位置通道不推测值域', () => {
    expect(() => compileScale('sqrt', 'size', 'children[0].channels.size.scale')).toThrow('children[0].channels.size.scale.range');
  });
});
