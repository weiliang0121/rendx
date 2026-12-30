import type { Scale } from '../types';

/**
 * 两张标度之间的**像素级**插值。
 *
 * 只在「几何要重排」的时刻用：域、区间或带宽变了，同一个值的像素位置也就变了。
 * 把 `map` 做成两条映射的加权，柱子于是从旧布局平滑移到新布局——而不是一帧瞬移。
 *
 * 插的是**映射**不是几何：mark 每帧仍按插值后的标度重算，
 * 所以柱宽、基线、堆叠、缺值判定全都跟着一起走，也不需要任何 mark 声明「哪些属性可插值」。
 */
export function lerpScale(from: Scale, to: Scale, t: number): Scale {
  if (t <= 0) return from;
  if (t >= 1) return to;

  const bandFrom = from.bandwidth?.();
  const bandTo = to.bandwidth?.();
  const stepFrom = from.step?.();
  const stepTo = to.step?.();

  const mixed: Scale = {
    // 语义上已经切到新布局：`domain` / `range` 报新的，插值的只是像素位置
    kind: to.kind ?? from.kind,
    domain: to.domain,
    range: to.range,
    map(value: unknown) {
      const a = from.map(value);
      const b = to.map(value);
      // 一边查不到这个值（band 的未知 key 返回 NaN）时用另一边顶上：
      // 否则重排会在中途把柱子丢到 NaN 上，看起来像「闪没了」
      if (!Number.isFinite(a)) return b;
      if (!Number.isFinite(b)) return a;
      return a + (b - a) * t;
    },
    invert: (pixel: number) => to.invert(pixel),
  };

  // 只有原来的标度有这些能力才挂：挂一个恒返回 0 的 `bandwidth` 会让调用方
  // 把连续标度误判成类别标度（排序、可表达性判定都看它）
  if (bandFrom !== undefined || bandTo !== undefined) {
    mixed.bandwidth = () => (bandFrom ?? 0) + ((bandTo ?? 0) - (bandFrom ?? 0)) * t;
  }
  if (stepFrom !== undefined || stepTo !== undefined) {
    mixed.step = () => (stepFrom ?? 0) + ((stepTo ?? 0) - (stepFrom ?? 0)) * t;
  }
  if (to.ticks) mixed.ticks = (count?: number) => to.ticks?.(count) ?? [];
  if (to.nice) mixed.nice = (count?: number) => to.nice?.(count) ?? to;

  return mixed;
}

/**
 * 一组标度的插值。过渡期间保留两侧通道，结束时只保留目标标度。
 *
 * 两侧都有同名标度才插值；只有一侧有（新增通道）就直接用那一侧——
 * 凭空插一条「从无到有」的映射没有中间态可言。
 */
export function lerpScales(from: Readonly<Record<string, Scale>>, to: Readonly<Record<string, Scale>>, t: number): Record<string, Scale> {
  if (t >= 1) return { ...to };
  const out: Record<string, Scale> = {};
  for (const name of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const a = from[name];
    const b = to[name];
    if (!a) {
      if (b) out[name] = b;
      continue;
    }
    out[name] = b && b !== a ? lerpScale(a, b, t) : a;
  }
  return out;
}
