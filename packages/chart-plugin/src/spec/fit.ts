import { cartesian } from '../coord';
import { ChannelResolver } from '../internal/channels';
import { FacetLayout } from '../internal/facets';
import { ChartRows } from '../internal/rows';
import { estimateTextWidth } from '../text';

import { axisSide, fitAxis } from './fit-axis';
import { compileChartSpec } from './index';

import type { Size } from '@weiliang0121/rendx-core';
import type { AxisSide, LegendGuideOptions } from '../guide';
import type { ChartPluginOptions } from '../options';
import type { ChannelSpec, PlotRect } from '../types';
import type { ChartGuideSpec, ChartSpec } from './types';

type Margins = Record<AxisSide, number>;
const SIDES = ['top', 'bottom', 'left', 'right'] as const;
const PAD = 6;

function margins(): Margins {
  return { left: 0, right: 0, top: 0, bottom: 0 };
}

function checkSize({ width, height }: Size) {
  if (!(width > 0 && Number.isFinite(width))) throw new RangeError('size.width must leave positive space for each plot');
  if (!(height > 0 && Number.isFinite(height))) throw new RangeError('size.height must leave positive space for each plot');
}

/** 图例沿用屏幕坐标，空间不足时先减列再平移。只在占用画布比例最小的一边扣出图例带。 */
function fitLegend(legend: LegendGuideOptions, size: Size, reserved: Margins, themed: boolean) {
  const { items, title, fontSize = 11, swatchWidth = 10, swatchGap = 6, swatchHeight = 10 } = legend;
  if (!items.length && !title) return legend;
  let labelWidth = 0;
  for (const item of items) labelWidth = Math.max(labelWidth, estimateTextWidth(item.label, fontSize) + (item.color || themed ? swatchWidth + swatchGap : 0));
  const itemWidth = legend.itemWidth ?? Math.max(96, Math.ceil(labelWidth) + PAD);
  const itemHeight = legend.itemHeight ?? Math.max(20, Math.ceil(fontSize * 1.2), swatchHeight);
  const capacity = Math.floor((size.width - 2 * PAD - labelWidth) / itemWidth) + 1;
  const columns = Math.max(1, Math.min(legend.columns ?? 1, capacity));
  const rows = Math.ceil(items.length / columns);
  const titleSize = title?.fontSize ?? 12;
  const width = Math.max(title ? estimateTextWidth(title.text, titleSize) : 0, items.length ? (Math.ceil(items.length / rows) - 1) * itemWidth + labelWidth : 0);
  const height = (title ? titleSize + 8 : 0) + rows * itemHeight;
  if (width + 2 * PAD > size.width) throw new RangeError('size.width must accommodate the legend labels');
  if (height + 2 * PAD > size.height) throw new RangeError('size.height must accommodate the legend rows');
  const x = Math.max(0, Math.min(legend.x, size.width - width - PAD));
  const y = Math.max(0, Math.min(legend.y, size.height - height - PAD));
  const depth = { left: x + width, top: y + height, right: size.width - x, bottom: size.height - y };
  const fraction = (side: AxisSide) => depth[side] / (side === 'left' || side === 'right' ? size.width : size.height);
  const edge = SIDES.reduce((a, b) => (fraction(b) < fraction(a) ? b : a));
  reserved[edge] = Math.max(reserved[edge], Math.ceil(depth[edge]) + PAD);
  return { ...legend, x, y, columns, itemWidth, itemHeight };
}

/** 与 guide 渲染器使用同一份有效通道和面板域，调整尺寸时复用已聚合的域。 */
function createAxisScales<T>(rows: ChartRows<T>, layout: FacetLayout<T>, options: ChartPluginOptions<T>) {
  const resolvers = new Map<ChannelSpec<T>, ChannelResolver<T>>();
  return (guide: Extract<ChartGuideSpec, { type: 'axis' }>) => {
    const name = guide.axis ?? 'x';
    const { panels, facet } = layout;
    // 空分面只在外层 plot 绘制图级标度，没有子层运行态或分面标题。
    if (!panels.length && guide.child !== undefined) return [];
    const child = guide.child === undefined ? options.children?.[0] : options.children?.find((layer) => layer.id === guide.child);
    const channel = (panels.length ? child?.channels?.[name] : undefined) ?? options.channels?.[name];
    if (!channel) return [];
    let resolver = resolvers.get(channel);
    if (!resolver) {
      resolver = new ChannelResolver(rows, layout, { channels: { [name]: channel } });
      resolvers.set(channel, resolver);
    } else {
      resolver.invalidateLayout();
    }
    if (!panels.length) return [resolver.resolve().scales[name]].filter(Boolean);
    // edge 的横轴只在最后一行，纵轴只在对应的边列。隐藏面板的长标签不挤占可用空间。
    let visible = panels;
    if (facet?.guides === 'edge') {
      const { columns } = facet;
      const col = guide.side === 'right' ? columns - 1 : 0;
      visible = name === 'x' ? panels.slice(Math.floor((panels.length - 1) / columns) * columns) : panels.filter((panel) => panel.index % columns === col);
    }
    // shared 的所有格子尺寸、域均相同；free 按每一格的实际标签计算。
    if (facet?.scales !== 'free') visible = visible.slice(0, 1);
    return visible.map((panel) => resolver.resolvePanel(panel.id).scales[name]).filter(Boolean);
  };
}

/**
 * 按逻辑像素推导一份可复用的显式声明。域与刻度沿用插件的实现，文字宽度只依赖字符和字号。
 * 尺寸或数据改变后，从原声明重新求值；已给定的 tick 策略、轴带厚度和偏移优先。
 */
export function fitChartSpec<T>(spec: Omit<ChartSpec<T>, 'plot'>, size: Size): ChartSpec<T> {
  checkSize(size);
  if (spec.mark !== undefined && spec.children !== undefined) throw new TypeError('children must not be used together with mark');
  return fitCompiledChart(spec, size, compileChartSpec({ ...spec, plot: size }));
}

/** 解析工具请求时，复用字段校验阶段编译好的通道、标度和分面配置。 */
export function fitCompiledChart<T>(spec: Omit<ChartSpec<T>, 'plot'>, size: Size, options: ChartPluginOptions<T>): ChartSpec<T> {
  const reserved = margins();
  const guides = spec.guides?.map((guide) => (guide.type === 'legend' ? fitLegend(guide, size, reserved, spec.theme !== undefined) : guide));
  const hasAxes = guides?.some((guide) => guide.type === 'axis');
  if (hasAxes || SIDES.some((side) => reserved[side] > 0)) for (const side of SIDES) reserved[side] = Math.max(PAD, reserved[side]);

  const rows = new ChartRows(options);
  const layout = new FacetLayout(rows, {});
  const scalesFor = createAxisScales(rows, layout, options);
  const outer = margins();
  const gap = { x: spec.facet?.gap?.x ?? 0, y: spec.facet?.gap?.y ?? 0 };
  const titleHeight = spec.facet?.titleHeight ?? 0;
  const edge = spec.facet?.guides === 'edge';
  const columns = spec.facet?.columns ?? 1;
  // 每轮只增加留白，防止刻度数跨档时在两套尺寸间振荡。
  for (let pass = 0; ; pass++) {
    const x = reserved.left + outer.left;
    const y = reserved.top + outer.top;
    const plot = { x, y, width: size.width - x - reserved.right - outer.right, height: size.height - y - reserved.bottom - outer.bottom };
    checkSize(plot);
    const facet = spec.facet && { ...spec.facet, gap: { ...gap } };
    layout.coord = cartesian(plot);
    if (options.facet) layout.facet = { ...options.facet, gap };
    layout.sync();
    const panels = layout.panels;
    const cell = panels[0]?.plot ?? plot;
    checkSize(cell);
    if (options.coord?.kind === 'polar') checkRadius(spec.coord, cell);
    if (!hasAxes && !titleHeight) return { ...spec, plot, ...(guides && { guides }) };

    const bands = margins();
    const ends = margins();
    // 分面标题在 plot 上方 6px 处，向上预留一行 11px 的字。
    if (titleHeight && panels.length) {
      bands.top = 18;
      for (const panel of panels) ends.left = ends.right = Math.max(ends.left, (estimateTextWidth(panel.title ?? '', 11) - cell.width) / 2);
    }
    const fitted = guides?.map((guide): ChartGuideSpec => {
      if (guide.type !== 'axis') return guide;
      const scales = scalesFor(guide);
      if (!scales.length) return guide;
      const side = axisSide(guide);
      const horizontal = guide.axis !== 'y';
      const result = fitAxis(guide, scales, horizontal ? cell.width : cell.height, bands[side] ? bands[side] + PAD : 0);
      bands[side] = Math.max(bands[side], result.thickness);
      const start = horizontal ? 'left' : 'top';
      const end = horizontal ? 'right' : 'bottom';
      ends[start] = Math.max(ends[start], result.before);
      ends[end] = Math.max(ends[end], result.after);
      return result.guide;
    });

    const next = margins();
    for (const side of SIDES) next[side] = Math.ceil(Math.max(bands[side], ends[side]));
    if (panels.length) next.top = Math.max(0, next.top - titleHeight);
    const nextX = panels.length > 1 && columns > 1 ? Math.max(gap.x, (edge ? Math.ceil(ends.left + ends.right) : next.left + next.right) + PAD) : gap.x;
    const nextY = panels.length > columns ? Math.max(gap.y, next.top + (edge ? Math.ceil(ends.bottom) : next.bottom) + PAD) : gap.y;
    const growX = next.left > outer.left || next.right > outer.right || nextX > gap.x;
    const growY = next.top > outer.top || next.bottom > outer.bottom || nextY > gap.y;
    if (!growX && !growY) return { ...spec, plot, ...(fitted && { guides: fitted }), ...(facet && { facet }) };
    if (pass >= 8) throw new RangeError(`size.${growX ? 'width' : 'height'} must accommodate the axis labels`);
    for (const side of SIDES) outer[side] = Math.max(outer[side], next[side]);
    gap.x = nextX;
    gap.y = nextY;
  }
}

function checkRadius(coord: ChartSpec['coord'], plot: PlotRect) {
  if (typeof coord !== 'object') return;
  const available = Math.min(plot.width, plot.height) / 2;
  if ((coord.outerRadius ?? available) > available) throw new RangeError('coord.outerRadius must fit in each plot');
  if ((coord.innerRadius ?? 0) >= available) throw new RangeError('coord.innerRadius must leave space in each plot');
}
