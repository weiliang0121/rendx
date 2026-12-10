import { describe, expect, it } from 'vitest';

import { bandScale, identityScale, linearScale, logScale, ordinalScale, pointScale, powScale, sequentialScale, sqrtScale } from '../src/main';

import fixtures from './fixtures/d3-scales.json';

/**
 * 黄金数据由 d3-scale 4.x 生成（脚本见提交说明），入库的是**结果**不是依赖：
 * 仓库里没有任何 d3 包，测试只读 JSON。
 *
 * 容差取相对 1e-9：两边公式等价但浮点运算顺序不同，末位会差一两个 ulp。
 */
function expectClose(actual: number, expected: number) {
  if (!Number.isFinite(expected)) {
    expect(Number.isFinite(actual)).toBe(false);
    return;
  }
  const tolerance = 1e-9 * Math.max(1, Math.abs(actual), Math.abs(expected));
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);
}

describe('scale / linear', () => {
  for (const [index, testCase] of fixtures.linear.entries()) {
    it(`第 ${index + 1} 组：domain ${JSON.stringify(testCase.domain)} range ${JSON.stringify(testCase.range)}`, () => {
      const scale = linearScale({
        domain: testCase.domain as [number, number],
        range: testCase.range as [number, number],
        clamp: testCase.clamp,
      });

      testCase.values.forEach((value, i) => expectClose(scale.map(value), testCase.map[i]));
      testCase.pixels.forEach((pixel, i) => expectClose(Number(scale.invert(pixel)), testCase.invert[i]));

      for (const tick of testCase.ticks) {
        const values = scale.ticks?.(tick.count) ?? [];
        expect(values.length).toBe(tick.values.length);
        tick.values.forEach((value, i) => expectClose(Number(values[i]), value));
      }

      for (const nice of testCase.nice) {
        expect([...(scale.nice?.(nice.count).domain ?? [])]).toEqual(nice.domain);
      }
    });
  }

  it('退化域落在 range 中点，而不是贴边或 NaN', () => {
    const scale = linearScale({ domain: [5, 5], range: [0, 100] });
    expect(scale.map(5)).toBe(50);
    expect(scale.map(999)).toBe(50);
    expect(scale.invert(0)).toBe(5);
  });

  it('非数值输入返回 NaN 而不抛错', () => {
    const scale = linearScale({ domain: [0, 1], range: [0, 10] });
    expect(Number.isNaN(scale.map(null))).toBe(true);
    expect(Number.isNaN(scale.map(Number.NaN))).toBe(true);
  });

  it('nice 返回新标度，原标度不变', () => {
    const scale = linearScale({ domain: [3, 97], range: [0, 100] });
    const nice = scale.nice?.(5);
    expect([...(nice?.domain ?? [])]).toEqual([0, 100]);
    expect([...scale.domain]).toEqual([3, 97]);
  });
});

describe('scale / log', () => {
  for (const [index, testCase] of fixtures.log.entries()) {
    it(`第 ${index + 1} 组：base ${testCase.base}`, () => {
      const scale = logScale({
        domain: testCase.domain as [number, number],
        range: testCase.range as [number, number],
        base: testCase.base,
        clamp: testCase.clamp,
      });

      testCase.values.forEach((value, i) => expectClose(scale.map(value), testCase.map[i]));
      testCase.pixels.forEach((pixel, i) => expectClose(Number(scale.invert(pixel)), testCase.invert[i]));

      for (const tick of testCase.ticks) {
        const values = scale.ticks?.(tick.count) ?? [];
        expect(values.length).toBe(tick.values.length);
        tick.values.forEach((value, i) => expectClose(Number(values[i]), value));
      }
    });
  }

  it('混号或含 0 的域不产生刻度，映射为 NaN', () => {
    const scale = logScale({ domain: [-1, 1], range: [0, 100] });
    expect(scale.ticks?.(5)).toEqual([]);
    expect(Number.isNaN(scale.map(-1))).toBe(true);
  });

  it('取整到 base 的整数次幂', () => {
    const scale = logScale({ domain: [3, 400], range: [0, 100], base: 10 });
    expect([...(scale.nice?.().domain ?? [])]).toEqual([1, 1000]);
  });
});

describe('scale / pow', () => {
  for (const [index, testCase] of fixtures.pow.entries()) {
    it(`第 ${index + 1} 组：exponent ${testCase.exponent}`, () => {
      const scale = powScale({
        domain: testCase.domain as [number, number],
        range: testCase.range as [number, number],
        exponent: testCase.exponent,
      });

      testCase.values.forEach((value, i) => expectClose(scale.map(value), testCase.map[i]));
      testCase.pixels.forEach((pixel, i) => expectClose(Number(scale.invert(pixel)), testCase.invert[i]));
    });
  }

  it('sqrtScale 与 exponent 0.5 等价，且保号', () => {
    const sqrt = sqrtScale({ domain: [-100, 100], range: [0, 1] });
    expectClose(sqrt.map(-100), 0);
    expectClose(sqrt.map(0), 0.5);
    expectClose(sqrt.map(100), 1);
  });
});

describe('scale / band', () => {
  for (const [index, testCase] of fixtures.band.entries()) {
    it(`第 ${index + 1} 组：${JSON.stringify(testCase.domain)} padding ${testCase.paddingInner}/${testCase.paddingOuter}`, () => {
      const scale = bandScale({
        domain: testCase.domain,
        range: testCase.range as [number, number],
        paddingInner: testCase.paddingInner,
        paddingOuter: testCase.paddingOuter,
        align: testCase.align,
        round: testCase.round,
      });

      expectClose(scale.bandwidth?.() ?? Number.NaN, testCase.bandwidth);
      expectClose(scale.step?.() ?? Number.NaN, testCase.step);

      // map 返回带宽中心，d3 返回左边缘：两者相差半个带宽
      testCase.domain.forEach((key, i) => {
        expectClose(scale.map(key), testCase.center[i]);
        expectClose(scale.map(key) - (scale.bandwidth?.() ?? 0) / 2, testCase.left[i]);
      });
    });
  }

  it('invert 按槽位反查 key，落在带宽中心时最准', () => {
    const scale = bandScale({ domain: ['a', 'b', 'c'], range: [0, 300] });
    expect(scale.invert(50)).toBe('a');
    expect(scale.invert(150)).toBe('b');
    expect(scale.invert(250)).toBe('c');
    // 越界像素夹到首尾，不返回 undefined
    expect(scale.invert(-20)).toBe('a');
    expect(scale.invert(999)).toBe('c');
  });

  it('未知 key 返回 NaN，不隐式创建类别', () => {
    const scale = bandScale({ domain: ['a', 'b'], range: [0, 100] });
    expect(Number.isNaN(scale.map('zzz'))).toBe(true);
  });

  it('反序 range 会翻转类别方向', () => {
    const scale = bandScale({ domain: ['a', 'b', 'c'], range: [300, 0] });
    expect(scale.map('a')).toBe(250);
    expect(scale.map('c')).toBe(50);
    expect(scale.invert(250)).toBe('a');
  });
});

describe('scale / point', () => {
  for (const [index, testCase] of fixtures.point.entries()) {
    it(`第 ${index + 1} 组：padding ${testCase.padding}`, () => {
      const scale = pointScale({
        domain: testCase.domain,
        range: testCase.range as [number, number],
        padding: testCase.padding,
      });

      expectClose(scale.bandwidth?.() ?? Number.NaN, testCase.bandwidth);
      expectClose(scale.step?.() ?? Number.NaN, testCase.step);
      testCase.domain.forEach((key, i) => expectClose(scale.map(key), testCase.map[i]));
    });
  }
});

describe('scale / ordinal & sequential & identity', () => {
  it('ordinal 按 domain 顺序取 range，未知 key 返回 undefined', () => {
    const scale = ordinalScale({
      domain: fixtures.ordinal.domain,
      range: fixtures.ordinal.range,
    });

    const known = fixtures.ordinal.values.slice(0, fixtures.ordinal.domain.length);
    known.forEach((value, i) => expect(scale.apply(value)).toBe(fixtures.ordinal.map[i]));
    // 刻意与 d3 不同：d3 会把未知 key 追加进 domain 并循环取色，这里不隐式扩域
    expect(scale.apply('d')).toBeUndefined();
    expect(scale.invert('green')).toBe('b');
  });

  it('ordinal range 不足时循环取用', () => {
    const scale = ordinalScale({ domain: ['a', 'b', 'c'], range: ['red'] });
    expect(scale.apply('c')).toBe('red');
  });

  it('sequential 与 d3 一致地不夹取越界值', () => {
    const scale = sequentialScale({
      domain: fixtures.sequential.domain as [number, number],
      interpolator: (t) => t * 255,
    });

    fixtures.sequential.values.forEach((value, i) => {
      expectClose(Number(scale.apply(value)), fixtures.sequential.map[i]);
    });
  });

  it('sequential clamp 后落在 [0, 1]', () => {
    const scale = sequentialScale({ domain: [0, 100], interpolator: (t) => t, clamp: true });
    expect(scale.normalize(-50)).toBe(0);
    expect(scale.normalize(150)).toBe(1);
  });

  it('identity 直接把值当像素', () => {
    const scale = identityScale();
    fixtures.identity.values.forEach((value, i) => expect(scale.map(value)).toBe(fixtures.identity.map[i]));
    expect(scale.invert(42.5)).toBe(42.5);
  });
});
