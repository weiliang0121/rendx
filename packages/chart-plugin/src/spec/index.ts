import { channelType, channelValue, groupKey } from '../channel/channel';
import { checkTickFormat } from '../guide/format';
import { validateChartId } from '../internal/id';

import { compileChannels } from './channels';
import { compileLayout } from './layout';
import { bandAxis, markDefinition, markLayers } from './marks';
import { compileScale } from './scale';
import { applyChartTheme, applyMarkTheme, colorLayer, specTheme } from './theme';

import type { ChartPluginOptions, MarkSpec } from '../options';
import type { ChannelSpec } from '../types';
import type { ChartLayerSpec, ChartSpec } from './types';

function keyAccessor<T>(field: string) {
  if (typeof field !== 'string' || !field) throw new TypeError('key must be a non-empty field name');
  const channel = { field };
  return (datum: T, index: number) => {
    const key = channelValue(channel, datum, index);
    if (typeof key === 'string' || (typeof key === 'number' && Number.isFinite(key))) return key;
    throw new TypeError(`data[${index}].${field} must be a string or finite number`);
  };
}

/** 只校验实际用于分组的字段。统计通道可携带点列，子层也可覆盖图级通道。 */
function checkGroupFields<T>(spec: ChartSpec<T>, layers: readonly ChartLayerSpec[]) {
  const fields = new Set<string>();
  if (spec.facet) fields.add(spec.facet.field);
  for (const layer of layers) {
    if (layer.type !== 'line' && layer.type !== 'area' && layer.type !== 'bar' && layer.type !== 'point') continue;
    const name = layer.type === 'bar' || layer.type === 'point' ? 'color' : (layer.series ?? spec.series ?? 'series');
    const channel = layer.channels?.[name] ?? spec.channels[name];
    if (channel) fields.add(typeof channel === 'string' ? channel : channel.field);
  }
  for (const field of fields) {
    const channel = { field };
    for (let i = 0; i < spec.data.length; i++) groupKey(channelValue(channel, spec.data[i], i), i, field);
  }
}

function checkGuides<T>(spec: ChartSpec<T>, ids: Map<string, number>, channels: Record<string, ChannelSpec<T>>, children: readonly MarkSpec<T>[], polar: boolean) {
  const { guides } = spec;
  if (guides === undefined) return;
  if (!Array.isArray(guides)) throw new TypeError('guides must be an array');
  guides.forEach((guide, i) => {
    if (guide?.type === 'legend') return;
    if (guide?.type !== 'axis' && guide?.type !== 'grid') throw new TypeError(`guides[${i}].type must be axis, grid or legend`);
    if (polar) throw new TypeError(`guides[${i}] requires cartesian coordinates`);
    // 无 child 的 guide 读取第一个子层的有效标度，含该层覆盖的通道。
    const index = guide.child === undefined ? 0 : ids.get(guide.child);
    if (index === undefined) throw new TypeError(`guides[${i}].child references an unknown layer`);
    if (guide.tick?.format !== undefined) {
      const axis = guide.axis ?? (guide.type === 'grid' ? 'y' : 'x');
      if (axis !== 'x' && axis !== 'y') throw new TypeError(`guides[${i}].axis must be x or y`);
      const channel = spec.children?.[index].channels?.[axis] ?? spec.channels[axis];
      const scale = typeof channel === 'object' ? channel.scale : undefined;
      const kind = typeof scale === 'string' ? scale : scale?.type;
      const compiled = children[index].channels?.[axis] ?? channels[axis];
      checkTickFormat(guide.tick.format, kind === 'time' ? 'time' : channelType(compiled, spec.data), `guides[${i}].tick.format`);
    }
  });
}

/** 编译为常规选项，调用方可以在安装前补上取值函数、自定义 mark 或格式化器。 */
export function compileChartSpec<T>(original: ChartSpec<T>): ChartPluginOptions<T> {
  if (!original || !Array.isArray(original.data)) throw new TypeError('data must be an array');
  validateChartId(original.id);
  const theme = specTheme(original);
  const spec = applyChartTheme(original, theme);
  const layers = markLayers(spec).map((layer) => colorLayer(spec, layer));
  const pathOf = (i: number) => (spec.children ? `children[${i}]` : 'mark');
  const { coord, facet, radial } = compileLayout(spec, layers);
  const channels = compileChannels<T>(spec.channels, layers, radial);
  // 等半径扇区只需要一把半径尺，无须数据里再放一列常量。
  if (!channels.y && layers.every((layer) => layer.type === 'arc' && layer.options?.radius !== 'value')) {
    channels.y = { field: () => undefined, ...compileScale({ type: 'linear', domain: [0, 1] }, 'y', 'channels.y.scale', radial) };
  }
  if (spec.window && !channels.x) throw new TypeError('window requires channels.x');
  const ids = new Map<string, number>();
  const children: MarkSpec<T>[] = layers.map((layer, i) => {
    const path = pathOf(i);
    const definition = applyMarkTheme(markDefinition<T>(layer, path, radial), original, layer, theme, i);
    if (radial && bandAxis(layer)) throw new TypeError(`${path}.type requires cartesian coordinates`);
    if (layer.id !== undefined && (typeof layer.id !== 'string' || !layer.id || ids.has(layer.id))) throw new TypeError(`${path}.id must be a unique non-empty string`);
    let id = layer.id ?? layer.type;
    for (let n = 2; ids.has(id); n++) id = `${layer.type}#${n}`;
    ids.set(id, i);
    const overrides = layer.channels === undefined ? undefined : compileChannels<T>(layer.channels, layers, radial, i);
    const names = ['x', 'y'];
    if (layer.type === 'heatmap') names.push('value');
    if (layer.type === 'bar' && layer.options?.grouped) names.push('color');
    for (const name of names) {
      if (!overrides?.[name] && !channels[name]) throw new TypeError(`${spec.children ? path + '.' : ''}channels.${name} is required`);
    }
    return { type: layer.type, id, definition, channels: overrides, series: layer.series, clip: layer.clip };
  });
  checkGroupFields(spec, layers);
  checkGuides(spec, ids, channels, children, !!radial);
  const { id, data, key, guides, window, performance, clip, transition, warnings, series, brush, tooltip, accessibility } = spec;
  return { id, background: theme?.background, data, key: key === undefined ? undefined : keyAccessor<T>(key), channels, children, coord, facet, guides, window, performance, clip, transition, warnings, series, brush, tooltip, accessibility };
}
