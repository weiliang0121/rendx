/** 宿主先限定计算范围。每个系列的值与同一组标签按位置一一对应。 */
export interface SeriesData {
  readonly labels: readonly string[];
  readonly series: readonly { readonly name: string; readonly values: readonly number[] }[];
}

export type SeriesQuery = { operation: 'sum'; series: string } | { operation: 'maxGap'; series: string; other: string } | { operation: 'difference'; series: string; from: string; to: string } | { operation: 'rank'; series: string; order: 'asc' | 'desc' } | { operation: 'share'; series: string; label: string };

export type SeriesResult = { operation: 'sum' | 'difference' | 'share'; value: number } | { operation: 'maxGap'; value: number; labels: string[] } | { operation: 'rank'; rows: { label: string; value: number; rank: number }[] };

// Number 的最小正值写作 5e-324。统一按十进制最小位转成整数，
// 避免 0.3 - 0.2 和 0.2 - 0.1 因二进制舍入漏掉并列的最大差值。
const DECIMALS = 324;

export function units(value: number): bigint {
  const [base, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = base.split('.');
  return BigInt(whole + fraction) * 10n ** BigInt(DECIMALS + Number(exponent) - fraction.length);
}

export function toNumber(value: bigint, divisor = 1n): number {
  // 除法多保留一组小数位，让 Number 在极小值附近也能按最接近的值舍入。
  const result = Number(divisor === 1n ? `${value}e-${DECIMALS}` : `${(value * units(1)) / divisor}e-${DECIMALS * 2}`);
  if (!Number.isFinite(result)) throw new RangeError('Series result overflow.');
  return result;
}

export function validateSeries(input: SeriesData) {
  if (!Array.isArray(input?.labels) || !input.labels.length || !Array.isArray(input.series)) throw new TypeError('Expected labeled series.');
  const { labels } = input;
  const indices = new Map<string, number>();
  for (const [i, label] of labels.entries()) {
    if (typeof label !== 'string' || !label.trim() || indices.has(label)) throw new TypeError('Expected unique labels.');
    indices.set(label, i);
  }
  const series = new Map<string, readonly number[]>();
  for (const item of input.series) {
    if (typeof item?.name !== 'string' || !item.name.trim() || series.has(item.name)) throw new TypeError('Expected unique series names.');
    if (!Array.isArray(item.values) || item.values.length !== labels.length) throw new TypeError('Expected one value per label.');
    for (const value of item.values) if (!Number.isFinite(value)) throw new TypeError('Expected finite values.');
    series.set(item.name, item.values);
  }

  function lookup(name: string) {
    const values = series.get(name);
    if (!values) throw new RangeError('Unknown series.');
    return values;
  }

  function index(label: string) {
    const i = indices.get(label);
    if (i === undefined) throw new RangeError('Unknown label.');
    return i;
  }

  return { index, lookup };
}

/** difference 为 to 减 from，maxGap 取绝对值，share 返回百分数。无效输入或结果溢出时抛错。 */
export function calculateSeries(input: SeriesData, query: SeriesQuery): SeriesResult {
  const { index, lookup } = validateSeries(input);
  const { labels } = input;
  const values = lookup(query.series);
  const { operation } = query;
  switch (operation) {
    case 'sum':
    case 'share': {
      const total = values.reduce((sum, value) => sum + units(value), 0n);
      if (operation === 'sum') return { operation, value: toNumber(total) };
      if (!total || values.some((value) => value < 0)) throw new RangeError('Shares require nonnegative values and a positive total.');
      const part = units(values[index(query.label)]);
      return { operation, value: toNumber((part * units(100)) / total) };
    }
    case 'difference':
      return { operation, value: toNumber(units(values[index(query.to)]) - units(values[index(query.from)])) };
    case 'maxGap': {
      const other = lookup(query.other);
      let max = 0n;
      const tied: string[] = [];
      for (const [i, label] of labels.entries()) {
        const delta = units(values[i]) - units(other[i]);
        const gap = delta < 0n ? -delta : delta;
        if (gap > max) {
          max = gap;
          tied.length = 0;
        }
        if (gap === max) tied.push(label);
      }
      return { operation, value: toNumber(max), labels: tied };
    }
    case 'rank': {
      if (query.order !== 'asc' && query.order !== 'desc') throw new RangeError('Invalid rank order.');
      const rows = labels.map((label, i) => ({ label, value: values[i], rank: 0 }));
      rows.sort((a, b) => (query.order === 'asc' ? a.value - b.value : b.value - a.value));
      for (const [i, row] of rows.entries()) row.rank = i > 0 && row.value === rows[i - 1].value ? rows[i - 1].rank : i + 1;
      return { operation, rows };
    }
    default:
      throw new RangeError('Unknown series operation.');
  }
}
