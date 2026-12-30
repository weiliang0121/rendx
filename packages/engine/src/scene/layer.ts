import { Renderer } from '../renderers';
import { Group } from './group';
import { PickIndex } from './pick-index';
import { DirtyRegion } from './dirty-region';

import type { Point } from '@weiliang0121/rendx-core';
import type { RendererConfig } from '../renderers/renderer';
import type { Node } from './node';
import type { Graphics } from '../core';

export interface LayerConfig extends RendererConfig {
  /** 延迟创建非事件层的渲染器，直至首次绘制内容或读取 layer.renderer。默认关闭。 */
  lazyLayers?: boolean;
}

/**
 * Layer — 分层渲染节点
 * 每层独立管理绘制队列和 Canvas 或 SVG 元素，非事件层可以按需分配渲染器。
 * 继承 Group，通过 layer.add(node, index?) 插入子节点。
 */
export class Layer extends Group {
  override type: number = 4;

  /** 层名称 */
  layerName: string;

  /** 层级序号（CSS z-index） */
  layerIndex: number;

  #renderer?: Renderer;
  #pendingConfig?: Partial<RendererConfig>;
  #attach?: (renderer: Renderer) => void;

  /** 无副作用地检查本层是否已有渲染器。 */
  get hasRenderer() {
    return this.#renderer !== undefined;
  }

  /** 显式访问时立即分配，便于宿主提前设置样式或预热交互层。 */
  get renderer(): Renderer {
    if (this.#renderer) return this.#renderer;
    if (!this.#pendingConfig) throw new Error(`Layer "${this.layerName}" has been disposed.`);
    const renderer = new Renderer(this.#pendingConfig);
    this.renderer = renderer;
    return renderer;
  }

  set renderer(renderer: Renderer) {
    this.#renderer = renderer;
    this.#pendingConfig = undefined;
    const el = renderer.el;
    el.style.position = 'absolute';
    el.style.left = '0';
    el.style.top = '0';
    el.style.zIndex = String(this.layerIndex);
    if (this.isEventLayer) el.style.background = 'transparent';
    else el.style.pointerEvents = 'none';
    this.#attach?.(renderer);
    this.#attach = undefined;
  }

  /** @internal 挂载时只登记一次。层先于渲染器卸载时丢弃回调。 */
  whenRendererReady(attach: (renderer: Renderer) => void) {
    if (this.#renderer) attach(this.#renderer);
    else if (this.#pendingConfig) this.#attach = attach;
  }

  /** 是否为内置事件层（不可删除，不渲染内容） */
  isEventLayer: boolean;

  /** 是否启用视口裁剪（默认 true，Text 层等可关闭） */
  culling: boolean;

  /** 队列独立于重绘标记，提前调用 pick() 不会取消下一次绘制。 */
  #queue?: Node[];
  #culledQueue?: Node[];
  #pickIndex?: PickIndex;
  #spatialIndex = false;
  #dirtyRect = false;
  #region?: DirtyRegion;

  /** 首次拾取时构建空间索引，适合同一帧内多次查询的大图层。 */
  get spatialIndex() {
    return this.#spatialIndex;
  }

  set spatialIndex(enabled: boolean) {
    this.#spatialIndex = enabled;
    if (!enabled) this.#pickIndex = undefined;
  }

  /** 内置 Canvas 可按局部区域重绘。结构变化、共享资源等情况仍整层绘制。 */
  get dirtyRect() {
    return this.#dirtyRect;
  }

  set dirtyRect(enabled: boolean) {
    if (this.#dirtyRect === enabled) return;
    this.#dirtyRect = enabled;
    this.setDirty(true);
  }

  constructor(name: string, index: number, cfg: Partial<LayerConfig>, isEventLayer = false) {
    super();
    if (!Number.isFinite(index)) throw new RangeError('Layer index must be finite.');
    this.layerName = name;
    this.layerIndex = index;
    this.isEventLayer = isEventLayer;
    this.culling = !isEventLayer;
    if (cfg.lazyLayers && !isEventLayer) this.#pendingConfig = { ...cfg };
    else this.renderer = new Renderer(cfg);
  }

  /** 子树里任何结构 / 层级 / 可见性变化都会冒泡到这里：队列缓存跟着过期 */
  override setDirty(dirty: boolean) {
    if (dirty) {
      this.#queue = undefined;
      this.#culledQueue = undefined;
      this.#pickIndex = undefined;
      this.#region = undefined;
    }
    return super.setDirty(dirty);
  }

  /** @internal 在节点替换世界范围之前，保留旧像素并使拾取缓存失效。 */
  invalidateBounds(node: Node) {
    if (this.#pickIndex) this.#pickIndex = undefined;
    this.#region?.record(node);
  }

  /** 仅查询本层，优先返回最后绘制的节点。 */
  pick(point: Point): Node | undefined {
    if (this.isEventLayer) return;
    const queue = this.getQueue();
    if (this.#spatialIndex) return (this.#pickIndex ??= new PickIndex(queue)).pick(point);
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].hit(point)) return queue[i];
    }
    return undefined;
  }

  /**
   * 获取当前层的渲染队列（仅 type=3 的 Node）。
   * 只读缓存、不碰 `dirty`：命中检测、小地图、缩放适配都会来取，它们不该影响重画。
   */
  getQueue(): Node[] {
    if (!this.#queue) {
      const queue: Node[] = [];
      this.traverse((node: Graphics) => {
        if (node.type === 3) queue.push(node as Node);
      });
      queue.sort((a, b) => a.ez - b.ez);
      this.#queue = queue;
    }
    return this.#queue;
  }

  /** 层级是否需要重绘 */
  override sign(): boolean {
    if (this.isEventLayer) return false; // 事件层不渲染
    return this.#region?.pending || super.sign();
  }

  override update() {
    // 组重排或换父级后，提前拾取可能已用上一帧的有效 z 构造了队列。
    // 让接下来的 update 刷新整条父链，再按新顺序收集。
    if (this.dirty && this.#queue) this.setDirty(true);
    super.update();
  }

  /** 绘制本层 */
  draw() {
    if (this.isEventLayer) return;
    this.update();
    const queue = this.getQueue();
    if (!this.#renderer) {
      // 先更新节点与命中范围。只有从未分配过的空层才可以跳过清屏。
      const { width, height } = this.#pendingConfig ?? {};
      if (!queue.some((node) => node.renderable() && (!this.culling || width === undefined || height === undefined || node.inViewport(width, height)))) {
        this.setDirty(false);
        return;
      }
    }
    const renderer = this.renderer;
    this.setDirty(false);
    const region = this.#region;
    this.#region = undefined;
    if (region?.draw(queue, renderer, this.culling)) {
      this.#region = region;
      return;
    }
    renderer.draw(this.culling ? this.#cullViewport(queue) : queue);
    const ratio = this.#dirtyRect && renderer.regionPixelRatio;
    if (ratio && queue.every(DirtyRegion.supports)) {
      this.#region = new DirtyRegion(this.culling, ratio);
    }
  }

  /**
   * 视口裁剪：过滤掉世界包围盒完全在画布外的节点，减少 draw call。
   * 包围盒由节点自己缓存（含描边余量）；没有可用包围盒的节点（如未测量的 Text）不会被剔除。
   */
  #cullViewport(queue: Node[]): Node[] {
    const { width, height } = this.renderer.cfg;
    const culled = (this.#culledQueue ??= []);
    culled.length = 0;
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      if (node.inViewport(width, height)) culled.push(node);
    }
    return culled;
  }

  resize(size: { width: number; height: number }) {
    this.#region = undefined;
    if (this.#pendingConfig) Object.assign(this.#pendingConfig, size);
    this.#renderer?.resize(size);
  }

  override clear() {
    super.clear();
    this.#renderer?.clear();
  }

  override dispose() {
    super.dispose();
    this.#pendingConfig = undefined;
    this.#attach = undefined;
    this.#renderer?.dispose();
  }
}
