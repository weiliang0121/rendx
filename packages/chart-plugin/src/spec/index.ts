import { channelValue } from '../channel';
import { validateChartId } from '../internal/id';
import { chartPlugin } from '../plugin';

import { compileChannels } from './channels';
import { compileLayout } from './layout';
import { bandAxis, markDefinition, markLayers } from './marks';
import { compileScale } from './scale';
import { applyChartTheme, applySeriesTheme, resolveChartTheme } from './theme';

import type { ChartPluginOptions, MarkSpec } from '../options';
import type { ChartPlugin } from '../plugin';
import type { ChartGuideSpec, ChartSpec } from './types';

function keyAccessor<T>(field: string) {
  if (typeof field !== 'string' || !field) throw new TypeError('key must be a non-empty field name');
  const channel = { field };
  return (datum: T, index: number) => {
    const key = channelValue(channel, datum, index);
    if (typeof key === 'string' || (typeof key === 'number' && Number.isFinite(key))) return key;
    throw new TypeError(`data[${index}].${field} must be a string or finite number`);
  };
}

function checkGuides(guides: readonly ChartGuideSpec[], ids: Set<string>, polar: boolean) {
  if (!Array.isArray(guides)) throw new TypeError('guides must be an array');
  guides.forEach((guide, i) => {
    if (guide?.type === 'legend') return;
    if (guide?.type !== 'axis' && guide?.type !== 'grid') throw new TypeError(`guides[${i}].type must be axis, grid or legend`);
    if (polar) throw new TypeError(`guides[${i}] requires cartesian coordinates`);
    if (guide.child !== undefined && !ids.has(guide.child)) throw new TypeError(`guides[${i}].child references an unknown layer`);
  });
}

/** 编译为常规选项，调用方可以在安装前补上取值函数、自定义 mark 或格式化器。 */
export function compileChartSpec<T>(original: ChartSpec<T>): ChartPluginOptions<T> {
  if (!original || !Array.isArray(original.data)) throw new TypeError('data must be an array');
  validateChartId(original.id);
  const theme = original.theme === undefined ? undefined : resolveChartTheme(original.theme);
  const spec = applyChartTheme(original, theme);
  const layers = markLayers(spec);
  const pathOf = (i: number) => (spec.children ? `children[${i}]` : 'mark');
  const { coord, facet, radial } = compileLayout(spec, layers);
  const channels = compileChannels<T>(spec.channels, layers, radial);
  // 等半径扇区只需要一把半径尺，无须数据里再放一列常量。
  if (!channels.y && layers.every((layer) => layer.type === 'arc' && layer.options?.radius !== 'value')) {
    channels.y = { field: () => undefined, ...compileScale({ type: 'linear', domain: [0, 1] }, 'y', 'channels.y.scale', radial) };
  }
  if (spec.window && !channels.x) throw new TypeError('window requires channels.x');
  const ids = new Set<string>();
  const children: MarkSpec<T>[] = layers.map((layer, i) => {
    const path = pathOf(i);
    const definition = applySeriesTheme(markDefinition<T>(layer, path, radial), original, layer, theme, i);
    if (radial && bandAxis(layer)) throw new TypeError(`${path}.type requires cartesian coordinates`);
    if (layer.id !== undefined && (typeof layer.id !== 'string' || !layer.id || ids.has(layer.id))) throw new TypeError(`${path}.id must be a unique non-empty string`);
    let id = layer.id ?? layer.type;
    for (let n = 2; ids.has(id); n++) id = `${layer.type}#${n}`;
    ids.add(id);
    const overrides = layer.channels === undefined ? undefined : compileChannels<T>(layer.channels, layers, radial, i);
    for (const name of ['x', 'y']) {
      if (!overrides?.[name] && !channels[name]) throw new TypeError(`${spec.children ? path + '.' : ''}channels.${name} is required`);
    }
    return { type: layer.type, id, definition, channels: overrides, series: layer.series, clip: layer.clip };
  });
  if (spec.guides !== undefined) checkGuides(spec.guides, ids, !!radial);
  const { id, data, key, guides, window, performance, clip, transition, warnings, series, brush, tooltip } = spec;
  return { id, background: theme?.background, data, key: key === undefined ? undefined : keyAccessor<T>(key), channels, children, coord, facet, guides, window, performance, clip, transition, warnings, series, brush, tooltip };
}

/** 用声明创建和 chartPlugin() 同一个可更新的图表插件。 */
export function chartFromSpec<T>(spec: ChartSpec<T>): ChartPlugin<T> {
  return chartPlugin(compileChartSpec(spec));
}
