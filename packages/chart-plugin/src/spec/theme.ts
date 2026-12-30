import { toKey } from '../channel';
import { defaultSeries } from '../palette/series';

import { markLayers } from './marks';

import type { AnyMarkDefinition, Key, SeriesMarkDefinition } from '../types';
import type { ChartGuideSpec, ChartLayerSpec, ChartSpec } from './types';

/** 解析后的图表主题。颜色交由绘制后端解释，解析过程不访问 DOM。 */
export interface ChartTheme {
  readonly base: 'light' | 'dark';
  readonly background: string;
  readonly foreground: string;
  readonly muted: string;
  readonly grid: string;
  readonly axis: string;
  /** 子层和图例项按顺序循环取色，折线与面积按系列键取色，扇区按原始行下标取色。 */
  readonly palette: readonly string[];
  readonly fontFamily: string;
}

export type ChartThemeSpec = ChartTheme['base'] | Partial<ChartTheme>;

const PRESETS = {
  light: { background: '#ffffff', foreground: '#364152', muted: '#56606d', grid: '#eef1f5', axis: '#c8d0da' },
  dark: { background: '#171717', foreground: '#f5f5f5', muted: '#b4b4b4', grid: '#333333', axis: '#606060' },
};

function nonEmpty(value: string, path: string) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${path} must be a non-empty string`);
  return value;
}

/** 省略 base 时从浅色预设开始。每次返回独立的色表，便于复用同一份声明。 */
export function resolveChartTheme(theme: ChartThemeSpec = 'light'): ChartTheme {
  const options = typeof theme === 'string' ? { base: theme } : theme;
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('theme must be light, dark or an object');
  const { base = 'light' } = options;
  if (base !== 'light' && base !== 'dark') throw new TypeError('theme.base must be light or dark');
  const preset = PRESETS[base];
  const { background = preset.background, foreground = preset.foreground, muted = preset.muted, grid = preset.grid, axis = preset.axis, fontFamily = 'sans-serif', palette = defaultSeries(base) } = options;
  if (!Array.isArray(palette) || !palette.length) throw new TypeError('theme.palette must be a non-empty array');
  return {
    base,
    background: nonEmpty(background, 'theme.background'),
    foreground: nonEmpty(foreground, 'theme.foreground'),
    muted: nonEmpty(muted, 'theme.muted'),
    grid: nonEmpty(grid, 'theme.grid'),
    axis: nonEmpty(axis, 'theme.axis'),
    fontFamily: nonEmpty(fontFamily, 'theme.fontFamily'),
    palette: Array.from(palette, (color, i) => nonEmpty(color, `theme.palette[${i}]`)),
  };
}

function styleLayer(layer: ChartLayerSpec, i: number, theme: ChartTheme): ChartLayerSpec {
  const color = theme.palette[i % theme.palette.length];
  switch (layer.type) {
    case 'line':
    case 'errorbar':
      return { ...layer, options: { ...layer.options, stroke: layer.options?.stroke ?? color } };
    case 'box':
      return { ...layer, options: { ...layer.options, fill: layer.options?.fill ?? color, stroke: layer.options?.stroke ?? theme.muted } };
    case 'violin':
      return { ...layer, options: { ...layer.options, fill: layer.options?.fill ?? color, stroke: layer.options?.stroke ?? theme.muted } };
    case 'arc':
      // arc 的 update 每帧按 palette 覆盖 fill，显式单色时不能注入主题色表。
      if (layer.options?.fill !== undefined || layer.options?.palette !== undefined) return layer;
      return { ...layer, options: { ...layer.options, palette: theme.palette } };
    default:
      return { ...layer, options: { ...layer.options, fill: layer.options?.fill ?? color } };
  }
}

/** 按首次绘制顺序取色。色表用完后按系列键复用颜色，缓存最多保留与色表等长的键。 */
function seriesColors(palette: readonly string[], offset: number) {
  const colors = new Map<Key, string>();
  return (key: Key) => {
    const known = colors.get(key);
    if (known !== undefined) return known;
    if (colors.size < palette.length) {
      const color = palette[(offset + colors.size) % palette.length];
      colors.set(key, color);
      return color;
    }
    const text = String(key);
    let hash = 0;
    for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) >>> 0;
    return palette[(offset + hash) % palette.length];
  };
}

/** 同一子层的所有面板共用一个局部定义。只读每个系列的第一行，无须扫描窗口外的数据。 */
export function applySeriesTheme<T>(definition: AnyMarkDefinition<T> | undefined, original: ChartSpec<T>, layer: ChartLayerSpec, theme: ChartTheme | undefined, index: number): AnyMarkDefinition<T> | undefined {
  if (!theme || !definition?.series || theme.palette.length === 1) return definition;
  const series = layer.series ?? (original.series || 'series');
  if (!layer.channels?.[series] && !original.channels[series]) return definition;
  const mark = original.children?.[index] ?? original.mark;
  if (typeof mark === 'object' && ((mark.type === 'line' && mark.options?.stroke !== undefined) || (mark.type === 'area' && mark.options?.fill !== undefined))) return definition;
  const attribute = layer.type === 'line' ? 'stroke' : 'fill';
  const colorOf = seriesColors(theme.palette, index);
  return {
    ...definition,
    update(node, rows, ctx) {
      if (rows.length) {
        const color = colorOf(toKey(rows[0].values[series]));
        if (node.attrs.get(attribute) !== color) node.attrs.set(attribute, color);
      }
      definition.update(node, rows, ctx);
    },
  } satisfies SeriesMarkDefinition<T>;
}

function styleGuide(guide: ChartGuideSpec, theme: ChartTheme): ChartGuideSpec {
  switch (guide?.type) {
    case 'grid':
      return { ...guide, stroke: guide.stroke ?? theme.grid };
    case 'axis':
      return {
        ...guide,
        line: { ...guide.line, color: guide.line?.color ?? theme.axis },
        label: { ...guide.label, fill: guide.label?.fill ?? theme.muted, fontFamily: guide.label?.fontFamily ?? theme.fontFamily },
        title: guide.title && { ...guide.title, fill: guide.title.fill ?? theme.foreground },
      };
    case 'legend':
      return {
        ...guide,
        fill: guide.fill ?? theme.muted,
        fontFamily: guide.fontFamily ?? theme.fontFamily,
        title: guide.title && { ...guide.title, fill: guide.title.fill ?? theme.foreground },
        items: guide.items.map((item, i) => ({ ...item, color: item.color ?? theme.palette[i % theme.palette.length] })),
      };
    default:
      return guide;
  }
}

/** 仅为已经声明的组件填充样式，省略主题时保留原有 mark 注册表和默认值。 */
export function applyChartTheme<T>(spec: ChartSpec<T>, theme = spec.theme === undefined ? undefined : resolveChartTheme(spec.theme)): ChartSpec<T> {
  if (theme === undefined) return spec;
  const layers = markLayers(spec).map((layer, i) => styleLayer(layer, i, theme));
  const { facet, guides, tooltip, brush } = spec;
  return {
    ...spec,
    ...(spec.children ? { children: layers } : { mark: layers[0] }),
    guides: Array.isArray(guides) ? guides.map((guide) => styleGuide(guide, theme)) : guides,
    facet: facet && { ...facet, titleStyle: { fill: facet.titleStyle?.fill ?? theme.foreground, fontFamily: facet.titleStyle?.fontFamily ?? theme.fontFamily } },
    tooltip: tooltip && {
      ...tooltip,
      fill: tooltip.fill ?? theme.background,
      stroke: tooltip.stroke ?? theme.axis,
      color: tooltip.color ?? theme.foreground,
      fontFamily: tooltip.fontFamily ?? theme.fontFamily,
      crosshair: tooltip.crosshair && { stroke: tooltip.crosshair.stroke ?? theme.muted },
    },
    brush: brush && {
      ...brush,
      stroke: brush.stroke ?? theme.palette[0],
      fill: brush.fill ?? (theme.base === 'dark' ? 'rgba(255, 255, 255, 0.14)' : 'rgba(0, 0, 0, 0.14)'),
    },
  };
}
