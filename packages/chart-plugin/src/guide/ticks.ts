import { scaleResolution } from '../scale/resolution';
import { checkTickFormat, compactTickLabel, distinctPrecision, formatTick } from './format';
import { timeTickLabel } from './time';

import type { Scale } from '../types';
import type { GuideTick, TickOptions } from './types';

/**
 * 按轴长推一个默认刻度数。
 *
 * 这不是测量：只读“这段像素有多长”。档位取 80px 一格——短轴给 2–3 个刻度，
 * 长轴最多 12 个，再多也没有意义（刻度之间至少要有 24px，见 `defaultMaxLabels`）。
 */
export function inferTickCount(extent: number): number {
  if (!Number.isFinite(extent) || extent <= 0) return 2;
  return Math.max(2, Math.min(12, Math.floor(extent / 80)));
}

/**
 * 标签数量的上限。
 *
 * 两个口径取小：
 * - **像素槽位**：`scaleResolution` 报的 `slots`，即这段区间能放下多少个可分辨位置；
 * - **最小间距**：轴长除以 `minGap`。像素槽位管的是“还分得开吗”，最小间距管的是
 *   “两段文字会不会贴在一起”。
 *
 * 两者都不是测量：`slots` 只由 range 与 dpr 决定，`minGap` 是调用方声明的常量。
 * 于是 2000 个类别的轴不会去建 2000 个标签——标签数量是输入的确定函数。
 */
export function defaultMaxLabels(scale: Scale, extent: number, options: { dpr?: number; minGap?: number } = {}): number {
  const { dpr = 1, minGap = 24 } = options;
  const { slots } = scaleResolution(scale, { dpr });
  const byGap = Math.max(1, Math.floor(Math.max(0, extent) / Math.max(1, minGap)));
  const limit = Number.isFinite(slots) ? Math.min(slots, byGap) : byGap;
  return Math.max(1, limit);
}

/** 数字去噪：0.1 累加三次得到 0.30000000000000004，刻度标签不该把这个印出来 */
function tidy(value: number, interval: number): number {
  // 现代时间戳已有 13 位有效数字，截成 12 位会把相邻毫秒合并。
  if (Number.isSafeInteger(value)) return value;
  const rounded = Number(value.toPrecision(12));
  return Math.abs(rounded - value) < interval * 1e-6 ? rounded : value;
}

function numberLabel(value: number, digits: number) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(digits)));
}

function tickLabel(scale: Scale, values: readonly unknown[], format: TickOptions['format']) {
  if (typeof format === 'function') return format;
  if (format === undefined) {
    if (scale.kind === 'time') return timeTickLabel(scale, values);
    // 平常用 6 位有效数字去噪。窄域下逐步提高到能区分任意两个双精度数的 17 位。
    const digits = distinctPrecision(values, 6, 17, numberLabel);
    return (value: unknown) => {
      if (typeof value === 'number') return numberLabel(value, digits);
      return value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
    };
  }
  const ordinal = scale.kind === 'band' || scale.kind === 'point' || typeof scale.step === 'function';
  checkTickFormat(format, scale.kind === 'time' ? 'time' : ordinal ? 'ordinal' : 'continuous', 'tick.format');
  if (typeof format === 'object' && format.compact) return compactTickLabel(values, format);
  return (value: unknown) => formatTick(value, format);
}

/** 按显式步长铺刻度，锚在 interval 的整数倍上（不是从域下界起算） */
function valuesByInterval(domain: readonly unknown[], interval: number): number[] {
  const d0 = Number(domain[0]);
  const d1 = Number(domain[domain.length - 1]);
  if (!Number.isFinite(d0) || !Number.isFinite(d1) || !(interval > 0)) return [];

  const lo = Math.min(d0, d1);
  const hi = Math.max(d0, d1);
  const out: number[] = [];
  // 上限只是防呆：给出 1e-9 这种步长时不该把内存打满
  for (let i = 0; i < 10000; i += 1) {
    const value = tidy(Math.ceil(lo / interval) * interval + interval * i, interval);
    if (value > hi + interval * 1e-9) break;
    out.push(value);
  }
  return d0 > d1 ? out.reverse() : out;
}

/** 超过上限就按等步长抽样：确定性、首尾都保留 */
function clampTicks(values: readonly unknown[], max: number): unknown[] {
  if (values.length <= max) return [...values];
  const stride = Math.ceil(values.length / Math.max(1, max));
  const out: unknown[] = [];
  for (let i = 0; i < values.length; i += stride) out.push(values[i]);
  // 抽到最后可能离末尾很远；末位刻度单独补一个，否则轴的右端会空着
  const last = values[values.length - 1];
  if (out[out.length - 1] !== last) {
    if (out.length >= max) out.pop();
    out.push(last);
  }
  return out;
}

/** 判「在不在轴长内」的容差：域端点常常落在 0 / extent 上，浮点会让它差一点 */
const EDGE_EPSILON = 1e-6;

function tickValues(scale: Scale, extent: number, options: TickOptions): readonly unknown[] {
  if (options.values) return options.values;
  // 类别标度：一个 key 一个刻度，数量就是类别数，没有任何推断空间
  if (typeof scale.step === 'function') return scale.domain;
  if (typeof options.interval === 'number' && options.interval > 0) return valuesByInterval(scale.domain, options.interval);
  const count = options.count ?? inferTickCount(extent);
  return scale.ticks ? scale.ticks(count) : [];
}

/**
 * 由标度生成刻度：值、plot 内位置、文本。
 *
 * 位置一律来自 `scale.map`，所以刻度和柱子永远对得上——不存在“轴另算一套”的可能。
 * 两类刻度会被丢掉：`map` 给出非有限值的（画不出来也点不中），
 * 以及落在轴长之外的（它在轴带外面悬着，轴线上根本没有这一段）。
 *
 * 第二条在重排过渡里同时是「刻度什么时候出现」的判据：新域多出来的刻度是从轴外
 * 滑进来的，跨进轴长的那一帧才第一次产出节点，于是它和柱子走同一套 enter 淡入。
 * 下标用的是过滤**之前**的位置，所以越界不会让别的刻度改名。
 */
export function guideTicks(scale: Scale, extent: number, options: TickOptions = {}, dpr = 1): GuideTick[] {
  const limit = Math.max(1, options.maxLabels ?? defaultMaxLabels(scale, extent, { dpr, minGap: options.minGap }));
  const values = clampTicks(tickValues(scale, extent, options), limit);
  const out: Omit<GuideTick, 'label'>[] = [];
  for (let i = 0; i < values.length; i += 1) {
    const value = values[i];
    const position = scale.map(value);
    if (!Number.isFinite(position)) continue;
    if (position < -EDGE_EPSILON || position > extent + EDGE_EPSILON) continue;
    out.push({ index: i, value, position });
  }
  const visible = out.length === values.length || scale.kind === 'time' ? values : out.map((tick) => tick.value);
  const format = tickLabel(scale, visible, options.format);
  return out.map(({ index, value, position }) => ({ index, value, position, label: format(value, index) }));
}
