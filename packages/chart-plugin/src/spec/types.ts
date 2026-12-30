import type { AxisGuideOptions, GridGuideOptions, LegendGuideOptions, TickFormat, TickOptions } from '../guide';
import type { BrushOptions, TooltipOptions } from '../interaction';
import type { ArcMarkOptions, AreaMarkOptions, BarMarkOptions, BoxMarkOptions, ErrorMarkOptions, HeatmapMarkOptions, LineMarkOptions, PointMarkOptions, ViolinMarkOptions } from '../mark';
import type { ChartPluginOptions, FacetOptions } from '../options';
import type { PlotRect } from '../types';
import type { ChartScaleSpec } from './scale';
import type { ChartThemeSpec } from './theme';

/** 字段名简写等价于只声明 field，位置标度由图形和通道决定。 */
export type ChartChannelSpec =
  | string
  | {
      readonly field: string;
      readonly scale?: ChartScaleSpec;
      readonly baseline?: number;
    };

export type ChartCoordSpec =
  | 'cartesian'
  | 'polar'
  | {
      readonly type: 'polar';
      readonly startAngle?: number;
      readonly endAngle?: number;
      readonly innerRadius?: number;
      readonly outerRadius?: number;
    };

/** 每种图形只接受对应工厂的选项。 */
export type ChartMarkSpec = { readonly type: 'bar'; readonly options?: BarMarkOptions } | { readonly type: 'heatmap'; readonly options?: HeatmapMarkOptions } | { readonly type: 'line'; readonly options?: LineMarkOptions } | { readonly type: 'area'; readonly options?: AreaMarkOptions } | { readonly type: 'point'; readonly options?: PointMarkOptions } | { readonly type: 'arc'; readonly options?: ArcMarkOptions } | { readonly type: 'box'; readonly options?: BoxMarkOptions } | { readonly type: 'errorbar'; readonly options?: ErrorMarkOptions } | { readonly type: 'violin'; readonly options?: ViolinMarkOptions };

export type ChartLayerSpec = ChartMarkSpec & {
  readonly id?: string;
  readonly channels?: Readonly<Record<string, ChartChannelSpec>>;
  readonly clip?: boolean;
  readonly series?: string;
};

type Ticks = { readonly tick?: Omit<TickOptions, 'format'> & { readonly format?: TickFormat } };
export type ChartGuideSpec = (Omit<AxisGuideOptions, 'tick'> & Ticks) | (Omit<GridGuideOptions, 'tick'> & Ticks) | LegendGuideOptions;

/** 一张图的声明。绘图区使用画布像素，数据和配置可与调用方的函数式扩展分开维护。 */
export interface ChartSpec<T = Record<string, unknown>> extends Pick<ChartPluginOptions<T>, 'accessibility' | 'window' | 'performance' | 'clip' | 'transition' | 'warnings' | 'series'> {
  /** 同一 App 内的图表标识。省略时沿用单图插件名 chart。 */
  readonly id?: string;
  /** 省略时沿用各图形的默认样式，背景透明。 */
  readonly theme?: ChartThemeSpec;
  readonly data: readonly T[];
  /** 稳定的行键字段。省略时按输入下标复用节点。 */
  readonly key?: string;
  readonly plot: Pick<PlotRect, 'width' | 'height'> & Partial<Pick<PlotRect, 'x' | 'y'>>;
  readonly coord?: ChartCoordSpec;
  readonly channels: Readonly<Record<string, ChartChannelSpec>>;
  /** 单图形默认 bar。组合图改用 children。 */
  readonly mark?: ChartMarkSpec['type'] | ChartMarkSpec;
  readonly children?: readonly ChartLayerSpec[];
  readonly guides?: readonly ChartGuideSpec[];
  readonly facet?: Omit<FacetOptions<T>, 'field' | 'coord' | 'title'> & { readonly field: string };
  readonly tooltip?: Omit<TooltipOptions<T>, 'format'>;
  readonly brush?: Omit<BrushOptions, 'onSelect'>;
}
