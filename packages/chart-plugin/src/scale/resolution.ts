import type { Scale, ScaleKind } from '../types';

/**
 * 像素可表达性的判定参数。
 *
 * 位置一律用 CSS px 表达，光栅按设备 px 进行，所以“这个间距还看得见吗”必须带上 `dpr`。
 */
export interface ResolutionOptions {
  /** 设备像素比，默认 1（Node / headless 里就是这个值） */
  readonly dpr?: number;
  /** 判定“可分辨”的最小间距（设备像素），默认 1 */
  readonly minPx?: number;
}

/**
 * 一个标度在给定区间上的像素可表达性。
 *
 * 报告而不是改写：窗口化与聚合是调用方的策略，框架只回答“这个映射在这段像素里还能不能分辨”。
 * 两个布尔值分别对应两件事——`expressible` 是**寻址**（每个输入能否落在独立像素上，
 * 决定命中和刻度是否成立），`visible` 是**成像**（图形本身有没有一个设备像素的墨，
 * 决定柱子会不会淡成一片背景）。这两件事可以分开失败。
 *
 * 判定是**建议**而不是门禁：`level` 为 `warn` 时调用方照样可以画，框架从不拒绝渲染、
 * 也从不改写标度。算术上映射仍然成立——类别标度是仿射映射、`invert` 是除法，
 * 失效的只是“一个类别独占一个设备像素”这个视觉承诺。
 */
export interface ScaleResolution {
  readonly kind: ScaleKind;
  /**
   * 汇总级别，省得调用方自己组合两个布尔。
   *
   * `ok` 表示寻址与成像都成立；`warn` 表示至少一项不成立，但**绘制仍然合法**。
   * 框架不会因为 `warn` 少画一个节点——要不要降级是调用方的策略。
   */
  readonly level: 'ok' | 'warn';
  /** 相邻可寻址位置的间距（CSS px）；类别标度是 step，连续标度没有这个概念，为 `NaN` */
  readonly stepPx: number;
  /** `stepPx` 折算成设备像素 */
  readonly stepDevicePx: number;
  /** 一个类别可用的宽度（CSS px）；`point` 为 0，连续标度为 `NaN` */
  readonly bandwidthPx: number;
  /** 这段区间能容纳多少个可分辨位置（设备像素槽位）；`identity` 的 range 只是占位，为 `NaN` */
  readonly slots: number;
  /** 1 个设备像素覆盖多少域单位（`time` 是毫秒）；类别标度为 `NaN` */
  readonly domainPerPx: number;
  /** 图形本身能不能落下一个设备像素（`band` 看带宽，其余由 mark 自己定尺寸） */
  readonly visible: boolean;
  /** 每个可区分的输入是否都还能落在独立的像素上 */
  readonly expressible: boolean;
  /** 判断依据，直接可以拼进日志；空数组表示没有异议 */
  readonly reasons: readonly string[];
}

/**
 * 判定一个标度在真实像素上的可表达性。
 *
 * 连续标度的口径是**采样**而不是读内部参数：在值域中点取相邻一个设备像素，反解回域值，
 * 差值就是“1 个像素覆盖多少数据单位”。这样 log / pow / time 不用各自暴露变换，`nice()` 之后
 * 重建出来的标度也照样能判定。代价是 log 这类密度不均匀的标度只报中点附近的值——这已经够用，
 * 因为判定本身只关心量级。
 *
 * 类别标度的口径是 `step` 与 `bandwidth`：`step` 决定**寻址**（`invert` 是除法加最近类别归属，
 * 与几何无关，所以 0.06 设备像素的间距依然能精确命中），`bandwidth` 决定**成像**。
 * 这条区分是“画不出来但点得中”能成立的原因，也是这里不把两者合成一个布尔值、
 * 而是只给一个 `warn` 级别的原因：**报不等于拦**。
 */
export function scaleResolution(scale: Scale, options: ResolutionOptions = {}): ScaleResolution {
  const dpr = positive(options.dpr, 1);
  const minPx = positive(options.minPx, 1);
  const [r0, r1] = scale.range;
  const span = Math.abs(r1 - r0);
  const slots = Math.floor((span * dpr) / minPx) + 1;
  const kind = kindOf(scale);

  if (kind === 'band' || kind === 'point') return categorical(scale, kind, dpr, minPx, span, slots);

  // 连续标度：取中点，量一个设备像素对应多少域单位
  const half = minPx / 2 / dpr;
  const mid = (r0 + r1) / 2;
  const lo = toNumber(scale.invert(mid - half));
  const hi = toNumber(scale.invert(mid + half));
  const domainPerPx = Number.isFinite(lo) && Number.isFinite(hi) ? Math.abs(hi - lo) / minPx : NaN;

  const reasons: string[] = [];
  if (span === 0) reasons.push('值域宽度为 0，整条轴退化成一个点');
  else if (!Number.isFinite(domainPerPx)) reasons.push('反解不可用：域进了变换之后没有实数解');

  // 连续映射对每个域值都有唯一像，所以只有值域退化或域不可解时才算不成立
  const visible = true;
  const expressible = span > 0 && Number.isFinite(domainPerPx);

  return {
    kind,
    level: expressible && visible ? 'ok' : 'warn',
    stepPx: NaN,
    stepDevicePx: NaN,
    bandwidthPx: NaN,
    // identity 的 range 只是满足接口，槽位数没有意义
    slots: kind === 'identity' ? NaN : slots,
    domainPerPx,
    visible,
    expressible,
    reasons,
  };
}

function categorical(scale: Scale, kind: 'band' | 'point', dpr: number, minPx: number, span: number, slots: number): ScaleResolution {
  const n = scale.domain.length;
  const bandwidthPx = scale.bandwidth?.() ?? 0;
  const stepPx = n === 0 ? NaN : (scale.step?.() ?? span / n);
  const stepDevicePx = stepPx * dpr;
  const withBar = bandwidthPx > 0;

  const reasons: string[] = [];
  if (n > slots) reasons.push(`类别数 ${n} 超过像素槽位 ${slots}`);
  if (n > 1 && Number.isFinite(stepDevicePx) && stepDevicePx < minPx - 1e-9) reasons.push(`类别间距 ${num(stepDevicePx)} 设备像素，不足 ${minPx}`);

  // 没有带宽（point）时图形尺寸由 mark 决定，这里无从判断，按“可见”处理
  const visible = !withBar || bandwidthPx * dpr >= minPx - 1e-9;
  if (!visible) reasons.push(`带宽 ${num(bandwidthPx * dpr)} 设备像素，柱体会淡到看不出`);

  // 空域没有要画的东西；单点不需要间距；其余看能不能一个类别一个设备像素
  const expressible = n === 0 || !Number.isFinite(stepDevicePx) || stepDevicePx >= minPx - 1e-9;

  return {
    kind,
    level: expressible && visible ? 'ok' : 'warn',
    stepPx,
    stepDevicePx,
    bandwidthPx,
    slots,
    domainPerPx: NaN,
    visible,
    expressible,
    reasons,
  };
}

function kindOf(scale: Scale): ScaleKind {
  if (scale.kind) return scale.kind;
  if (typeof scale.step === 'function') return (scale.bandwidth?.() ?? 0) > 0 ? 'band' : 'point';
  if (typeof scale.ticks === 'function') return 'continuous';
  return 'identity';
}

function toNumber(value: unknown): number {
  return value instanceof Date ? value.getTime() : Number(value);
}

function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** 三位有效数字足够写进日志，也避免 0.30000000000000004 这种噪声 */
function num(value: number): string {
  return Number.isFinite(value) ? String(Number(value.toPrecision(3))) : String(value);
}
