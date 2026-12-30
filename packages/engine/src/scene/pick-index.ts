import type { Point } from '@weiliang0121/rendx-core';
import type { Node } from './node';

// 网格随节点数增长，与世界坐标跨度无关。跨越太多格子的节点只存一次。
const NODES_PER_CELL = 8;
const MAX_CELLS_PER_NODE = 16;

function cell(value: number, start: number, end: number, size: number) {
  if (value < start || value > end) return -1;
  const span = end - start;
  if (span <= 0 || !Number.isFinite(span)) return 0;
  return Math.min(size - 1, Math.floor(((value - start) / span) * size));
}

/** 层队列的只读空间索引，候选与保底队列都按绘制顺序存下标。 */
export class PickIndex {
  #queue: Node[];
  #cells: number[][] = [];
  #fallback: number[] = [];
  #size: number;
  #minX: number;
  #minY: number;
  #maxX: number;
  #maxY: number;

  constructor(queue: Node[]) {
    this.#queue = queue;
    const size = Math.max(1, Math.ceil(Math.sqrt(queue.length / NODES_PER_CELL)));
    this.#size = size;
    const bounds = new Float64Array(queue.length * 4);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < queue.length; i++) {
      const offset = i * 4;
      if (!queue[i].writeRenderBounds(bounds, offset)) {
        bounds[offset] = NaN;
        continue;
      }
      minX = Math.min(minX, bounds[offset]);
      minY = Math.min(minY, bounds[offset + 1]);
      maxX = Math.max(maxX, bounds[offset + 2]);
      maxY = Math.max(maxY, bounds[offset + 3]);
    }
    this.#minX = minX;
    this.#minY = minY;
    this.#maxX = maxX;
    this.#maxY = maxY;
    const cells = this.#cells;
    const fallback = this.#fallback;

    for (let i = 0; i < queue.length; i++) {
      const offset = i * 4;
      if (Number.isNaN(bounds[offset])) {
        fallback.push(i);
        continue;
      }
      const x0 = cell(bounds[offset], minX, maxX, size);
      const y0 = cell(bounds[offset + 1], minY, maxY, size);
      const x1 = cell(bounds[offset + 2], minX, maxX, size);
      const y1 = cell(bounds[offset + 3], minY, maxY, size);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_CELLS_PER_NODE) {
        fallback.push(i);
        continue;
      }
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) (cells[y * size + x] ??= []).push(i);
      }
    }
  }

  pick(point: Point): Node | undefined {
    const queue = this.#queue;
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].hit(point)) return queue[i];
      return;
    }
    const size = this.#size;
    const x = cell(point[0], this.#minX, this.#maxX, size);
    const y = cell(point[1], this.#minY, this.#maxY, size);
    const candidates = x < 0 || y < 0 ? undefined : this.#cells[y * size + x];
    const fallback = this.#fallback;
    // 两路逆序归并，同 z 时也保留最后绘制者优先，无需在每次查询时排序或去重。
    let a = (candidates?.length ?? 0) - 1;
    let b = fallback.length - 1;
    while (a >= 0 || b >= 0) {
      const index = candidates && a >= 0 && (b < 0 || candidates[a] > fallback[b]) ? candidates[a--] : fallback[b--];
      if (queue[index].hit(point)) return queue[index];
    }
    return undefined;
  }
}
