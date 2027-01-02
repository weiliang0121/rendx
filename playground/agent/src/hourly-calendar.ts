// 日期和模拟规则随版本固定。服务端只需要日历，不加载观测行。
export const HOURLY_VERSION = '1';
export const TEMPERATURE_DAYS: readonly string[] = Array.from({ length: 14 }, (_, day) => '2026-06-' + String(day + 1).padStart(2, '0'));
