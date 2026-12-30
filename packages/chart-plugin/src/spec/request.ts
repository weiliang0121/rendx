import { fail } from '../internal/input-error';
import { applyChartTransforms, stackFields } from '../transform';
import { createTransformSchema } from '../transform/schema';

import { fitCompiledChart } from './fit';
import { chartFrame } from './frame';
import { parseInput, readRows, tryParse, validateReferences } from './input';
import { chartSpecSchema, freeze } from './schema';

import type { Size } from '@weiliang0121/rendx-core';
import type { ChartTransform } from '../transform';
import type { ChartLayoutDiagnostic } from './fit';
import type { ParseResult } from './input';
import type { ChartMarkSpec, ChartSpec } from './types';

/** 工具输入只传绘图意图。数据集和可用画布由宿主在解析时提供。 */
export interface ChartRequest<T = Record<string, unknown>> extends Omit<ChartSpec<T>, 'data' | 'plot'> {
  readonly data: readonly T[] | { readonly dataset: string };
  /** 按声明顺序处理数据。通道、分面与行键引用最终结果的列。 */
  readonly transform?: readonly ChartTransform[];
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
  /** 只在自动布局产生调整或发现冲突时返回。 */
  readonly diagnostics?: readonly ChartLayoutDiagnostic[];
}

export interface PreparedChartRequest {
  /** 在给定的画布上重新排版。各次调用共享同一份只读结果数据。 */
  layout(size?: Size): ResolvedChartRequest;
}

export type ChartRequestParseResult = ParseResult<ResolvedChartRequest>;

function createRequestSchema() {
  return freeze({
    ...chartSpecSchema,
    title: 'Rendx ChartRequest',
    required: ['data', 'channels'],
    properties: {
      ...chartSpecSchema.properties,
      transform: createTransformSchema(),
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
}

export const chartRequestSchema = /* @__PURE__ */ createRequestSchema();

// 只有本模块校验、复制并深度冻结的快照才可跳过逐行复制。普通数组可能在请求间改变。
const prepared = new WeakSet<readonly object[]>();

export function prepareChartDataset(rows: readonly object[]): ChartSpec['data'] {
  const snapshot = freeze(readRows(rows));
  prepared.add(snapshot);
  return snapshot;
}

export function resolveRows(data: ChartRequest['data'], datasets: ChartRequestOptions['datasets']) {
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

type Declaration = Omit<ChartSpec, 'plot'>;

// 单层柱图和面积图可直接使用末步堆叠或瀑布累计的输出。组合图和自定义基线由调用方为各子层指定。
function stackChannels(spec: Declaration, last: ChartTransform | undefined) {
  if ((last?.type !== 'stack' && last?.type !== 'waterfall') || spec.children) return spec.channels;
  const mark: ChartMarkSpec = typeof spec.mark === 'object' ? spec.mark : { type: spec.mark ?? 'bar' };
  if ((mark.type !== 'bar' && !(mark.type === 'area' && last.type === 'stack')) || mark.options?.baselineChannel !== undefined) return spec.channels;
  const axis = mark.type === 'bar' ? (mark.options?.valueAxis ?? 'y') : 'y';
  const value = spec.channels[axis];
  const [start, end] = stackFields(last);
  if (spec.channels[axis + '0'] !== undefined || (typeof value === 'string' ? value : value?.field) !== end) return spec.channels;
  const scale = typeof value === 'object' ? value.scale : undefined;
  if ((typeof scale === 'object' ? scale.type : scale) === 'log') fail(`channels.${axis}.scale`, 'cannot stack from zero on a log scale');
  return { ...spec.channels, [axis + '0']: start };
}

function resolveDeclaration(value: ChartRequest, datasets: ChartRequestOptions['datasets']) {
  return chartDeclaration(value, resolveRows(value.data, datasets));
}

export function chartDeclaration(value: ChartRequest, rows: ChartSpec['data'], cached?: ChartSpec['data']) {
  const { transform, plot = 'auto', ...rest } = value;
  const declaration = { ...rest, data: cached ?? (transform?.length ? applyChartTransforms(rows, transform) : rows) };
  if (transform?.length) declaration.channels = stackChannels(declaration, transform[transform.length - 1]);
  return { declaration, plot };
}

export function layoutRequest({ declaration, plot }: ReturnType<typeof resolveDeclaration>, requested?: Size): ResolvedChartRequest {
  const size = requested === undefined ? undefined : canvasSize(requested);
  if (plot === 'auto') {
    const canvas = size ?? { width: 800, height: 600 };
    const compiled = validateReferences({ ...declaration, plot: canvas });
    const diagnostics: ChartLayoutDiagnostic[] = [];
    const spec = fitCompiledChart(declaration, canvas, compiled, diagnostics);
    return { spec, size: canvas, ...(diagnostics.length && { diagnostics }) };
  }
  const spec = { ...declaration, plot };
  validateReferences(spec);
  const frame = chartFrame(spec, size);
  return { spec: { ...spec, plot: frame.plot }, size: frame.size };
}

/** 只读取和变换一次输入。每次 layout 从原始布局声明出发，重新校验字段并计算轴与图例。 */
export function prepareChartRequest(input: unknown, options: Pick<ChartRequestOptions, 'datasets'> = {}): PreparedChartRequest {
  const snapshot = parseInput(input, chartRequestSchema, (value) => freeze(resolveDeclaration(value as ChartRequest, options.datasets)));
  return { layout: (size) => layoutRequest(snapshot, size) };
}

/** 将请求解析成普通 ChartSpec 和画布尺寸，供交互插件与静态导出共用。 */
export function parseChartRequest(input: unknown, options: ChartRequestOptions = {}): ResolvedChartRequest {
  return parseInput(input, chartRequestSchema, (value) => layoutRequest(resolveDeclaration(value as ChartRequest, options.datasets), options.size));
}

export function safeParseChartRequest(input: unknown, options?: ChartRequestOptions): ChartRequestParseResult {
  return tryParse(() => parseChartRequest(input, options));
}
