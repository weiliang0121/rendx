import type {Scale} from './types';

/** 连续标度：domain 是区间，range 是像素区间。 */
export interface LinearScaleOptions {
  domain: readonly [number, number];
  range: readonly [number, number];
  /** 是否把输出夹在 range 内，默认 false（越界值会算出 plot 外的坐标，由 mark/裁剪处理） */
  clamp?: boolean;
}

/**
 * 线性标度。
 *
 * 只有 `domain` 参与放缩：把它换成窗口内的新区间就是“缩放”，`map` / `invert` 不变。
 */
export function linearScale({domain, range, clamp = false}: LinearScaleOptions): Scale {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  // 空域时斜率为 0，map 恒等于 r0，不会产生 NaN / Infinity
  const k = d1 === d0 ? 0 : (r1 - r0) / (d1 - d0);
  const lo = Math.min(r0, r1);
  const hi = Math.max(r0, r1);

  return {
    domain,
    range,
    map(value) {
      const v = Number(value);
      // null / NaN 不抛错：图表里缺值很常见，交给 mark 决定画不画
      if (!Number.isFinite(v)) return NaN;
      const p = r0 + (v - d0) * k;
      return clamp ? Math.min(Math.max(p, lo), hi) : p;
    },
    invert(pixel) {
      if (k === 0) return d0;
      return d0 + (pixel - r0) / k;
    },
  };
}

/** 类别标度：domain 是有序 key 列表，range 是像素区间。 */
export interface BandScaleOptions {
  domain: readonly (string | number)[];
  range: readonly [number, number];
  /** 类别之间的空隙占比，默认 0.2 */
  padding?: number;
}

/**
 * 类别标度。`map` 返回类别中心，`bandwidth()` 返回可用宽度。
 *
 * 缩放这类标度不是换区间，而是换 domain 里保留哪些 key——这是它和线性标度不能共用
 * 一个 zoom level 的原因。
 */
export function bandScale({domain, range, padding = 0.2}: BandScaleOptions): Scale {
  const [r0, r1] = range;
  const n = domain.length;
  const step = n === 0 ? 0 : (r1 - r0) / n;
  const width = step * (1 - padding);
  const offset = (step - width) / 2;

  return {
    domain,
    range,
    bandwidth: () => width,
    map(value) {
      const index = domain.indexOf(value as string);
      return index < 0 ? NaN : r0 + index * step + offset + width / 2;
    },
    invert(pixel) {
      if (n === 0) return undefined;
      const index = Math.floor((pixel - r0) / step);
      return domain[Math.min(n - 1, Math.max(0, index))];
    },
  };
}
