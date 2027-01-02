export function hourLabel(hour: number) {
  return String(hour).padStart(2, '0') + ' 时';
}

// 原始读数精确到百分位。线性插值后的四分位数和离群界限需要更多位数。
export function degrees(value: number) {
  return value.toFixed(5).replace(/(\.\d{2}.*?)0+$/, '$1');
}
