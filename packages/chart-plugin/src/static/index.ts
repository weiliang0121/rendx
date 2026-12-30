import { App, Node } from '@weiliang0121/rendx-engine';

import { chartPlugin } from '../plugin';
import { compileChartSpec } from '../spec';
import { chartFrame } from '../spec/frame';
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

/** 独立 App 不挂载到页面，静态图直接取目标值，不推进 rAF 或注册交互。 */
function snapshot<T, R>(spec: ChartSpec<T>, options: ChartExportOptions, renderer: 'canvas' | RendererFactory, read: (app: App, size: Size) => R): R {
  const { plot, size } = chartFrame(spec, options);
  const config = compileChartSpec({ ...spec, plot });
  const background = options.background === undefined ? config.background : options.background;
  const chart = chartPlugin({ ...config, background: undefined, transition: undefined, accessibility: undefined, tooltip: undefined, brush: undefined });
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
      return svgDocument(ordered, size, options.title ?? spec.accessibility?.label, options.description ?? spec.accessibility?.description);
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
