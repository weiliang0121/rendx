import { createArcMark, createAreaMark, createBarMark, createBoxMark, createErrorMark, createHeatmapMark, createLineMark, createPointMark, createViolinMark } from '../mark';

import type { AnyMarkDefinition } from '../types';
import type { ChartCoordSpec, ChartLayerSpec, ChartMarkSpec, ChartSpec } from './types';

function checkLayer(layer: ChartLayerSpec, path: string) {
  if (!layer || typeof layer !== 'object') throw new TypeError(`${path} must specify a mark type`);
  const options = layer.options;
  if (options !== undefined && (!options || typeof options !== 'object' || Array.isArray(options))) throw new TypeError(`${path}.options must be an object`);
  return layer;
}

export function markLayers<T>(spec: ChartSpec<T>): readonly ChartLayerSpec[] {
  if (spec.children !== undefined) {
    if (spec.mark !== undefined) throw new TypeError('Specify either mark or children, not both');
    if (!Array.isArray(spec.children) || !spec.children.length) throw new TypeError('children must be a non-empty array');
    return spec.children.map((child, i) => checkLayer(child, `children[${i}]`));
  }
  const mark = spec.mark === undefined ? 'bar' : spec.mark;
  return [checkLayer(typeof mark === 'string' ? { type: mark } : mark, 'mark')];
}

/** 只在子层声明了选项时创建局部定义，其余使用插件的注册表。 */
export function markDefinition<T>(mark: ChartMarkSpec, path: string, polar?: Extract<ChartCoordSpec, object>): AnyMarkDefinition<T> | undefined {
  switch (mark.type) {
    case 'bar':
      return mark.options && createBarMark<T>(mark.options);
    case 'heatmap':
      return mark.options && createHeatmapMark<T>(mark.options);
    case 'line':
      return mark.options && createLineMark<T>(mark.options);
    case 'area':
      return mark.options && createAreaMark<T>(mark.options);
    case 'point':
      return mark.options && createPointMark<T>(mark.options);
    case 'arc':
      if (mark.options?.radius === 'value' && polar?.innerRadius !== undefined) return createArcMark<T>({ innerRadius: polar.innerRadius, ...mark.options });
      return mark.options && createArcMark<T>(mark.options);
    case 'box':
      return mark.options && createBoxMark<T>(mark.options);
    case 'violin':
      return mark.options && createViolinMark<T>(mark.options);
    case 'errorbar':
      return mark.options && createErrorMark<T>(mark.options);
    default:
      throw new TypeError(`${path}.type is not a built-in mark`);
  }
}

export function bandAxis(mark: ChartMarkSpec) {
  switch (mark.type) {
    case 'heatmap':
      return 'xy';
    case 'bar':
    case 'box':
    case 'violin':
    case 'errorbar':
      return mark.options?.valueAxis === 'x' ? 'y' : 'x';
  }
}

export function needsBaseline(mark: ChartMarkSpec, channel: string) {
  if (mark.type === 'bar') return channel === (mark.options?.valueAxis ?? 'y');
  if (mark.type === 'area') return channel === 'y';
  return mark.type === 'arc' && (channel === 'x' || channel === 'y');
}
