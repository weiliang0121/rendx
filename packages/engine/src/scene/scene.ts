import { Graphics } from '../core/graphics';
import { orderedLayers } from './layer-order';

import type { Mat2d, Point } from '@weiliang0121/rendx-core';

import type { Node } from './node';
import type { Layer } from './layer';

/** 场景根节点（type=1），管理所有渲染层、提供命中检测和坐标映射 */
export class Scene extends Graphics {
  type: number = 1;
  /** 失效时直接丢弃旧队列，跨层查询之前也能回收已移除的节点。 */
  #queue?: Node[];

  /** 有序层列表（按 layerIndex 排序） */
  layers: Layer[] = [];

  /** 层名称 → Layer 快速查找 */
  #layerMap = new Map<string, Layer>();

  /** 注册一个 Layer（由 App 调用） */
  registerLayer(layer: Layer) {
    this.#layerMap.set(layer.layerName, layer);
    // 插件通常在事件层之前依次加层。从末尾找插入点，同索引保持注册顺序。
    const layers = orderedLayers(this.layers);
    let index = layers.length;
    while (index > 0 && layers[index - 1].layerIndex > layer.layerIndex) index--;
    layers.splice(index, 0, layer);
    // Layer 作为 Scene 子节点，继承 worldMatrix
    super.add(layer);
  }

  /** 按名称获取 Layer */
  getLayer(name: string): Layer | undefined {
    return this.#layerMap.get(name);
  }

  /** 移除 Layer（事件层不可移除） */
  removeLayer(name: string) {
    const layer = this.#layerMap.get(name);
    if (!layer || layer.isEventLayer) return;
    this.#layerMap.delete(name);
    this.layers = this.layers.filter((l) => l !== layer);
    super.remove(layer);
    layer.dispose();
  }

  /**
   * 默认 add：添加到 default 层（向下兼容）
   * 如果没有 layer，退回原行为（直接加到 Scene children）
   */
  override add(child: Graphics) {
    const defaultLayer = this.#layerMap.get('default');
    if (defaultLayer) {
      defaultLayer.add(child);
    } else {
      super.add(child);
    }
    return this;
  }

  override setDirty(dirty: boolean) {
    if (dirty) this.#queue = undefined;
    return super.setDirty(dirty);
  }

  /** 收集所有可渲染节点（type=3），按 ez 排序，带缓存 */
  getQueue(): Node[] {
    if (!this.#queue) {
      const queue: Node[] = [];
      // 如果有分层，从各层收集
      if (this.layers.length > 0) {
        for (const layer of this.layers) {
          if (!layer.isEventLayer) {
            // 大图层不能把每个节点展开成一个函数实参。
            const nodes = layer.getQueue();
            for (let i = 0; i < nodes.length; i++) queue.push(nodes[i]);
          }
        }
      } else {
        this.traverse((node: Graphics) => {
          if (node.type === 3) queue.push(node as Node);
        });
      }
      queue.sort((a, b) => a.ez - b.ez);
      this.#queue = queue;
    }
    return this.#queue;
  }

  /** 跨层命中检测：从最高层向下搜索 */
  pick(point: Point): Node | undefined {
    if (this.layers.length > 0) {
      // 从最高 layerIndex 往下遍历
      for (let i = this.layers.length - 1; i >= 0; i--) {
        const layer = this.layers[i];
        if (layer.isEventLayer) continue;
        const hit = layer.pick(point);
        if (hit) return hit;
      }
      return undefined;
    }
    const queue = this.getQueue();
    for (let i = queue.length - 1; i >= 0; i--) {
      const node = queue[i];
      if (node.hit(point)) return node;
    }
    return undefined;
  }

  /**
   * 屏幕坐标 → 场景坐标。场景变换不可逆时返回 null。
   * @param point - 画布像素坐标 [x, y]
   */
  position(point: Point): Point | null {
    return this.worldToLocal(point);
  }

  /**
   * 视口矩阵：场景单位 → 画布像素。`viewport` 不是默认值时，1 个场景单位对应多个像素
   * （例如 `viewport: [0, 0, w/2, h/2]` 下是 2 个），屏幕上看起来就是内容放大了两倍。
   *
   * 由 App 在 `mount()` / `resize()` 时按 renderer 的 viewport 写进 `setMatrix()`。
   * 返回副本：外部改它不会污染 Scene。缩放/平移这类按屏幕像素表达位移的地方，
   * 要先用它把像素换算回场景单位，否则 viewport 一改位移量就跟着放大。
   */
  get viewMatrix(): Mat2d {
    return this.baseMatrix ?? [1, 0, 0, 1, 0, 0];
  }
}
