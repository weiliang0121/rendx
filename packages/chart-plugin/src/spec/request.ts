import { fitCompiledChart } from './fit';
import { chartFrame } from './frame';
import { fail, parseInput, readRows, tryParse, validateReferences } from './input';
import { chartSpecSchema, freeze } from './schema';

import type { Size } from '@weiliang0121/rendx-core';
import type { ParseResult } from './input';
import type { ChartSpec } from './types';

/** 工具输入只传绘图意图。数据集和可用画布由宿主在解析时提供。 */
export interface ChartRequest<T = Record<string, unknown>> extends Omit<ChartSpec<T>, 'data' | 'plot'> {
  readonly data: readonly T[] | { readonly dataset: string };
  readonly plot?: 'auto' | ChartSpec<T>['plot'];
}

export interface ChartRequestOptions {
  readonly datasets?: ReadonlyMap<string, readonly object[]>;
  /** 逻辑像素。自动布局缺省使用 App 的 800 × 600。 */
  readonly size?: Size;
}

export interface ResolvedChartRequest {
  readonly spec: ChartSpec;
  readonly size: Size;
}

export type ChartRequestParseResult = ParseResult<ResolvedChartRequest>;

export const chartRequestSchema = freeze({
  ...chartSpecSchema,
  title: 'Rendx ChartRequest',
  required: ['data', 'channels'],
  properties: {
    ...chartSpecSchema.properties,
    data: {
      description: 'Inline JSON rows or the exact name of a dataset supplied by the host.',
      anyOf: [chartSpecSchema.properties.data, { type: 'object', properties: { dataset: { $ref: '#/$defs/name' } }, required: ['dataset'], additionalProperties: false as const }],
    },
    plot: {
      description: 'Omit or use auto to fit the host canvas. An explicit plot fixes the drawing rectangle in logical pixels.',
      anyOf: [chartSpecSchema.properties.plot, { type: 'string', enum: ['auto'] }],
    },
  },
});

// 只有本模块校验、复制并深度冻结的快照才可跳过逐行复制。普通数组可能在请求间改变。
const prepared = new WeakSet<readonly object[]>();

export function prepareChartDataset(rows: readonly object[]): ChartSpec['data'] {
  const snapshot = freeze(readRows(rows));
  prepared.add(snapshot);
  return snapshot;
}

function resolveRows(data: ChartRequest['data'], datasets: ChartRequestOptions['datasets']) {
  if (!('dataset' in data)) return data;
  const rows = datasets?.get(data.dataset);
  if (rows === undefined) fail('data.dataset', 'references an unknown dataset');
  return prepared.has(rows) ? (rows as ChartSpec['data']) : readRows(rows);
}

function canvasSize({ width, height }: Size): Size {
  if (!Number.isFinite(width) || width <= 0) fail('size.width', 'must be positive and finite');
  if (!Number.isFinite(height) || height <= 0) fail('size.height', 'must be positive and finite');
  return { width, height };
}

/** 将请求解析成普通 ChartSpec 和画布尺寸，供交互插件与静态导出共用。 */
export function parseChartRequest(input: unknown, options: ChartRequestOptions = {}): ResolvedChartRequest {
  return parseInput(input, chartRequestSchema, (value) => {
    const { data, plot = 'auto', ...rest } = value as ChartRequest;
    const declaration = { ...rest, data: resolveRows(data, options.datasets) };
    const size = options.size === undefined ? undefined : canvasSize(options.size);
    if (plot === 'auto') {
      const canvas = size ?? { width: 800, height: 600 };
      const compiled = validateReferences({ ...declaration, plot: canvas });
      return { spec: fitCompiledChart(declaration, canvas, compiled), size: canvas };
    }
    const spec = { ...declaration, plot };
    validateReferences(spec);
    const frame = chartFrame(spec, size);
    return { spec: { ...spec, plot: frame.plot }, size: frame.size };
  });
}

export function safeParseChartRequest(input: unknown, options?: ChartRequestOptions): ChartRequestParseResult {
  return tryParse(() => parseChartRequest(input, options));
}
