import { APPLY_CHART, chartPlugin } from '../plugin';

import { compileChartSpec } from './index';
import { parseInput, tryParse, withInputErrors } from './input';
import { markLayers } from './marks';
import { patchRequest } from './patch';
import { chartDeclaration, chartRequestSchema, layoutRequest, resolveRows } from './request';
import { freeze } from './schema';

import type { ChartPlugin } from '../plugin';
import type { ChartRequest, ChartRequestOptions, ChartRequestParseResult, ResolvedChartRequest } from './request';
import type { ChartSpec } from './types';

/** 每个会话管理一张图。宿主负责安装、调整画布尺寸和卸载插件。 */
export interface ChartSession {
  readonly chart: ChartPlugin;
  /** 最近一次成功提交的原始声明，包含变换前的行或数据集名称。 */
  readonly request: ChartRequest;
  /** 本次布局和静态导出共用的只读结果。 */
  readonly current: ResolvedChartRequest;
  /** 接受 ChartPatch 对象或 JSON 文本。传入 datasets 刷新命名数据集，传入 size 重新排版。 */
  update(patch: unknown, options?: ChartRequestOptions): ResolvedChartRequest;
  /** 声明校验失败时返回字段路径，原图仍可继续更新。 */
  safeUpdate(patch: unknown, options?: ChartRequestOptions): ChartRequestParseResult;
}

// 保留原始数据快照。纯配置更新不重复执行变换，也不读取宿主可能已经改写的数据集。
function prepare(request: ChartRequest, options: ChartRequestOptions, previous?: Snapshot) {
  const datasets = options.datasets ?? previous?.datasets;
  const size = options.size ? { width: options.size.width, height: options.size.height } : previous?.size;
  const reuse = previous && previous.request.data === request.data && (!('dataset' in request.data) || !options.datasets);
  const rows = reuse ? previous.rows : freeze(resolveRows(request.data, datasets));
  const cached = previous && previous.rows === rows && previous.request.transform === request.transform ? previous.current.spec.data : undefined;
  const current = freeze(layoutRequest(chartDeclaration(request, rows, cached), size));
  return { request: freeze(request), rows, current, datasets, size };
}

interface Snapshot extends ChartRequestOptions {
  request: ChartRequest;
  rows: ChartSpec['data'];
  current: ResolvedChartRequest;
}

// 原始请求只做浅比较，避免在每次行编辑时遍历数据。绘图配置按字段递归比较。
function sameFields<T extends object>(before: T, after: T, equal: (a: unknown, b: unknown) => boolean = Object.is) {
  if (before === after) return true;
  const keys = Object.keys(before) as (keyof T)[];
  return keys.length === Object.keys(after).length && keys.every((key) => Object.prototype.hasOwnProperty.call(after, key) && equal(before[key], after[key]));
}

// 会话配置是已校验的 JSON。对象键顺序无关，分类域、调色板等数组的顺序有意义。
function sameConfig(before: unknown, after: unknown): boolean {
  if (before === after) return true;
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object') return false;
  if (Array.isArray(before)) return Array.isArray(after) && before.length === after.length && before.every((item, i) => sameConfig(item, after[i]));
  return !Array.isArray(after) && sameFields(before, after, sameConfig);
}

// 创建节点时写入的样式依赖主题、子层位置与图形选项。图形相同的层只需换用新的更新函数。
function reusableLayers(before: ChartSpec, after: ChartSpec, ids: readonly string[]) {
  const result = new Set<string>();
  if (!sameConfig(before.theme, after.theme) || !sameConfig(before.coord, after.coord) || !sameConfig(before.channels, after.channels) || before.series !== after.series) return result;
  const layers = markLayers(before);
  markLayers(after).forEach((layer, i) => {
    if (sameConfig(layers[i], layer)) result.add(ids[i]);
  });
  return result;
}

function brushChanged(before: ChartSpec, after: ChartSpec) {
  if (!before.brush) return false;
  if (before.coord === after.coord && before.facet?.field === after.facet?.field && before.mark === after.mark && before.children === after.children && sameFields(before.channels, after.channels)) return false;
  const axes = before.brush.axes ?? 'x';
  const driver = (spec: ChartSpec) => {
    const layer = markLayers(spec)[0];
    return [spec.coord, spec.facet?.field, layer.type, layer.id, ...Array.from(axes, (axis) => layer.channels?.[axis] ?? spec.channels[axis])];
  };
  return !sameConfig(driver(before), driver(after));
}

/** 从原始 ChartRequest 开始更新。补丁先合并、变换和校验，成功后才同步到同一插件。 */
export function createChartSession(input: unknown, options: ChartRequestOptions = {}): ChartSession {
  let state = parseInput(input, chartRequestSchema, (value) => prepare(value as ChartRequest, options));
  const chart = chartPlugin(compileChartSpec(state.current.spec));

  function plan(patch: unknown, options: ChartRequestOptions = {}) {
    const request = patchRequest(state.request, patch);
    if (!options.datasets && !options.size && sameFields(state.request, request)) return () => state.current;
    return withInputErrors(() => {
      const next = prepare(request, options, state);
      const before = state.current.spec;
      const after = next.current.spec;
      const compiled = compileChartSpec(after);
      const reusable = reusableLayers(before, after, chart.children);
      const resetBrush = brushChanged(before, after);
      const keepPlots = sameConfig(before.coord, after.coord) && before.facet?.field === after.facet?.field;
      // 只把输入错误返回给 Agent。宿主渲染异常由调用方单独处理。
      return () => {
        chart[APPLY_CHART](compiled, reusable, resetBrush, keepPlots);
        state = next;
        return state.current;
      };
    });
  }

  return {
    chart,
    get request() {
      return state.request;
    },
    get current() {
      return state.current;
    },
    update: (patch, options) => plan(patch, options)(),
    safeUpdate(patch, options) {
      const result = tryParse(() => plan(patch, options));
      return result.success ? { success: true, data: result.data() } : result;
    },
  };
}
