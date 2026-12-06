import type {Key, Scale} from '../types';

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
 */
export function bandScale({domain, range, paddingInner = 0, paddingOuter = 0, align = 0.5, round = false}: BandScaleOptions): Scale {
  const n = domain.length;
  const [r0, r1] = range;
  const reverse = r1 < r0;
  const start0 = reverse ? r1 : r0;
  const stop0 = reverse ? r0 : r1;

  let step = (stop0 - start0) / Math.max(1, n - paddingInner + paddingOuter * 2);
  if (round) step = Math.floor(step);
  let start = start0 + (stop0 - start0 - step * (n - paddingInner)) * align;
  let bandwidth = step * (1 - paddingInner);
  if (round) {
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
    bandwidth: () => bandwidth,
    step: () => step,
    map(value) {
      const i = index.get(value as Key);
      return i === undefined ? NaN : positions[i] + bandwidth / 2;
    },
    invert(pixel) {
      if (n === 0) return undefined;
      const offset = reverse ? positions[0] - pixel : pixel - positions[0];
      const i = Math.floor(offset / step);
      const clamped = i < 0 ? 0 : i > n - 1 ? n - 1 : i;
      return domain[clamped];
    },
  };
}
