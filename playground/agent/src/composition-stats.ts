export interface CompositionTable {
  fields: string[];
  periods: { label: string; values: (number | null)[] }[];
}

export interface CompositionFrame {
  label: string;
  values: (number | null)[];
  /** 缺一项时合计未知。合计为零时也没有可用的占比。 */
  total: number | null;
  shares: number[] | null;
}

export interface PartComparison {
  index: number;
  before: number;
  after: number;
  delta: number;
  beforeShare: number;
  afterShare: number;
  /** 本期占比减去参照期占比，单位为百分点。 */
  points: number;
  othersBefore: number;
  othersAfter: number;
}

export interface WeeklyCoverage {
  weeks: number;
  possible: number;
}

export interface WeeklyPeaks extends WeeklyCoverage {
  /** 周一为 1，周日为 7。hits 保留原始行号，从 0 开始。 */
  weekday: number;
  hits: number[];
}

// 与 Runtime 的系列计算使用同一十进制口径。这里需在除法前比较分数，
// 直接相减两次已经舍入的百分比会制造并列误差，甚至把微小变化算成零。
function units(value: number) {
  const [base, exponent = '0'] = String(value).split('e');
  const [integer, fraction = ''] = base.split('.');
  return BigInt(integer + fraction) * 10n ** BigInt(324 + Number(exponent) - fraction.length);
}

function amount(value: bigint) {
  return Number(value + 'e-324');
}

function percentage(numerator: bigint, denominator: bigint) {
  // 在最小十进制位之后保留额外精度，使极小占比也只在转换为 Number 时舍入。
  return Number((100n * numerator * 10n ** 348n) / denominator + 'e-348');
}

function weights(values: readonly number[]) {
  const parts = values.map(units);
  return { parts, total: parts.reduce((sum, v) => sum + v, 0n) };
}

function unique(names: string[]) {
  return names.every((name) => typeof name === 'string' && name.trim()) && new Set(names.map((name) => name.trim())).size === names.length;
}

export function compositionFrames({ fields, periods }: CompositionTable): CompositionFrame[] {
  if (!Array.isArray(fields) || fields.length < 2 || fields.length > 10 || !unique([...fields])) throw new RangeError('需要 2 至 10 个不重复的分项名称。');
  if (!Array.isArray(periods) || periods.length < 2 || periods.length > 60 || !unique(Array.from(periods, (p) => p?.label))) throw new RangeError('需要 2 至 60 个不重复的时期标签。');
  return periods.map(({ label, values: source }) => {
    if (!Array.isArray(source) || source.length !== fields.length) throw new RangeError('每期的分项数量须与表头一致。');
    const values = [...source];
    if (values.some((v) => v !== null && (!Number.isFinite(v) || v < 0 || v > 1e12))) throw new RangeError('分项须为 0 至 10¹² 的数值，缺测请留空。');
    if (!values.every((v): v is number => v !== null)) return { label, values, total: null, shares: null };
    const { parts, total } = weights(values);
    return { label, values, total: amount(total), shares: total ? parts.map((part) => percentage(part, total)) : null };
  });
}

function changes(before: number[], after: number[]) {
  const a = weights(before);
  const b = weights(after);
  // 同一对时期的分母相同，用分子比较所有分项。
  const numerators = a.parts.map((part, i) => b.parts[i] * a.total - part * b.total);
  const deltas = a.parts.map((part, i) => b.parts[i] - part);
  return { a, b, numerators, deltas };
}

export function compareComposition(frames: readonly CompositionFrame[], from: number, to: number): PartComparison[] {
  const previous = frames[from];
  const current = frames[to];
  if (!Number.isInteger(from) || !Number.isInteger(to) || !previous || !current || from === to) throw new RangeError('请选择两个不同的时期。');
  const beforeShares = previous.shares;
  const afterShares = current.shares;
  if (!beforeShares || !afterShares || beforeShares.length !== afterShares.length) throw new RangeError('比较需要两期分项完整且合计大于零的记录。');
  const before = previous.values;
  const after = current.values;
  if (!before.every((v): v is number => v !== null) || !after.every((v): v is number => v !== null)) throw new RangeError('比较需要完整的分项。');
  const { a, b, numerators, deltas } = changes(before, after);
  return numerators.map((numerator, index) => ({
    index,
    before: before[index],
    after: after[index],
    delta: amount(deltas[index]),
    beforeShare: beforeShares[index],
    afterShare: afterShares[index],
    points: percentage(numerator, a.total * b.total),
    othersBefore: amount(a.total - a.parts[index]),
    othersAfter: amount(b.total - b.parts[index]),
  }));
}

function absolute(n: bigint) {
  return n < 0n ? -n : n;
}

/** 基于完整分项比较，不排除零值或无变化项。并列沿用原表顺序。 */
export function selectParts(parts: readonly PartComparison[], reading: 'shift' | 'gain' | 'loss' | 'largest' | 'volume'): number[] {
  const { b, numerators, deltas } = changes(
    parts.map((p) => p.before),
    parts.map((p) => p.after),
  );
  const scores = {
    shift: numerators.map(absolute),
    gain: numerators,
    loss: numerators.map((v) => -v),
    largest: b.parts,
    volume: deltas.map(absolute),
  }[reading];
  const best = scores.reduce((max, score) => (score > max ? score : max), 0n);
  return best > 0n ? parts.filter((_, i) => scores[i] === best).map((p) => p.index) : [];
}

const DAY = 86400000;

function calendar(frames: readonly CompositionFrame[]) {
  if (!frames.length) return null;
  const dates: number[] = [];
  const starts: number[] = [];
  for (const { label } of frames) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(label)) return null;
    const time = Date.parse(label);
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== label || (dates.length && time <= dates[dates.length - 1])) return null;
    dates.push(time);
  }
  const firstMonday = dates[0] + ((8 - new Date(dates[0]).getUTCDay()) % 7) * DAY;
  const possible = Math.max(0, Math.floor(((dates[dates.length - 1] - firstMonday) / DAY + 1) / 7));
  // 在严格递增的日历上，周一到第七行恰好相隔六天才说明这周没有缺日。
  for (let i = 0; i + 6 < dates.length; i++) {
    if ((dates[i] - firstMonday) % (7 * DAY) !== 0 || dates[i + 6] - dates[i] !== 6 * DAY) continue;
    if (frames.slice(i, i + 7).every((frame) => frame.shares !== null)) starts.push(i);
  }
  return { possible, starts };
}

/** 非日表或日期不严格递增时返回 null。possible 包含范围内有跳日或缺测的自然周。 */
export function weeklyCoverage(frames: readonly CompositionFrame[]): WeeklyCoverage | null {
  const weeks = calendar(frames);
  return weeks && { weeks: weeks.starts.length, possible: weeks.possible };
}

export function weeklyPeaks(frames: readonly CompositionFrame[], index: number): WeeklyPeaks | null {
  if (!Number.isInteger(index) || index < 0 || index >= (frames[0]?.values.length ?? 0)) throw new RangeError('请选择表中的分项。');
  const weeks = calendar(frames);
  if (!weeks || weeks.starts.length < 3) return null;
  const byDay = Array.from({ length: 7 }, () => [] as number[]);
  for (const start of weeks.starts) {
    let peak = 0;
    let tied = false;
    const days = frames.slice(start, start + 7).map((f) => weights(f.values as number[]));
    for (let d = 1; d < 7; d++) {
      const diff = days[d].parts[index] * days[peak].total - days[peak].parts[index] * days[d].total;
      if (diff < 0n) continue;
      tied = diff === 0n;
      if (!tied) peak = d;
    }
    if (!tied) byDay[peak].push(start + peak);
  }
  const count = Math.max(...byDay.map((h) => h.length));
  if (count < 3) return null;
  const day = byDay.findIndex((h) => h.length === count);
  return { weekday: day + 1, hits: byDay[day], weeks: weeks.starts.length, possible: weeks.possible };
}
