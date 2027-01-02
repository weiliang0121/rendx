export interface RelationPoint {
  /** 原表行号。标签和坐标都允许重复。 */
  id: number;
  label: string;
  x: number;
  y: number;
  group?: string;
}

export interface RelationFit {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface RelationDeviation {
  id: number;
  expected: number;
  /** 实测 y 减去同一 x 上的拟合值。 */
  residual: number;
}

export interface RelationStats {
  n: number;
  r: number | null;
  fit: RelationFit | null;
  extreme: RelationDeviation | null;
}

function validate(points: readonly RelationPoint[]) {
  const ids = new Set<number>();
  const grouped = points[0]?.group !== undefined;
  for (const { id, label, x, y, group } of points) {
    if (!Number.isSafeInteger(id) || id < 0 || ids.has(id)) throw new RangeError('行号须为唯一的非负安全整数。');
    ids.add(id);
    if (typeof label !== 'string' || !Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('每行需要文本标签和两个有限数值。');
    if (grouped ? typeof group !== 'string' || !group.trim() : group !== undefined) throw new RangeError('分组时每行都需要非空组名。');
  }
}

// 对正负抵消的协方差保留加法舍入时丢失的低位。
function sum(points: readonly RelationPoint[], value: (point: RelationPoint) => number) {
  let total = 0;
  let correction = 0;
  for (const point of points) {
    const term = value(point);
    const next = total + term;
    correction += Math.abs(total) >= Math.abs(term) ? total - next + term : term - next + total;
    total = next;
  }
  return total + correction;
}

// 各轴分别平移、缩放，再去均值。避免大基数上的小差值丢失，也避免直接平方溢出。
function axis(points: readonly RelationPoint[], key: 'x' | 'y') {
  let min = Infinity;
  let max = -Infinity;
  for (const point of points) {
    min = Math.min(min, point[key]);
    max = Math.max(max, point[key]);
  }
  if (min === max) return null;
  const origin = min / 2 + max / 2;
  const scale = Math.max(max - origin, origin - min);
  const normalize = (value: number) => (value - origin) / scale;
  const mean = sum(points, (point) => normalize(point[key])) / points.length;
  const center = (value: number) => normalize(value) - mean;
  const squares = sum(points, (point) => center(point[key]) ** 2);
  return { min, max, origin, scale, mean, center, squares };
}

const ROUNDING = 32 * Number.EPSILON;

function summarize(points: readonly RelationPoint[]): RelationStats {
  const n = points.length;
  const unavailable = { n, r: null, fit: null, extreme: null };
  if (n < 3) return unavailable;
  const x = axis(points, 'x');
  const y = axis(points, 'y');
  if (!x || !y) return unavailable;

  const cross = sum(points, (point) => x.center(point.x) * y.center(point.y));
  const correlation = cross / Math.sqrt(x.squares * y.squares);
  const r = Math.abs(correlation) <= ROUNDING ? 0 : Math.max(-1, Math.min(1, correlation));
  const slope = cross / x.squares;
  const predict = (value: number) => y.origin + (y.mean + slope * x.center(value)) * y.scale;
  const fit = { x0: x.min, y0: predict(x.min), x1: x.max, y1: predict(x.max) };
  if (!Number.isFinite(fit.y0) || !Number.isFinite(fit.y1)) throw new RangeError('拟合值超出可表示的数值范围。');

  // 按纵向距离比较。只在归一化后的误差超过浮点噪声时标注，并列保留原表首行。
  let extreme: RelationDeviation | null = null;
  let largest = 0;
  for (const point of points) {
    const distance = Math.abs(y.center(point.y) - slope * x.center(point.x));
    if (distance <= largest + ROUNDING) continue;
    const expected = predict(point.x);
    const residual = point.y - expected;
    if (!Number.isFinite(residual)) throw new RangeError('残差超出可表示的数值范围。');
    if (residual === 0) continue;
    largest = distance;
    extreme = { id: point.id, expected, residual };
  }
  return { n, r, fit, extreme };
}

/** 计算 Pearson 相关系数与带截距的最小二乘拟合。只在观测到的横轴范围内画线。 */
export function relationStats(points: readonly RelationPoint[]): RelationStats {
  validate(points);
  return summarize(points);
}

/** 总体与各组分别使用原始配对样本。组名按第一次出现的顺序返回。 */
export function analyzeRelation(points: readonly RelationPoint[]) {
  validate(points);
  const groups = new Map<string, RelationPoint[]>();
  for (const point of points) {
    if (point.group === undefined) continue;
    const group = groups.get(point.group);
    if (group) group.push(point);
    else groups.set(point.group, [point]);
  }
  return { overall: summarize(points), groups: Array.from(groups, ([name, rows]) => ({ name, stats: summarize(rows) })) };
}
