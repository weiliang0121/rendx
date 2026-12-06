import type {GuideContext, GuideNodeSpec} from './types';

export interface LegendItem {
  readonly label: string;
  /** 色块填充；`shape: 'line'` 时是描边色 */
  readonly color?: string;
  /** 色块形状，默认 `'rect'` */
  readonly shape?: 'rect' | 'circle' | 'line';
}

/**
 * 图例。
 *
 * 布局完全由给定尺寸决定：`itemWidth` × `itemHeight` 是**每一格**的大小，
 * 色块与文字都按它摆。没有一项来自文本测量——文字太长会溢出这一格，
 * 这是“不测量”的已知代价（要么把 `itemWidth` 调大，要么自己截断标签）。
 *
 * 位置也是给定的：`x` / `y` 是整块的左上角，不做“自动贴边”。
 */
export interface LegendGuideOptions {
  readonly type: 'legend';
  readonly id?: string;
  readonly items: readonly LegendItem[];
  /** 整块左上角（屏幕坐标） */
  readonly x: number;
  readonly y: number;
  /** 每一格的宽，默认 96 */
  readonly itemWidth?: number;
  /** 每一格的高，默认 20 */
  readonly itemHeight?: number;
  /** 排几列，默认 1；行数由条目数推出 */
  readonly columns?: number;
  readonly swatchWidth?: number;
  readonly swatchHeight?: number;
  /** 色块与文字的间距，默认 6 */
  readonly swatchGap?: number;
  readonly fontSize?: number;
  readonly fill?: string;
  readonly fontFamily?: string;
  readonly title?: {
    readonly text: string;
    readonly fontSize?: number;
    readonly fill?: string;
  };
}

const DEFAULT_ITEM_WIDTH = 96;
const DEFAULT_ITEM_HEIGHT = 20;
const DEFAULT_SWATCH = 10;
const DEFAULT_SWATCH_GAP = 6;
const DEFAULT_FONT_SIZE = 11;
const LABEL_COLOR = '#56606d';
const TITLE_COLOR = '#364152';

export function buildLegend(options: LegendGuideOptions, _ctx: GuideContext, prefix: string): GuideNodeSpec[] {
  const {
    items,
    x,
    y,
    itemWidth = DEFAULT_ITEM_WIDTH,
    itemHeight = DEFAULT_ITEM_HEIGHT,
    columns = 1,
    swatchWidth = DEFAULT_SWATCH,
    swatchHeight = DEFAULT_SWATCH,
    swatchGap = DEFAULT_SWATCH_GAP,
    fontSize = DEFAULT_FONT_SIZE,
    fontFamily,
    fill = LABEL_COLOR,
  } = options;

  const out: GuideNodeSpec[] = [];
  const cols = Math.max(1, Math.floor(columns));
  const rows = Math.max(1, Math.ceil(items.length / cols));
  const titleSize = options.title ? (options.title.fontSize ?? 12) : 0;
  const top = y + (options.title ? titleSize + 8 : 0);

  if (options.title) {
    out.push({
      id: `${prefix}:title`,
      layer: 'labels',
      attrs: {fill: options.title.fill ?? TITLE_COLOR, fontSize: titleSize, fontFamily, textAnchor: 'start', dominantBaseline: 'hanging'},
      geometry: {kind: 'text', text: options.title.text, x, y},
    });
  }

  items.forEach((item, i) => {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const cellX = x + col * itemWidth;
    const cellY = top + row * itemHeight;
    const centerY = cellY + itemHeight / 2;

    if (item.color) {
      if (item.shape === 'line') {
        out.push({
          id: `${prefix}:item:${i}:swatch`,
          layer: 'guides',
          attrs: {stroke: item.color, strokeWidth: 2},
          geometry: {kind: 'line', x1: cellX, y1: centerY, x2: cellX + swatchWidth, y2: centerY},
        });
      } else if (item.shape === 'circle') {
        out.push({
          id: `${prefix}:item:${i}:swatch`,
          layer: 'guides',
          attrs: {fill: item.color},
          geometry: {kind: 'path', path: circlePath(cellX + swatchWidth / 2, centerY, Math.min(swatchWidth, swatchHeight) / 2)},
        });
      } else {
        out.push({
          id: `${prefix}:item:${i}:swatch`,
          layer: 'guides',
          attrs: {fill: item.color},
          geometry: {kind: 'rect', x: cellX, y: centerY - swatchHeight / 2, width: swatchWidth, height: swatchHeight},
        });
      }
    }

    out.push({
      id: `${prefix}:item:${i}:label`,
      layer: 'labels',
      attrs: {fill, fontSize, fontFamily, textAnchor: 'start', dominantBaseline: 'middle'},
      geometry: {kind: 'text', text: item.label, x: cellX + (item.color ? swatchWidth + swatchGap : 0), y: centerY},
    });
  });

  return out;
}

/** 圆形色块用 path 画：guide 的几何只有 rect / line / text 三种，圆是最小扩展 */
function circlePath(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0`;
}
