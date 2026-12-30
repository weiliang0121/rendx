import { cartesian } from '../coord';
import { ChannelResolver } from '../internal/channels';
import { FacetLayout } from '../internal/facets';
import { ChartRows } from '../internal/rows';
import { estimateTextWidth } from '../text';

import { axisSide, fitAxis, labelsThinned } from './fit-axis';
import { compileChartSpec } from './index';

import type { Size } from '@weiliang0121/rendx-core';
import type { AxisSide, LegendGuideOptions } from '../guide';
import type { ChartPluginOptions } from '../options';
import type { ChannelSpec, PlotRect, Scale } from '../types';
import type { ChartGuideSpec, ChartSpec } from './types';

type Margins = Record<AxisSide, number>;
const SIDES = ['top', 'bottom', 'left', 'right'] as const;
const PAD = 6;

/** 自动布局最终采用的调整及仍可能碰撞的显式标签。路径相对于输入声明。 */
export interface ChartLayoutDiagnostic {
  readonly code: 'axis-labels-rotated' | 'axis-labels-thinned' | 'axis-labels-overlap' | 'legend-columns-changed' | 'legend-moved';
  readonly path: string;
  readonly message: string;
}

interface AxisLayout {
  result: ReturnType<typeof fitAxis>;
  scales: Scale[];
  extent: number;
}

function reportLayout(original: readonly ChartGuideSpec[], fitted: readonly ChartGuideSpec[], axes: AxisLayout[], diagnostics: ChartLayoutDiagnostic[]) {
  fitted.forEach((guide, i) => {
    const source = original[i];
    const path = `guides[${i}]`;
    if (guide.type === 'legend' && source.type === 'legend') {
      if ((source.columns ?? 1) !== (guide.columns ?? 1)) diagnostics.push({ code: 'legend-columns-changed', path: `${path}.columns`, message: `Legend resized to ${guide.columns} columns.` });
      if (source.x !== guide.x || source.y !== guide.y) diagnostics.push({ code: 'legend-moved', path, message: `Legend moved to (${guide.x}, ${guide.y}).` });
    }
    if (guide.type === 'axis' && source.type === 'axis' && axes[i]) {
      const { result, scales, extent } = axes[i];
      if (guide.label?.rotate !== source.label?.rotate) diagnostics.push({ code: 'axis-labels-rotated', path: `${path}.label.rotate`, message: `Labels rotated by ${guide.label?.rotate}°.` });
      if (result.automatic && labelsThinned(result, scales, extent)) diagnostics.push({ code: 'axis-labels-thinned', path: `${path}.tick.maxLabels`, message: `Up to ${guide.tick?.maxLabels} labels per panel.` });
      if (Number.isFinite(result.box.crowded)) diagnostics.push({ code: 'axis-labels-overlap', path: `${path}.label`, message: 'Labels may overlap. Check tick.maxLabels and label.rotate.' });
    }
  });
}

function margins(): Margins {
  return { left: 0, right: 0, top: 0, bottom: 0 };
}

function checkSize({ width, height }: Size) {
  if (!(width > 0 && Number.isFinite(width))) throw new RangeError('size.width must leave positive space for each plot');
  if (!(height > 0 && Number.isFinite(height))) throw new RangeError('size.height must leave positive space for each plot');
}

/** 先扣除显式轴带和偏移。斜排的两端留白最多用剩余宽度的三分之一，自动横轴共用一半高度。 */
function rotationBudget(guides: readonly ChartGuideSpec[], { width, height }: Size): Size {
  let horizontal = 0;
  for (const guide of guides) {
    if (guide.type !== 'axis') continue;
    const fixed = (guide.size ?? 0) + Math.max(0, guide.offset ?? 0);
    if (guide.axis === 'y') width -= fixed;
    else {
      height -= fixed;
      if (guide.size === undefined) horizontal++;
    }
  }
  return { width: width / 3, height: height / (2 * Math.max(1, horizontal)) };
}

/** 图例沿用屏幕坐标。先压缩缺省单元格的空白，再换列和平移。 */
function fitLegend(legend: LegendGuideOptions, size: Size, reserved: Margins, themed: boolean) {
  const { items, title, fontSize = 11, swatchWidth = 10, swatchGap = 6, swatchHeight = 10 } = legend;
  if (!items.length && !title) return legend;
  let labelWidth = 0;
  for (const item of items) labelWidth = Math.max(labelWidth, estimateTextWidth(item.label, fontSize) + (item.color || themed ? swatchWidth + swatchGap : 0));
  const titleSize = title?.fontSize ?? 12;
  const titleHeight = title ? titleSize + 8 : 0;
  const availableHeight = size.height - 2 * PAD - titleHeight;
  const minHeight = Math.max(Math.ceil(fontSize * 1.2), swatchHeight);
  let itemHeight = legend.itemHeight ?? Math.max(20, minHeight);
  const maxRows = Math.max(1, Math.floor(availableHeight / itemHeight));
  // 只在未指定列数时主动增列。按先向下再换列的顺序，最后一列可能不满。
  const target = Math.max(1, legend.columns ?? Math.ceil(items.length / maxRows));
  const occupied = items.length ? Math.ceil(items.length / Math.ceil(items.length / target)) : 1;
  const spare = size.width - 2 * PAD - labelWidth;
  const compact = (occupied - 1) * 96 > spare || target > (legend.columns ?? 1);
  const itemWidth = legend.itemWidth ?? Math.max(Math.ceil(labelWidth) + PAD, compact ? 0 : 96);
  const capacity = Math.max(1, Math.floor(spare / itemWidth) + 1);
  const columns = occupied <= capacity ? target : capacity;
  const rows = Math.ceil(items.length / columns);
  if (legend.itemHeight === undefined && rows > 0 && rows * itemHeight > availableHeight) itemHeight = Math.max(minHeight, Math.floor(availableHeight / rows));
  const width = Math.max(title ? estimateTextWidth(title.text, titleSize) : 0, items.length ? (Math.ceil(items.length / rows) - 1) * itemWidth + labelWidth : 0);
  const height = titleHeight + rows * itemHeight;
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
 * 空间不足时为长类别选择斜排或抽稀标签，按图例占用调整列数。显式刻度策略、轴带和偏移优先。
 * 尺寸或数据改变后，从原声明重新求值。
 */
export function fitChartSpec<T>(spec: Omit<ChartSpec<T>, 'plot'>, size: Size): ChartSpec<T> {
  checkSize(size);
  if (spec.mark !== undefined && spec.children !== undefined) throw new TypeError('children must not be used together with mark');
  return fitCompiledChart(spec, size, compileChartSpec({ ...spec, plot: size }));
}

/** 解析工具请求时，复用字段校验阶段编译好的通道、标度和分面配置。 */
export function fitCompiledChart<T>(spec: Omit<ChartSpec<T>, 'plot'>, size: Size, options: ChartPluginOptions<T>, diagnostics?: ChartLayoutDiagnostic[]): ChartSpec<T> {
  const reserved = margins();
  const guides = spec.guides?.map((guide) => (guide.type === 'legend' ? fitLegend(guide, size, reserved, spec.theme !== undefined) : guide));
  const hasAxes = guides?.some((guide) => guide.type === 'axis');
  const axes: AxisLayout[] = [];
  if (hasAxes || SIDES.some((side) => reserved[side] > 0)) for (const side of SIDES) reserved[side] = Math.max(PAD, reserved[side]);

  const rows = new ChartRows(options);
  const layout = new FacetLayout(rows, {});
  const scalesFor = createAxisScales(rows, layout, options);
  const outer = margins();
  const gap = { x: spec.facet?.gap?.x ?? 0, y: spec.facet?.gap?.y ?? 0 };
  const titleHeight = spec.facet?.titleHeight ?? 0;
  const edge = spec.facet?.guides === 'edge';
  const columns = spec.facet?.columns ?? 1;
  let budget: Size | undefined;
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
    if (!hasAxes && !titleHeight) {
      if (diagnostics && guides && spec.guides) reportLayout(spec.guides, guides, axes, diagnostics);
      return { ...spec, plot, ...(guides && { guides }) };
    }

    const bands = margins();
    const ends = margins();
    // 分面标题在 plot 上方 6px 处，向上预留一行 11px 的字。
    if (titleHeight && panels.length) {
      bands.top = 18;
      for (const panel of panels) ends.left = ends.right = Math.max(ends.left, (estimateTextWidth(panel.title ?? '', 11) - cell.width) / 2);
    }
    // 固定使用首轮的单格尺寸，后续迭代已扣过轴带。
    budget ??= rotationBudget(guides ?? [], cell);
    const available = budget;
    const fitted = guides?.map((guide, i): ChartGuideSpec => {
      if (guide.type !== 'axis') return guide;
      const scales = scalesFor(guide);
      if (!scales.length) return guide;
      const side = axisSide(guide);
      const horizontal = guide.axis !== 'y';
      const extent = horizontal ? cell.width : cell.height;
      const result = fitAxis(guide, scales, extent, bands[side] ? bands[side] + PAD : 0, available);
      if (diagnostics) axes[i] = { result, scales, extent };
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
    if (!growX && !growY) {
      if (diagnostics && fitted && spec.guides) reportLayout(spec.guides, fitted, axes, diagnostics);
      return { ...spec, plot, ...(fitted && { guides: fitted }), ...(facet && { facet }) };
    }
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
