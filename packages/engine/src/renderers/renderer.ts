import { mat2d } from 'gl-matrix';

import { defaultsDeep } from '@weiliang0121/rendx-core';
import { CanvasRenderer } from '@weiliang0121/rendx-canvas';
import { SvgRenderer } from '@weiliang0121/rendx-svg';

import type { IGraphicsRenderer } from '@weiliang0121/rendx-core';
import type { Mat2d, Point, Size } from '@weiliang0121/rendx-core';

import type { Node } from '../scene';
import type { TextShape } from '../shapes/text';
import type { CircleShape } from '../shapes/circle';
import type { RectShape } from '../shapes/rect';
import type { LineShape } from '../shapes/line';
import type { ImageShape } from '../shapes/image';

/** 自定义渲染后端的工厂：每个层调一次，各拿各的实例 */
export type RendererFactory = (size: Size) => IGraphicsRenderer;

export interface RendererConfig {
  width: number;
  height: number;
  /**
   * 渲染后端：内置的 `'canvas'` / `'svg'`，或一个工厂函数。
   *
   * 只收工厂、不收实例：一个 App 有多个层（至少 `default` 与事件层），每层都要自己的后端。
   * 传实例的话所有层共用同一个元素，后画的层一 `clear()` 就把先画的清掉了。
   */
  renderer?: 'svg' | 'canvas' | RendererFactory;
  viewport?: [number, number, number, number];
}

const DEFAULT_CONFIG: RendererConfig = {
  width: 800,
  height: 600,
  renderer: 'canvas',
};

type DrawFn = (renderer: IGraphicsRenderer, node: Node) => void;

const drawText: DrawFn = (r, n) => {
  const { x, y, text, layout } = n.shape as TextShape;
  if (!layout) return r.text(text, x, y);
  for (const line of layout.lines) {
    if (line.text) r.text(line.text, x, line.y);
  }
};
const drawCircle: DrawFn = (r, n) => {
  const { cx, cy, r: radius } = n.shape as CircleShape;
  r.circle(cx, cy, radius);
};
const drawRect: DrawFn = (r, n) => {
  const { x, y, width, height } = n.shape as RectShape;
  r.rect(x, y, width, height);
};
const drawLine: DrawFn = (r, n) => {
  const { x1, y1, x2, y2 } = n.shape as LineShape;
  r.line(x1, y1, x2, y2);
};
const drawPath: DrawFn = (r, n) => {
  // 把 Shape 一并交出去：它缓存着这条路径的 Path2D（命中检测用的同一份），
  // Canvas 后端直接取，不必每帧把字符串重新解析一遍
  r.path(n.shape.path(), n.shape);
};
const drawImage: DrawFn = (r, n) => {
  const { source, x, y, width, height } = n.shape as ImageShape;
  if (!source) return;
  r.image(source, x, y, width, height);
};

const DRAW_MAP: Record<string, DrawFn> = {
  text: drawText,
  circle: drawCircle,
  rect: drawRect,
  line: drawLine,
  path: drawPath,
  image: drawImage,
};

export class Renderer {
  cfg: RendererConfig;
  #renderer: IGraphicsRenderer;
  viewMatrix: mat2d = mat2d.create();

  constructor(cfg: Partial<RendererConfig>) {
    this.cfg = defaultsDeep(cfg, [DEFAULT_CONFIG]) as RendererConfig;
    this.#renderer = this.#createRenderer();
    this.#computeViewMatrix();
  }

  #createRenderer(): IGraphicsRenderer {
    const { width, height, renderer } = this.cfg;
    if (typeof renderer === 'function') return renderer({ width, height });
    if (renderer && typeof renderer === 'object') {
      throw new Error('`renderer` 不接受渲染器实例：每个层都需要自己的后端，请传工厂函数，例如 `renderer: size => new MyRenderer(size)`。');
    }
    return renderer === 'svg' ? new SvgRenderer({ width, height }) : new CanvasRenderer({ width, height });
  }

  #computeViewMatrix() {
    const { width, height } = this.cfg;
    const [x, y, w, h] = this.cfg.viewport ?? [0, 0, width, height];
    // 简化的 2D 正交投影: viewport → canvas 像素坐标
    const sx = width / w;
    const sy = height / h;
    this.viewMatrix = mat2d.fromValues(sx, 0, 0, sy, -x * sx, -y * sy);
  }

  get el() {
    return this.#renderer.el;
  }

  /** 客户端坐标(clientX/Y) → 画布局部坐标 */
  position(point: Point): Point {
    const rect = this.#renderer.el.getBoundingClientRect();
    return [point[0] - rect.left, point[1] - rect.top];
  }

  resize(size: Size) {
    this.#renderer.resize(size);
    this.cfg.width = size.width;
    this.cfg.height = size.height;
    this.#computeViewMatrix();
  }

  /** 绘制渲染队列 */
  draw(queue: Node[]) {
    const r = this.#renderer;
    r.clear();
    this.#paint(queue);
    r.flush?.();
  }

  /** @internal 只有内置 Canvas 后端能够保留裁剪区域以外的像素。 */
  get regionPixelRatio(): number | undefined {
    if (this.cfg.renderer === 'canvas' && this.#renderer instanceof CanvasRenderer && typeof this.#renderer.drawRegion === 'function') return this.#renderer.pixelRatio;
    return undefined;
  }

  /** @internal 按原绘制顺序重放所有与实际清除区域相交的节点。 */
  drawRegion(queue: Node[], left: number, top: number, right: number, bottom: number, culling: boolean) {
    const { width, height } = this.cfg;
    const bounds = new Float64Array(4);
    (this.#renderer as CanvasRenderer).drawRegion(left, top, right, bottom, (x, y, x1, y1) => {
      const visible: Node[] = [];
      for (let i = 0; i < queue.length; i++) {
        const node = queue[i];
        if (culling && !node.inViewport(width, height)) continue;
        if (node.writeRenderBounds(bounds, 0) && (bounds[2] < x || bounds[3] < y || bounds[0] > x1 || bounds[1] > y1)) continue;
        visible.push(node);
      }
      this.#paint(visible);
    });
  }

  #paint(queue: Node[]) {
    const r = this.#renderer;
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      if (!node.renderable()) continue;
      r.save();
      try {
        const { attrs } = node;
        if (attrs.gradientOptions) r.gradient(attrs.gradientOptions);
        if (attrs.clipPath) r.clipPath(attrs.clipPath);
        r.setTransform(...(node.worldMatrix as Mat2d));
        const layout = node.shape.command === 'text' ? (node.shape as TextShape).layout : undefined;
        r.setAttributes(layout?.attrs ?? attrs.values);
        const draw = DRAW_MAP[node.shape.command];
        if (draw) draw(r, node);
      } finally {
        r.restore();
      }
    }
  }

  /** 清空这一层的画面（保留模式的后端要 flush 才真的清掉） */
  clear() {
    this.#renderer.clear();
    this.#renderer.flush?.();
  }

  dispose() {
    this.#renderer.dispose();
  }
}
