import { App, Node } from '@weiliang0121/rendx-engine';

import { axisSize } from '../guide';
import { chartPlugin } from '../plugin';
import { compileChartSpec } from '../spec';
import { ChartSvgLayer, svgDocument } from './svg';

import type { Size } from '@weiliang0121/rendx-core';
import type { RectShape, RendererFactory } from '@weiliang0121/rendx-engine';
import type { ChartSpec } from '../spec/types';

export interface ChartExportOptions {
  /** 导出画布的逻辑尺寸，不缩放 plot。缺省按绘图区、轴带和留白推算。 */
  readonly width?: number;
  readonly height?: number;
  /** 整张图的底色，缺省沿用主题背景。传 null 输出透明背景。 */
  readonly background?: string | null;
}

export interface ChartSVGOptions extends ChartExportOptions {
  /** SVG 的无障碍标题与描述，不占用绘图区。 */
  readonly title?: string;
  readonly description?: string;
}

function dimension(value: number, path: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${path} must be positive and finite`);
  return value;
}

/** 只在缺省位置时为轴留白。显式 plot 坐标、轴带和画布尺寸由调用方控制。 */
function frame<T>(spec: ChartSpec<T>, options: ChartExportOptions) {
  const margin = { left: 0, right: 0, top: 0, bottom: 0 };
  for (const guide of spec.guides ?? []) {
    if (guide.type !== 'axis') continue;
    const y = guide.axis === 'y';
    const side = y ? (guide.side === 'right' ? 'right' : 'left') : guide.side === 'top' ? 'top' : 'bottom';
    margin[side] = Math.max(margin[side], (guide.offset ?? 0) + (guide.size ?? (y ? 48 : axisSize(guide))));
    if (y) {
      margin.top = Math.max(margin.top, 10);
      margin.bottom = Math.max(margin.bottom, 10);
    } else {
      margin.left = Math.max(margin.left, 20);
      margin.right = Math.max(margin.right, 20);
    }
  }
  const { x = margin.left, y = margin.top, width, height } = spec.plot;
  return {
    plot: { x, y, width, height },
    size: {
      width: dimension(options.width ?? Math.ceil(x + width + Math.max(spec.plot.x ?? 0, margin.right)), 'width'),
      height: dimension(options.height ?? Math.ceil(y + height + Math.max(spec.plot.y ?? 0, margin.bottom)), 'height'),
    },
  };
}

/** 独立 App 不挂载到页面，静态图直接取目标值，不推进 rAF 或注册交互。 */
function snapshot<T, R>(spec: ChartSpec<T>, options: ChartExportOptions, renderer: 'canvas' | RendererFactory, read: (app: App, size: Size) => R): R {
  const { plot, size } = frame(spec, options);
  const config = compileChartSpec({ ...spec, plot });
  const background = options.background === undefined ? config.background : options.background;
  const chart = chartPlugin({ ...config, background: undefined, transition: undefined, tooltip: undefined, brush: undefined });
  // 单帧导出没有后续交互，省去空白图层的位图或命令缓冲。
  const app = new App({ ...size, renderer, lazyLayers: true });
  try {
    if (background) {
      const rect = Node.create('rect', { fill: background });
      (rect.shape as RectShape).from(0, 0, size.width, size.height);
      app.scene.add(rect);
    }
    app.use(chart);
    return read(app, size);
  } finally {
    app.dispose();
  }
}

/** 生成独立 SVG 字符串。在 Node.js 和浏览器中均可同步调用。 */
export function renderChartSVG<T>(spec: ChartSpec<T>, options: ChartSVGOptions = {}): string {
  const layers = new Map<SVGSVGElement, ChartSvgLayer>();
  return snapshot(
    spec,
    options,
    (size) => {
      const layer = new ChartSvgLayer(size);
      layers.set(layer.el, layer);
      return layer;
    },
    (app, size) => {
      app.render();
      const ordered = app.scene.layers.filter((layer) => !layer.isEventLayer && layer.hasRenderer).map((layer) => layers.get(layer.renderer.el as SVGSVGElement)!);
      return svgDocument(ordered, size, options.title, options.description);
    },
  );
}

/** 在浏览器中合成独立 Canvas，像素比跟随 Canvas 后端。 */
export function renderChartCanvas<T>(spec: ChartSpec<T>, options: ChartExportOptions = {}): HTMLCanvasElement {
  if (typeof document === 'undefined' || typeof window === 'undefined') throw new Error('Canvas export requires a browser. Use renderChartSVG() in Node.js.');
  return snapshot(spec, options, 'canvas', (app) => app.toCanvas());
}

/** 浏览器 PNG 导出。编码失败会拒绝 Promise。 */
export async function renderChartPNG<T>(spec: ChartSpec<T>, options: ChartExportOptions = {}): Promise<Blob> {
  const canvas = renderChartCanvas(spec, options);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Unable to encode chart as PNG'))), 'image/png');
  });
}
