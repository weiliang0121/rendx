import type { Renderer } from '../renderers/renderer';
import type { Node } from './node';

/** 连续两帧共用同一绘制队列时，只记录变化节点的旧范围和新范围。 */
export class DirtyRegion {
  #changed = new Set<Node>();
  #bounds = new Float64Array(4);
  #left = Infinity;
  #top = Infinity;
  #right = -Infinity;
  #bottom = -Infinity;
  #full = false;

  constructor(
    private readonly culling: boolean,
    private readonly ratio: number,
  ) {}

  static supports(node: Node) {
    const { attrs, shape } = node;
    const { fill, stroke, clipPath, globalCompositeOperation } = attrs.values;
    // 文本测量不一定覆盖完整字形，图片内容也可能在两次绘制之间变化。
    if (shape.command === 'text' || shape.command === 'image') return false;
    if (globalCompositeOperation && globalCompositeOperation !== 'source-over') return false;
    if (attrs.clipPath || attrs.gradientOptions || clipPath) return false;
    return !(typeof fill === 'string' && fill.includes('url(')) && !(typeof stroke === 'string' && stroke.includes('url('));
  }

  get pending() {
    return this.#changed.size > 0;
  }

  record(node: Node) {
    if (this.#full || this.#changed.has(node)) return;
    this.#include(node);
    this.#changed.add(node);
  }

  #include(node: Node) {
    const b = this.#bounds;
    if (!node.writeRenderBounds(b, 0)) {
      this.#full = true;
      return;
    }
    this.#left = Math.min(this.#left, b[0]);
    this.#top = Math.min(this.#top, b[1]);
    this.#right = Math.max(this.#right, b[2]);
    this.#bottom = Math.max(this.#bottom, b[3]);
  }

  // 裁剪线切过亚像素边缘会改变 Chromium 的抗锯齿覆盖率。
  // 只允许穿过像素对齐的普通矩形，或完全落在矩形内部的纯色背景。
  #canClip(node: Node, pad: number) {
    const m = node.worldMatrix;
    if (node.shape.command !== 'rect' || m[1] !== 0 || m[2] !== 0) return false;
    const { stroke, strokeWidth, strokeDasharray, strokeLinejoin } = node.attrs.values;
    const b = this.#bounds;
    if (!stroke || stroke === 'none') {
      if (b[0] <= this.#left - pad && b[1] <= this.#top - pad && b[2] >= this.#right + pad && b[3] >= this.#bottom + pad) return true;
    } else {
      const width = typeof strokeWidth === 'number' && strokeWidth > 0 ? strokeWidth : 1;
      if (strokeDasharray || (strokeLinejoin && strokeLinejoin !== 'miter') || !Number.isInteger(width * m[0] * this.ratio) || !Number.isInteger(width * m[3] * this.ratio)) return false;
    }
    const box = node.shape.boundingBox;
    const ratio = this.ratio;
    return Number.isInteger((m[0] * box.x + m[4]) * ratio) && Number.isInteger((m[3] * box.y + m[5]) * ratio) && Number.isInteger(m[0] * box.width * ratio) && Number.isInteger(m[3] * box.height * ratio);
  }

  // 让其他相交图元完整落入区域。连续扩张太多次就改用整层绘制。
  #expand(queue: Node[]) {
    const pad = 2 / this.ratio;
    const b = this.#bounds;
    for (let pass = 0; pass < 3; pass++) {
      let expanded = false;
      for (const node of queue) {
        if (!node.writeRenderBounds(b, 0)) return false;
        if (b[2] < this.#left - pad || b[3] < this.#top - pad || b[0] > this.#right + pad || b[1] > this.#bottom + pad) continue;
        if (b[0] >= this.#left && b[1] >= this.#top && b[2] <= this.#right && b[3] <= this.#bottom) continue;
        if (this.#canClip(node, pad)) continue;
        this.#include(node);
        expanded = true;
      }
      if (!expanded) return true;
    }
    return false;
  }

  draw(queue: Node[], renderer: Renderer, culling: boolean): boolean {
    if (this.culling !== culling || !this.pending || this.#full) return false;
    if (queue.length > 1 && this.#changed.size === queue.length) return false;
    for (const node of this.#changed) {
      if (!DirtyRegion.supports(node)) return false;
      this.#include(node);
      if (this.#full) return false;
    }
    if (!this.#expand(queue)) return false;
    const { width, height } = renderer.cfg;
    const left = Math.max(0, this.#left);
    const top = Math.max(0, this.#top);
    const right = Math.min(width, this.#right);
    const bottom = Math.min(height, this.#bottom);
    if (right > left && bottom > top) {
      if ((right - left) * (bottom - top) >= width * height * 0.5) return false;
      renderer.drawRegion(queue, left, top, right, bottom, culling);
    }
    this.#left = this.#top = Infinity;
    this.#right = this.#bottom = -Infinity;
    this.#changed.clear();
    return true;
  }
}
