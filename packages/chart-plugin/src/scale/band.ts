import type { Key, Scale } from '../types';

export interface BandScaleOptions {
  domain: readonly Key[];
  range: readonly [number, number];
  /** 类别之间的空隙占比（相对一个 step），0 表示紧贴 */
  paddingInner?: number;
  /** 两端留白占比（相对一个 step） */
  paddingOuter?: number;
  /** 余量分配方向：0 靠起点、0.5 居中、1 靠终点 */
  align?: number;
  /** 是否把 step 与带宽取整到整数像素 */
  round?: boolean;
}

/**
 * 类别标度。
 *
 * `map` 返回该类别带宽的**中心**（d3 的 scaleBand 返回左边缘，这里换了是因为 mark 要的是中心，
 * 用法上 one-liner 比多一次算术更常见）；需要左边缘就 `map(k) - bandwidth() / 2`。
 *
 * 缩放这类标度不是换区间，而是换 domain 里保留哪些 key——这是它和线性标度不能共用
 * 同一个 zoom level 的原因。
 *
 * 可表达性由 `scaleResolution` 判定，而且分两层：`step` 决定**寻址**，`bandwidth` 决定**成像**。
 * 两者可以分开失败——0.06 设备像素的间距根本画不出来，但 `invert` 仍然精确，因为它是除法，
 * 不是几何命中。
 */
export function bandScale({ domain, range, paddingInner = 0, paddingOuter = 0, align = 0.5, round = false }: BandScaleOptions): Scale {
  const n = domain.length;
  const [r0, r1] = range;
  const reverse = r1 < r0;
  const start0 = reverse ? r1 : r0;
  const stop0 = reverse ? r0 : r1;

  let step = (stop0 - start0) / Math.max(1, n - paddingInner + paddingOuter * 2);
  // 取整只在间距至少 1px 时成立：0.3px 向下取整是 0，所有类别会塌到同一个点，
  // 连 invert 都跟着返回 undefined。d3 也 floor，但它没有 band.invert，那边只表现为
  // “柱宽变 0”，到我们这里是“整列命中失效”，所以要在源头挡住。
  const rounded = round && step >= 1;
  if (rounded) step = Math.floor(step);
  let start = start0 + (stop0 - start0 - step * (n - paddingInner)) * align;
  let bandwidth = step * (1 - paddingInner);
  if (rounded) {
    start = Math.round(start);
    bandwidth = Math.round(bandwidth);
  }

  // 位置只在构造时算一次：类别数是数据的函数，不是每帧的函数
  const index = new Map<Key, number>();
  const positions = new Array<number>(n);
  for (let i = 0; i < n; i += 1) {
    index.set(domain[i], i);
    positions[i] = start + step * i;
  }
  if (reverse) positions.reverse();

  return {
    domain,
    range,
    // 带宽为 0 的就是点标度：两者只差 paddingInner，判定口径也随之从“柱体”变成“点位”
    kind: paddingInner >= 1 ? 'point' : 'band',
    bandwidth: () => bandwidth,
    step: () => step,
    map(value) {
      const i = index.get(value as Key);
      return i === undefined ? NaN : positions[i] + bandwidth / 2;
    },
    invert(pixel) {
      // step 为 0 时 offset / step 是 Infinity，整列都会落到 undefined；直接说清楚
      if (n === 0 || !(step > 0)) return undefined;
      // 归属按“离哪个类别中心最近”算，不按左边缘所在的格子：`map` 返回的就是中心，
      // 两者口径必须一致；点标度（带宽 0）也只能这么分，否则点的左侧半个步长会被判给上一个类别。
      // 取整还顺带挡掉了浮点误差：0.3 * 7 算出来是 2.0999999999999996，floor 会落到第 6 格。
      const offset = (reverse ? positions[0] - pixel : pixel - positions[0]) - bandwidth / 2;
      const i = Math.round(offset / step);
      const clamped = i < 0 ? 0 : i > n - 1 ? n - 1 : i;
      return domain[clamped];
    },
  };
}
