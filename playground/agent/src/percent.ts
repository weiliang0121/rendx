// 按十进制四舍五入到两位，避免 toFixed 将 1.005 舍入为 1.00。
const PERCENT = new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 2 });

export function roundPercent(value: number) {
  const rounded = Number(PERCENT.format(value));
  return rounded === 0 ? 0 : rounded;
}
