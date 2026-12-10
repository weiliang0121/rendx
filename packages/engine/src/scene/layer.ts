import { Renderer } from '../renderers';
import { Group } from './group';

import type { RendererConfig } from '../renderers/renderer';
import type { Node } from './node';
import type { Graphics } from '../core';

/**
 * Layer — 分层渲染节点
 * 每个 Layer 持有独立 Renderer（独立 Canvas/SVG 元素），实现多 Canvas 分层渲染。
 * Layer 本身是 Group 子类，节点通过 layer.add(node) 挂入层中。
 */
export class Layer extends Group {
  override type: number = 4;

  /** 层名称 */
  layerName: string;

  /** 层级序号（CSS z-index） */
  layerIndex: number;

  /** 独立渲染器 */
  renderer: Renderer;

  /** 是否为内置事件层（不可删除，不渲染内容） */
  isEventLayer: boolean;

  /** 是否启用视口裁剪（默认 true，Text 层等可关闭） */
  culling: boolean;

  #queue: Node[] = [];
  #culledQueue: Node[] = [];
  /**
   * 渲染队列缓存是否过期。它和 `dirty` 是两件事：`dirty` 问的是「这一层要不要重画」，
   * 这个问的是「队列要不要重新收集」。两者以前共用 `dirty`，`pick()` 取队列时顺手把它清了，
   * 结果是「摘掉节点 → 一次 pointermove → 这一帧不重画」，画面上留着已经不存在的节点。
   */
  #queueStale = true;

  constructor(name: string, index: number, cfg: Partial<RendererConfig>, isEventLayer = false) {
    super();
    this.layerName = name;
    this.layerIndex = index;
    this.isEventLayer = isEventLayer;
    this.culling = !isEventLayer;
    this.renderer = new Renderer(cfg);

    // 设置 Canvas/SVG 元素的样式
    const el = this.renderer.el;
    el.style.position = 'absolute';
    el.style.left = '0';
    el.style.top = '0';
    el.style.zIndex = String(index);

    if (isEventLayer) {
      // 事件层：透明、接收事件
      el.style.background = 'transparent';
    } else {
      // 渲染层：不接收事件
      el.style.pointerEvents = 'none';
    }
  }

  /** 子树里任何结构 / 层级 / 可见性变化都会冒泡到这里：队列缓存跟着过期 */
  override setDirty(dirty: boolean) {
    if (dirty) this.#queueStale = true;
    return super.setDirty(dirty);
  }

  /**
   * 获取当前层的渲染队列（仅 type=3 的 Node）。
   * 只读缓存、不碰 `dirty`：命中检测、小地图、缩放适配都会来取，它们不该影响重画。
   */
  getQueue(): Node[] {
    if (this.#queueStale) {
      const queue: Node[] = [];
      this.traverse((node: Graphics) => {
        if (node.type === 3) queue.push(node as Node);
      });
      queue.sort((a, b) => a.ez - b.ez);
      this.#queueStale = false;
      this.#queue = queue;
    }
    return this.#queue;
  }

  /** 层级是否需要重绘 */
  override sign(): boolean {
    if (this.isEventLayer) return false; // 事件层不渲染
    return super.sign();
  }

  /** 绘制本层 */
  draw() {
    if (this.isEventLayer) return;
    this.update();
    const queue = this.getQueue();
    this.setDirty(false);
    this.renderer.draw(this.culling ? this.#cullViewport(queue) : queue);
  }

  /**
   * 视口裁剪：过滤掉世界包围盒完全在画布外的节点，减少 draw call。
   * 包围盒由节点自己缓存（含描边余量）；没有可用包围盒的节点（如未测量的 Text）不会被剔除。
   */
  #cullViewport(queue: Node[]): Node[] {
    const { width, height } = this.renderer.cfg;
    const culled = this.#culledQueue;
    culled.length = 0;
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      if (node.inViewport(width, height)) culled.push(node);
    }
    return culled;
  }

  resize(size: { width: number; height: number }) {
    this.renderer.resize(size);
  }

  override clear() {
    super.clear();
    this.#queue = [];
    this.#queueStale = true;
    this.renderer.clear();
  }

  override dispose() {
    super.dispose();
    this.#queue = [];
    this.renderer.dispose();
  }
}
