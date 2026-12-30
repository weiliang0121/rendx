export interface NumberFormatOptions {
  /** 小数位，默认 0 */
  precision?: number;
  /** 去掉尾部多余的 0，默认 false */
  trim?: boolean;
  /** 千分位分组，默认 false */
  thousands?: boolean;
  /** 分组符，默认 ',' */
  group?: string;
  /** 小数点符号，默认 '.' */
  decimal?: string;
  /** 百分比：先乘以 100 再加 '%' */
  percent?: boolean;
  /** SI 前缀：k / M / G / T / P / E */
  si?: boolean;
  /** 放在符号与数字之前的文字 */
  prefix?: string;
  /** 放在 SI 和百分号之后的文字 */
  suffix?: string;
}

const SI_PREFIXES = ['', 'k', 'M', 'G', 'T', 'P', 'E'];
const ZH_PREFIXES = ['', '万', '亿', '万亿'];
export const MAX_PRECISION = 20;

/** 直接比较阈值，避免对数舍入把临界值提前进位。 */
export function compactUnit(magnitude: number, mode: 'zh' | 'si') {
  const units = mode === 'zh' ? ZH_PREFIXES : SI_PREFIXES;
  const base = mode === 'zh' ? 10_000 : 1000;
  let index = 0;
  let factor = 1;
  while (index + 1 < units.length && magnitude >= factor * base) {
    index++;
    factor *= base;
  }
  return { factor, unit: units[index] };
}

/**
 * 数字格式化。
 *
 * 用选项而不是 d3 的格式说明符（`",.2f"`）：图表里 90% 的用法是“千分位 + 固定小数”，
 * 用一个字符串 DSL 表达反而要查表；需要组合时选项名自己就说明了意图。
 *
 * 全程只做字符串与算术，不做舍入策略以外的任何推测：`precision` 指的是“小数点后几位”，
 * 与 `toFixed` 一致，包括它对 0.5 的取舍。
 */
export function formatNumber(value: number, options: NumberFormatOptions = {}): string {
  if (!Number.isFinite(value)) return String(value);

  const { precision = 0, trim = false, thousands = false, group = ',', decimal = '.', percent = false, si = false } = options;

  let scaled = percent ? value * 100 : value;
  let unit = percent ? '%' : '';

  if (si && scaled !== 0) {
    const magnitude = Math.floor(Math.log10(Math.abs(scaled)) / 3);
    const index = Math.min(SI_PREFIXES.length - 1, Math.max(0, magnitude));
    scaled /= Math.pow(1000, index);
    unit = `${SI_PREFIXES[index]}${unit}`;
  }

  const digits = Math.min(MAX_PRECISION, Math.max(0, Math.floor(precision)));
  let text = scaled.toFixed(digits);
  // toFixed 在绝对值达到 1e21 后改用科学计数法，指数里的零必须保留。
  if (trim && text.includes('.') && !text.includes('e')) text = text.replace(/\.?0+$/, '');

  const negative = text.startsWith('-');
  if (negative) text = text.slice(1);

  const [integer, fraction] = text.split('.');
  const grouped = thousands ? integer.replace(/\B(?=(\d{3})+(?!\d))/g, () => group) : integer;
  const body = fraction === undefined ? grouped : `${grouped}${decimal}${fraction}`;

  return `${options.prefix ?? ''}${negative ? '-' : ''}${body}${unit}${options.suffix ?? ''}`;
}

/**
 * SI 前缀的快捷方式：`1234 → "1.2k"`。
 *
 * 与 `options.si` 的区别只有默认精度（这里 1 位，那边 0 位），轴上用它读起来更紧凑。
 */
export function formatSI(value: number, precision = 1): string {
  return formatNumber(value, { si: true, precision, trim: true });
}
