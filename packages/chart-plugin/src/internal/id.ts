/** 图表插件和图层名使用冒号分隔各部分。 */
export const CHART_ID_PATTERN = /^[^\s:]+$/u;

export function validateChartId(id: unknown) {
  if (id !== undefined && (typeof id !== 'string' || !CHART_ID_PATTERN.test(id))) {
    throw new TypeError('Chart id must be a non-empty string without whitespace or colons.');
  }
}
