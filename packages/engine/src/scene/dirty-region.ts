import type { Renderer } from '../renderers/renderer';
import type { Node } from './node';

// 每个区域都需要扫描绘制队列，给分散更新限定扫描次数。更多变化仍走单个合并区域。
const MAX_REGIONS = 4;

class DamageBox {
  left = Infinity;
  top = Infinity;
  right = -Infinity;
  bottom = -Infinity;

  include(left: number, top: number, right: number, bottom: number) {
    this.left = Math.min(this.left, left);
    this.top = Math.min(this.top, top);
    this.right = Math.max(this.right, right);
    this.bottom = Math.max(this.bottom, bottom);
  }

  merge(other: DamageBox) {
    this.include(other.left, other.top, other.right, other.bottom);
  }
}

/** 连续两帧共用同一绘制队列时，只记录变化节点的旧范围和新范围。 */
export class DirtyRegion {
  #changed = new Set<Node>();
  #bounds = new Float64Array(4);
  #boxes: DamageBox[] = [];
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
    // Set 维持插入顺序。每个节点只记第一份旧范围，draw 时再按同一顺序合入最终范围。
    const i = this.#changed.size;
    this.#changed.add(node);
    const b = this.#bounds;
    if (!node.writeRenderBounds(b, 0)) {
      this.#full = true;
      return;
    }
    if (i >= MAX_REGIONS) {
      this.#boxes[0].include(b[0], b[1], b[2], b[3]);
      return;
    }
    const box = (this.#boxes[i] ??= new DamageBox());
    box.left = b[0];
    box.top = b[1];
    box.right = b[2];
    box.bottom = b[3];
  }

  // 设备像素对齐和清屏外扩各占不到或等于 1 px。清屏范围可能接触时先合并，避免重叠重放。
  #merge(count: number) {
    const gap = 4 / this.ratio;
    const boxes = this.#boxes;
    for (let i = 1; i < count; i++) {
      const a = boxes[i];
      for (let j = 0; j < i; j++) {
        const b = boxes[j];
        if (a.left > b.right + gap || a.right < b.left - gap || a.top > b.bottom + gap || a.bottom < b.top - gap) continue;
        b.merge(a);
        boxes[i] = boxes[--count];
        boxes[count] = a;
        // 合并后的范围可能又接触更早的区域。
        i = 0;
        break;
      }
    }
    return count;
  }

  // 裁剪线切过亚像素边缘会改变 Chromium 的抗锯齿覆盖率。
  // 只允许穿过像素对齐的普通矩形，或完全落在矩形内部的纯色背景。
  #canClip(node: Node, pad: number, area: DamageBox) {
    const m = node.worldMatrix;
    if (node.shape.command !== 'rect' || m[1] !== 0 || m[2] !== 0) return false;
    const { stroke, strokeWidth, strokeDasharray, strokeLinejoin } = node.attrs.values;
    const b = this.#bounds;
    if (!stroke || stroke === 'none') {
      if (b[0] <= area.left - pad && b[1] <= area.top - pad && b[2] >= area.right + pad && b[3] >= area.bottom + pad) return true;
    } else {
      const width = typeof strokeWidth === 'number' && strokeWidth > 0 ? strokeWidth : 1;
      if (strokeDasharray || (strokeLinejoin && strokeLinejoin !== 'miter') || !Number.isInteger(width * m[0] * this.ratio) || !Number.isInteger(width * m[3] * this.ratio)) return false;
    }
    const box = node.shape.boundingBox;
    const ratio = this.ratio;
    return Number.isInteger((m[0] * box.x + m[4]) * ratio) && Number.isInteger((m[3] * box.y + m[5]) * ratio) && Number.isInteger(m[0] * box.width * ratio) && Number.isInteger(m[3] * box.height * ratio);
  }

  // 让其他相交图元完整落入区域。扩张后重新合并并验证，三轮仍不稳定就整层绘制。
  #expand(queue: Node[], count: number) {
    const pad = 2 / this.ratio;
    const b = this.#bounds;
    for (let pass = 0; pass < 3; pass++) {
      if (count > 1) count = this.#merge(count);
      let expanded = false;
      for (let i = 0; i < count; i++) {
        const area = this.#boxes[i];
        for (const node of queue) {
          if (!node.writeRenderBounds(b, 0)) return 0;
          if (b[2] < area.left - pad || b[3] < area.top - pad || b[0] > area.right + pad || b[1] > area.bottom + pad) continue;
          if (b[0] >= area.left && b[1] >= area.top && b[2] <= area.right && b[3] <= area.bottom) continue;
          if (this.#canClip(node, pad, area)) continue;
          area.include(b[0], b[1], b[2], b[3]);
          expanded = true;
        }
      }
      if (!expanded) return count;
    }
    return 0;
  }

  draw(queue: Node[], renderer: Renderer, culling: boolean): boolean {
    if (this.culling !== culling || !this.pending || this.#full) return false;
    const changed = this.#changed.size;
    if (queue.length > 1 && changed === queue.length) return false;
    const boxes = this.#boxes;
    const b = this.#bounds;
    let count = changed;
    if (count > MAX_REGIONS) {
      for (let i = 1; i < MAX_REGIONS; i++) boxes[0].merge(boxes[i]);
      count = 1;
    }
    let index = 0;
    for (const node of this.#changed) {
      if (!DirtyRegion.supports(node) || !node.writeRenderBounds(b, 0)) return false;
      boxes[count === 1 ? 0 : index++].include(b[0], b[1], b[2], b[3]);
    }

    // 先检查所有区域，决定整绘时不提前清除任何像素。
    count = this.#expand(queue, count);
    if (!count) return false;
    const { width, height } = renderer.cfg;
    let total = 0;
    for (let i = 0; i < count; i++) {
      const area = boxes[i];
      area.left = Math.max(0, area.left);
      area.top = Math.max(0, area.top);
      area.right = Math.min(width, area.right);
      area.bottom = Math.min(height, area.bottom);
      if (area.right > area.left && area.bottom > area.top) total += (area.right - area.left) * (area.bottom - area.top);
    }
    if (total >= width * height * 0.5) return false;
    for (let i = 0; i < count; i++) {
      const { left, top, right, bottom } = boxes[i];
      if (right > left && bottom > top) renderer.drawRegion(queue, left, top, right, bottom, culling);
    }
    this.#changed.clear();
    return true;
  }
}
