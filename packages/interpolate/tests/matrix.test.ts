import { describe, expect, it } from 'vitest';
import { mat2d, vec2 } from 'gl-matrix';
import { decompose, interpolateMat2d } from '../src/matrix';
import { interpolateRotate, interpolateVec2, slerp } from '../src/vector';

/**
 * gl-matrix 的 vec2 / mat2d 是 Float32Array，精度只到 ~1e-7，
 * 所以小数一律按 5 位（5e-6）比。
 */
const approx = (actual: ArrayLike<number>, expected: number[]) => {
  expect(actual.length).toBe(expected.length);
  for (let i = 0; i < expected.length; i++) expect(actual[i]).toBeCloseTo(expected[i], 5);
};

describe('decompose', () => {
  it('单位矩阵：无平移、无旋转、缩放为 1', () => {
    const { translation, rotation, scale } = decompose(mat2d.create());

    approx(translation, [0, 0]);
    approx(scale, [1, 1]);
    expect(rotation).toBe(0);
  });

  it('只有平移时旋转与缩放不受影响', () => {
    const { translation, rotation, scale } = decompose(mat2d.fromValues(1, 0, 0, 1, 30, 40));

    approx(translation, [30, 40]);
    expect(rotation).toBe(0);
    approx(scale, [1, 1]);
  });

  it('非等比缩放按列长度取模', () => {
    // 第一列 (3,0) 长 3、第二列 (0,0.5) 长 0.5
    const { scale } = decompose(mat2d.fromValues(3, 0, 0, 0.5, 0, 0));

    approx(scale, [3, 0.5]);
  });

  it('旋转 90° 时旋转角是 atan2(b, a)', () => {
    const { rotation, scale } = decompose(mat2d.fromValues(0, 1, -1, 0, 0, 0));

    expect(rotation).toBeCloseTo(Math.PI / 2, 5);
    approx(scale, [1, 1]);
  });

  it('旋转 + 非等比缩放能被还原：分量之间不互相串', () => {
    const angle = 0.7;
    const sx = 2;
    const sy = 0.5;
    const m = mat2d.create();
    mat2d.translate(m, m, [11, 12]);
    mat2d.rotate(m, m, angle);
    mat2d.scale(m, m, [sx, sy]);
    const { translation, rotation, scale } = decompose(m);

    approx(translation, [11, 12]);
    expect(rotation).toBeCloseTo(angle, 5);
    approx(scale, [sx, sy]);
  });
});

describe('interpolateVec2', () => {
  it('t=0 / 0.5 / 1 三个点', () => {
    const fn = interpolateVec2(vec2.fromValues(10, 20), vec2.fromValues(30, 60));

    approx(fn(0), [10, 20]);
    approx(fn(0.5), [20, 40]);
    approx(fn(1), [30, 60]);
  });

  it('每次返回同一个对象（预分配，零 GC）', () => {
    const fn = interpolateVec2(vec2.fromValues(0, 0), vec2.fromValues(1, 1));

    expect(fn(0.25)).toBe(fn(0.75));
  });

  it('端点相同时也返回该点', () => {
    const fn = interpolateVec2(vec2.fromValues(5, 5), vec2.fromValues(5, 5));

    approx(fn(0.5), [5, 5]);
  });
});

describe('interpolateRotate', () => {
  it('普通区间线性插值', () => {
    const fn = interpolateRotate(0.2, 0.6);

    expect(fn(0)).toBeCloseTo(0.2, 6);
    expect(fn(0.5)).toBeCloseTo(0.4, 6);
    expect(fn(1)).toBeCloseTo(0.6, 6);
  });

  it('跨过 ±π 时走最短路径，不绕远', () => {
    // 3.0 → -3.0 若直接插值要走 6 弧度；最短路径是跨过 π 的 0.283 弧度。
    // 注意 fn(1) 给的是「等价角度」（3 + 0.283 = -3 + 2π），
    // 不是数值上等于 -3：它只保证方向一致，不保证和 b 是同一个数。
    const fn = interpolateRotate(3, -3);
    const mid = fn(0.5);

    expect(Math.abs(mid - 3)).toBeLessThan(Math.PI);
    expect(mid).toBeCloseTo(3 + (2 * Math.PI - 6) / 2, 6);
    expect(fn(1)).toBeCloseTo(-3 + 2 * Math.PI, 6);
  });

  it('反向跨越（-3 → 3）同样走短的', () => {
    const fn = interpolateRotate(-3, 3);

    expect(Math.abs(fn(0.5))).toBeGreaterThan(3);
    expect(fn(1)).toBeCloseTo(3 - 2 * Math.PI, 6);
  });
});

describe('slerp', () => {
  it('正交向量的中点在 45°', () => {
    const fn = slerp(vec2.fromValues(1, 0), vec2.fromValues(0, 1));
    const mid = fn(0.5);

    expect(mid[0]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(mid[1]).toBeCloseTo(Math.SQRT1_2, 5);
  });

  it('端点精确落在 a 与 b 上', () => {
    const a = vec2.fromValues(1, 0);
    const b = vec2.fromValues(0, 1);
    const fn = slerp(a, b);

    expect(fn(0)[0]).toBeCloseTo(1, 5);
    expect(fn(0)[1]).toBeCloseTo(0, 5);
    expect(fn(1)[0]).toBeCloseTo(0, 5);
    expect(fn(1)[1]).toBeCloseTo(1, 5);
  });

  it('同向向量之间没有角度可插，返回常量', () => {
    // dot 被夹到 1，angle=0，走到提前返回的分支
    const fn = slerp(vec2.fromValues(1, 0), vec2.fromValues(2, 0));

    approx(fn(0), [1, 0]);
    approx(fn(0.5), [1, 0]);
    approx(fn(1), [1, 0]);
  });

  it('返回的向量是预分配的同一个对象', () => {
    const fn = slerp(vec2.fromValues(1, 0), vec2.fromValues(0, 1));

    expect(fn(0.2)).toBe(fn(0.8));
  });
});

describe('interpolateMat2d', () => {
  it('大剪切与有符号缩放相消时，中间帧不会因提前取整而偏移', () => {
    const m = mat2d.fromValues(1, 1, 1e6, 0, 0, 0);
    approx(interpolateMat2d(m, m)(0.5), [...m]);
    const to = mat2d.fromValues(3, 3, 2e6, 0, 4, 8);
    const fn = interpolateMat2d(m, to);
    const output = fn(0.5);
    approx(output, [2, 2, 1.5e6, 0, 2, 4]);
    expect(fn(0)).toBe(output);
    expect([...output]).toEqual([...m]);
    expect(fn(1)).toBe(output);
    expect([...output]).toEqual([...to]);
  });

  it('镜像和剪切都参与中间帧，保留两个端点', () => {
    const from = mat2d.create();
    const to = mat2d.fromValues(1, 0, 2, -1, 10, 20);
    const f = interpolateMat2d(from, to);
    approx(f(0), [...from]);
    approx(f(0.5), [1, 0, 1, 0, 5, 10]);
    approx(f(1), [...to]);
  });

  it('带旋转的剪切和退化矩阵能重组，插值连续', () => {
    for (const m of [mat2d.fromValues(2, 3, 1, -2, 4, 5), mat2d.fromValues(0, 0, -2, 1, 3, 4), mat2d.fromValues(1, 2, 2, 4, 5, 6), mat2d.fromValues(0, 0, 0, 0, 0, 0)]) {
      const f = interpolateMat2d(m, m);
      for (const t of [0, 0.25, 0.5, 0.75, 1]) approx(f(t), [...m]);
    }
  });

  it('t=0 与 t=1 分别是两个端点矩阵', () => {
    const a = mat2d.fromValues(1, 0, 0, 1, 0, 0);
    const b = mat2d.fromValues(2, 0, 0, 2, 10, 20);
    const fn = interpolateMat2d(a, b);

    approx(fn(0), [...a]);
    approx(fn(1), [...b]);
  });

  it('中间帧：缩放与平移各自线性，旋转不参与（两端都是 0）', () => {
    const fn = interpolateMat2d(mat2d.fromValues(1, 0, 0, 1, 0, 0), mat2d.fromValues(3, 0, 0, 3, 20, 40));
    const mid = fn(0.5);

    approx(mid, [2, 0, 0, 2, 10, 20]);
  });

  it('旋转按最短路径走，缩放不因旋转而被拉长', () => {
    const from = mat2d.create();
    mat2d.rotate(from, from, 0.2);
    const to = mat2d.create();
    mat2d.rotate(to, to, 0.6);
    const mid = interpolateMat2d(from, to)(0.5);

    // 单位长度的旋转矩阵：a² + b² = 1
    expect(Math.hypot(mid[0], mid[1])).toBeCloseTo(1, 5);
    expect(Math.atan2(mid[1], mid[0])).toBeCloseTo(0.4, 5);
  });

  it('每次返回同一个矩阵实例', () => {
    const fn = interpolateMat2d(mat2d.create(), mat2d.fromValues(1, 0, 0, 1, 5, 5));

    expect(fn(0.3)).toBe(fn(0.7));
  });
});
