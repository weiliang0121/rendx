import { setAttrs, setStyles, createCanvasEl } from '@weiliang0121/rendx-dom';

import { fillAndStrokeTarget, clip } from './attributes';

import type { IGraphicsRenderer, ClipPath, GradientOptions, PathSource, AO, GF, Size } from '@weiliang0121/rendx-core';

import type { Gradients, ClipPaths } from './attributes';

const DEFAULT_SIZE: Size = { width: 300, height: 150 };

export class CanvasRenderer implements IGraphicsRenderer {
  #size: Size;
  #ratio: number;
  #actualSize: Size;
  #element: HTMLCanvasElement;
  #ctx: CanvasRenderingContext2D;
  #attributes: AO = {};
  #clipPaths: ClipPaths = new Map();
  #gradients: Gradients = new Map();
  /**
   * 帧序号，以及每个 id 最后一次被登记是在哪一帧。
   *
   * 裁剪与渐变是逐节点登记进来的。只登记不回收的话，两张表会随「出现过的 id」无限增长——
   * 节点删了，它那份定义还留着。这里按帧回收：连续两帧都没人登记的 id 就丢掉
   * （留一帧余量，是因为引用它的节点可能排在登记它的节点前面画）。
   */
  #frame = 0;
  #clipSeen = new Map<string, number>();
  #gradientSeen = new Map<string, number>();

  constructor(size: Size = DEFAULT_SIZE) {
    const { width, height } = size;
    this.#size = size;
    this.#ratio = window.devicePixelRatio || 1;
    this.#actualSize = { width: width * this.#ratio, height: height * this.#ratio };

    this.#element = createCanvasEl();
    setAttrs(this.#element, this.#actualSize);
    setStyles(this.#element, { width: `${width}px`, height: `${height}px` });

    const ctx = this.#element.getContext('2d');
    if (!ctx) throw new Error('CanvasRenderingContext2D is not defined');
    ctx.scale(this.#ratio, this.#ratio);
    ctx.save();
    this.#ctx = ctx;
  }

  get el(): HTMLCanvasElement {
    return this.#element;
  }

  get pixelRatio(): number {
    return this.#ratio;
  }

  getSize(): Size {
    return this.#size;
  }

  resize(size: Size) {
    const { width, height } = size;
    this.#size = size;
    this.#actualSize = { width: width * this.#ratio, height: height * this.#ratio };
    setAttrs(this.#element, this.#actualSize);
    setStyles(this.#element, { width: `${width}px`, height: `${height}px` });
    this.#ctx.restore();
    this.#ctx.save();
    this.#ctx.scale(this.#ratio, this.#ratio);
  }

  dispose(): void {
    this.el.remove();
  }

  clear(): void {
    // 位图尺寸已包含 DPR，清屏时不能再应用当前的缩放矩阵。
    const ctx = this.#ctx;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.#element.width, this.#element.height);
    ctx.restore();
    this.#frame += 1;
    this.#prune(this.#clipSeen, this.#clipPaths);
    this.#prune(this.#gradientSeen, this.#gradients);
  }

  /** 以设备像素对齐边界并为抗锯齿留出一像素。回调获得实际裁剪范围（逻辑像素）。 */
  drawRegion(left: number, top: number, right: number, bottom: number, paint: (left: number, top: number, right: number, bottom: number) => void): void {
    const ratio = this.#ratio;
    const x = Math.max(0, Math.floor(left * ratio) - 1);
    const y = Math.max(0, Math.floor(top * ratio) - 1);
    const x1 = Math.min(this.#element.width, Math.ceil(right * ratio) + 1);
    const y1 = Math.min(this.#element.height, Math.ceil(bottom * ratio) + 1);
    if (x1 <= x || y1 <= y) return;
    const ctx = this.#ctx;
    ctx.save();
    try {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.beginPath();
      ctx.rect(x, y, x1 - x, y1 - y);
      ctx.clip();
      ctx.clearRect(x, y, x1 - x, y1 - y);
      ctx.scale(ratio, ratio);
      paint(x / ratio, y / ratio, x1 / ratio, y1 / ratio);
    } finally {
      ctx.restore();
    }
  }

  #prune(seen: Map<string, number>, table: Map<string, unknown>) {
    if (seen.size === 0) return;
    const oldest = this.#frame - 2;
    for (const [id, frame] of seen) {
      if (frame > oldest) continue;
      seen.delete(id);
      table.delete(id);
    }
  }

  save(): void {
    this.#ctx.save();
  }

  restore(): void {
    this.#ctx.restore();
  }

  translate(tx: number, ty: number): void {
    this.#ctx.translate(tx, ty);
  }

  rotate(radian: number): void {
    this.#ctx.rotate(radian);
  }

  scale(sx: number, sy: number): void {
    this.#ctx.scale(sx, sy);
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.#ctx.transform(a, b, c, d, e, f);
  }

  setAttributes(attributes: AO): void {
    this.#attributes = attributes;
  }

  #clip() {
    clip(this.#ctx, this.#clipPaths, this.#attributes);
  }

  #draw(fn: GF, closePath: boolean = true) {
    this.#clip();
    this.#ctx.beginPath();
    fn();
    if (closePath) this.#ctx.closePath();
    fillAndStrokeTarget(this.#ctx, {}, this.#gradients, this.#attributes);
  }

  rect(x: number, y: number, width: number, height: number): void {
    this.#draw(() => this.#ctx.rect(x, y, width, height));
  }

  line(x1: number, y1: number, x2: number, y2: number): void {
    this.#draw(() => {
      this.#ctx.moveTo(x1, y1);
      this.#ctx.lineTo(x2, y2);
    }, false);
  }

  circle(x: number, y: number, radius: number): void {
    this.#draw(() => this.#ctx.arc(x, y, radius, 0, 2 * Math.PI));
  }

  text(text: string, x: number, y: number): void {
    clip(this.#ctx, this.#clipPaths, this.#attributes);
    fillAndStrokeTarget(this.#ctx, { text, x, y }, this.#gradients, this.#attributes);
  }

  path(path: string, source?: PathSource): void {
    clip(this.#ctx, this.#clipPaths, this.#attributes);
    // 有来源就用它缓存的 Path2D：同一条路径不必每帧重新解析
    fillAndStrokeTarget(this.#ctx, { path: source ? source.path2d() : new Path2D(path) }, this.#gradients, this.#attributes);
  }

  image(source: CanvasImageSource | string, x: number, y: number, width: number, height: number): void {
    if (typeof source === 'string') return;
    clip(this.#ctx, this.#clipPaths, this.#attributes);
    // 图片没有 fill / stroke，但整体透明度照样要吃（SVG 的 <image> 就是这样）
    this.#ctx.globalAlpha = Number(this.#attributes.opacity ?? 1);
    this.#ctx.drawImage(source, x, y, width, height);
  }

  clipPath(clipPath: ClipPath): void {
    const { id, path } = clipPath;
    this.#clipSeen.set(id, this.#frame);
    const entry = this.#clipPaths.get(id);
    // 路径没变就留着已经解析好的 Path2D；同一个 id 换了路径（图表改了绘图区）才重建
    if (!entry || entry.path !== path) this.#clipPaths.set(id, { path, path2d: null });
  }

  gradient(options: GradientOptions): void {
    this.#gradientSeen.set(options.id, this.#frame);
    this.#gradients.set(options.id, options);
  }
}
