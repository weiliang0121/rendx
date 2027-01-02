import { ChartActionError } from './protocol.ts';
import { resolveChart } from './resolve-chart.ts';

import type { View } from './protocol.ts';

// 数据生成规则和维度顺序与版本绑定。保留旧版本才能在恢复会话时复算历史答案。
export const DATASET_ID = 'retail-2025-v1';
const TITLE = '2025 年门店经营（模拟）';
const DIMENSIONS = {
  月份: Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0') + '月'),
  城市: ['北京', '上海', '杭州', '深圳', '成都', '武汉', '南京', '西安', '苏州', '广州'],
  渠道: ['线上', '线下'],
  品类: ['数码', '家居', '服饰', '食品', '运动'],
};
const METRICS = { 订单量: '单', 实收: '元', 退款: '元' };
type Dimension = keyof typeof DIMENSIONS;
type Metric = keyof typeof METRICS;
const DIMENSION_NAMES = Object.keys(DIMENSIONS) as Dimension[];
const METRIC_NAMES = Object.keys(METRICS) as Metric[];
const ROW_COUNT = DIMENSION_NAMES.reduce((count, name) => count * DIMENSIONS[name].length, 1);

// 每个组合恰好一行。金额用整数元，求和和排序均无小数舍入。按需生成，不在页面启动时构造明细表。
function* rows() {
  const prices = [265, 131, 95, 37, 153];
  let seed = 2025;
  for (const [m, 月份] of DIMENSIONS.月份.entries()) {
    for (const [c, 城市] of DIMENSIONS.城市.entries()) {
      for (const 渠道 of DIMENSIONS.渠道) {
        for (const [p, 品类] of DIMENSIONS.品类.entries()) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const 订单量 = 70 + m * 4 + (c % 4) * 15 + (渠道 === '线上' ? 28 : 0) + (seed % 101);
          const 实收 = 订单量 * (prices[p] + (seed % 23));
          const 退款 = Math.round((实收 * (1 + (seed % 7))) / 100);
          yield { 月份, 城市, 渠道, 品类, 订单量, 实收, 退款 };
        }
      }
    }
  }
}

interface DatasetContext {
  datasetId: string;
  title: string;
  rowCount: number;
  dimensions: Record<string, string[]>;
  metrics: Record<string, string>;
}

interface FullDatasetContext extends DatasetContext {
  columns: string[];
  rows: (string | number)[][];
}

/** 仅全量对照组附带明细。元数据与表格均可由调用者独立修改。 */
export function datasetContext(full: true): FullDatasetContext;
export function datasetContext(full: boolean): DatasetContext;
export function datasetContext(full: boolean): DatasetContext | FullDatasetContext {
  const dimensions = Object.fromEntries(DIMENSION_NAMES.map((name) => [name, [...DIMENSIONS[name]]]));
  const context = { datasetId: DATASET_ID, title: TITLE, rowCount: ROW_COUNT, dimensions, metrics: { ...METRICS } };
  if (!full) return context;
  const columns = [...DIMENSION_NAMES, ...METRIC_NAMES];
  return { ...context, columns, rows: Array.from(rows(), (row) => columns.map((name) => row[name])) };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

function dimension(name: unknown): name is Dimension {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(DIMENSIONS, name);
}

function metricName(name: unknown): name is Metric {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(METRICS, name);
}

function readFilters(filters: unknown = {}) {
  if (!record(filters) || !Object.keys(filters).every(dimension)) throw new ChartActionError('筛选条件只支持月份、城市、渠道和品类。');
  const result: [Dimension, string[]][] = [];
  for (const name of DIMENSION_NAMES) {
    if (!(name in filters)) continue;
    const values = filters[name];
    const choices = DIMENSIONS[name];
    if (!Array.isArray(values) || !values.length || values.length > choices.length || values.includes(undefined) || new Set(values).size !== values.length || !values.every((value) => choices.includes(value))) throw new ChartActionError('请从数据集的' + name + '中选择不重复的筛选项。');
    result.push([name, values]);
  }
  return result;
}

const FIELDS = ['datasetId', 'metric', 'filters', 'groupBy', 'order', 'limit', 'mark'];

/** 同一维度的多选取并集，不同维度取交集。分组后再按合计排序和截取。 */
export function resolveQuery(input: unknown): { view: View; caption: string } | { text: string } {
  if (!record(input) || Object.keys(input).some((key) => !FIELDS.includes(key))) throw new ChartActionError('请只使用数据查询工具支持的字段。');
  const { datasetId, metric, groupBy, order, limit, mark = 'bar' } = input;
  if (datasetId !== DATASET_ID) throw new ChartActionError('数据集 ID 与当前版本不符。');
  if (!metricName(metric)) throw new ChartActionError('请选择订单量、实收或退款。');
  if (groupBy !== undefined && !dimension(groupBy)) throw new ChartActionError('请按月份、城市、渠道或品类分组。');
  if (!groupBy && ('mark' in input || 'order' in input || 'limit' in input)) throw new ChartActionError('仅分组查询支持绘图、排序和截取。');
  if (order !== undefined && order !== 'asc' && order !== 'desc') throw new ChartActionError('请用 asc 升序或 desc 降序。');
  if (limit !== undefined && (!order || typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 48)) throw new ChartActionError('截取前几项时，请指定排序方向和 1 至 48 的整数。');
  const filters = readFilters(input.filters);
  const totals = new Map<string, number>();
  let count = 0;
  for (const row of rows()) {
    if (!filters.every(([name, choices]) => choices.includes(row[name]))) continue;
    count++;
    const key = groupBy ? row[groupBy] : '';
    totals.set(key, (totals.get(key) ?? 0) + row[metric]);
  }
  if (!count) throw new ChartActionError('没有符合条件的记录，请调整筛选范围。');
  const unit = METRICS[metric];
  if (!groupBy) return { text: String(totals.get('')) + unit };

  // 生成器按各维度天然顺序产出。稳定排序可保留并列项的原顺序。
  const groups = [...totals];
  if (order) groups.sort((a, b) => (order === 'desc' ? b[1] - a[1] : a[1] - b[1]));
  const selected = groups.slice(0, limit);
  const labels = selected.map(([name]) => name);
  const series = [{ name: metric, values: selected.map(([, value]) => value) }];
  const title = '2025 年' + (groupBy === '月份' ? '月度' : '各' + groupBy) + metric;
  const { view } = resolveChart({ source: 'custom', scope: 'all', title, unit, mark, labels, series });
  const details = filters.map(([name, values]) => name + '为' + values.join('、'));
  details.push('按' + groupBy + '汇总 ' + count + ' 条记录的' + metric);
  if (order) details.push(order === 'desc' ? '从高到低排列' : '从低到高排列');
  if (selected.length < groups.length) details.push('保留前 ' + selected.length + ' 项');
  return { view, caption: TITLE + '，' + details.join('，') + '。' };
}
