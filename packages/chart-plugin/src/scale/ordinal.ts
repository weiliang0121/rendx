import type { Key, OrdinalScale } from '../types';

export interface OrdinalScaleOptions<R> {
  domain: readonly Key[];
  /** 与 domain 一一对应；不足时按循环取用 */
  range: readonly R[];
}

/**
 * 类别 → 任意值（颜色、形状名、符号）。
 *
 * 位置通道用 `Scale`，非位置通道用这个：返回值不是数字，`map` 那套像素语义在这里不成立。
 *
 * 与 d3 的 `scaleOrdinal` 有一处刻意的差异：d3 遇到未知 key 会把它追加进 domain 并分配下一个
 * 颜色，这里返回 `undefined`。隐式扩域会让“同一份配置画出不同颜色”，而且映射结果依赖调用顺序，
 * 很难测；未知 key 应当是调用方的配置问题，早暴露比悄悄上色好。
 */
export function ordinalScale<R>({ domain, range }: OrdinalScaleOptions<R>): OrdinalScale<R> {
  const index = new Map<Key, number>();
  for (let i = 0; i < domain.length; i += 1) index.set(domain[i], i);

  return {
    domain,
    range,
    apply(value) {
      const i = index.get(value as Key);
      if (i === undefined || range.length === 0) return undefined;
      return range[i % range.length];
    },
    invert(value) {
      const i = range.indexOf(value as R);
      return i < 0 ? undefined : domain[i % domain.length];
    },
  };
}
