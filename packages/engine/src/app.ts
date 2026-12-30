import { EventEmitter } from 'eventemitter3';

import { Scene } from './scene';
import { Layer } from './scene/layer';
import { orderedLayers } from './scene/layer-order';
import { EventObserver } from './events';
import { Scheduler } from './scheduler';
import { InteractionManager } from './interaction';
import { serialize, deserialize, deserializeLayerInto, assertJSONVersion } from './serialization';
import { imageLoader } from './core/image-loader';

import type { Mat2d } from '@weiliang0121/rendx-core';
import type { LayerConfig } from './scene/layer';
import type { RendxJSON } from './serialization';
import type { Plugin } from './plugin';

export interface AppConfig extends LayerConfig {
  layers?: string[];
  /** 是否监听容器尺寸变化自动 resize（默认 false） */
  autoResize?: boolean;
  /** 内部容器的 CSS touch-action。省略时沿用浏览器与宿主样式。 */
  touchAction?: string;
}

/**
 * 逐帧回调。
 *
 * 返回 `true` 请求下一帧，即使当前帧没有脏层。
 */
export type FrameHook = (time: number) => boolean | void;

/** state 元信息（调试/快照用） */
interface StateMeta {
  owner: string;
  description: string;
}

/**
 * Rendx 引擎顶层控制器，负责场景、渲染层、事件和插件的统一管理。
 *
 * @example
 * ```ts
 * import { App, Node } from '@weiliang0121/rendx-engine';
 *
 * const app = new App({ width: 800, height: 600 });
 * app.mount(document.getElementById('container')!);
 *
 * const circle = Node.create('circle', { fill: '#f00' });
 * circle.shape.from(400, 300, 50);
 * app.scene.add(circle);
 * app.render();
 * ```
 */
export class App {
  cfg: AppConfig;
  scene: Scene;
  observer: EventObserver;

  /** 应用和插件共用的事件总线。事件可携带数据，状态变更通知仅发送事件名。 */
  bus = new EventEmitter();

  /**
   * 插件交互协调器 — 管理通道锁和元素特征查询。
   *
   * 通道锁用于解决交互插件之间的互斥（如 drag/connect/selection marquee
   * 在同一个 pointer 流上的冲突），元素特征查询用于在插件间传递元素语义
   * （如 "这个元素是否可拖拽"）。
   *
   * @example
   * ```ts
   * // 在插件 install() 中注册
   * app.interaction.register('drag', { channels: ['pointer-exclusive'], priority: 10 });
   * // 在事件回调中获取锁
   * if (app.interaction.acquire('pointer-exclusive', 'drag')) { ... }
   * ```
   */
  interaction = new InteractionManager();

  #rafId: number | null = null;
  #renderDirty = false;
  #mounted = false;
  #disposed = false;
  #container: HTMLDivElement | null = null;
  #eventLayer: Layer;
  #resizeObserver: ResizeObserver | null = null;
  #plugins: Plugin[] = [];
  /** 同一函数每帧执行一次，订阅可分别撤回。 */
  #frameHooks = new Map<FrameHook, number>();
  /** 同步安装期间记录撤销操作，嵌套安装各自管理自己的资源。 */
  #installUndo?: (() => void)[];
  /** 安装成功后保留撤销操作，按插件实例卸载，避免旧引用误删同名新插件。 */
  #pluginUndo = new Map<Plugin, (() => void)[]>();
  /** 声明层不进快照。最后一个插件卸载时只移除安装期间创建的层。 */
  #pluginLayers = new Map<string, { refs: number; created?: Layer }>();

  // ========================
  // State Management
  // ========================
  #state = new Map<string, unknown>();
  #stateMeta = new Map<string, StateMeta>();
  #scheduler: Scheduler;
  #unsubscribeImages: () => void;

  /** 挂载容器（供插件访问） */
  get container(): HTMLDivElement | null {
    return this.#container;
  }

  /** 是否已挂载 */
  get mounted(): boolean {
    return this.#mounted;
  }

  /**
   * @param cfg - 引擎配置（width/height/layers/autoResize 等）
   */
  constructor(cfg: Partial<AppConfig> = {}) {
    // 拷一份：resize() 会改 width / height，不该改到调用方手里那个对象上
    this.cfg = { ...cfg } as AppConfig;
    this.scene = new Scene();

    // 调度器：batch state 通知到微任务
    this.#scheduler = new Scheduler((keys) => {
      for (const key of keys) {
        this.bus.emit(`state:${key}`);
      }
    });

    // 事件层总是立即分配，用于事件绑定和坐标换算。
    this.#eventLayer = new Layer('__event__', 99999, this.cfg, true);
    this.scene.registerLayer(this.#eventLayer);

    // 创建默认渲染层
    this.scene.registerLayer(new Layer('default', 0, this.cfg));

    // 创建用户指定的额外渲染层
    if (cfg.layers) {
      cfg.layers.forEach((name, i) => {
        if (name === 'default') return; // 已创建
        this.scene.registerLayer(new Layer(name, i + 1, this.cfg));
      });
    }

    // EventObserver 绑定事件层的 Renderer
    this.observer = new EventObserver(this.scene, this.#eventLayer.renderer);

    // 图片加载完成时自动重启渲染循环
    this.#unsubscribeImages = imageLoader.subscribe(() => this.requestRender());
  }

  /**
   * 挂载已有的渲染元素，设置视口映射并绑定事件。后续按需创建的元素按层序插入。
   * @param container - 宿主 DOM 元素
   */
  mount(container: HTMLElement) {
    if (this.#mounted || this.#disposed) return this;

    // 各层的 Canvas 或 SVG 元素在内部容器中堆叠。
    this.#container = document.createElement('div');
    this.#container.style.position = 'relative';
    this.#container.style.width = `${this.cfg.width ?? 800}px`;
    this.#container.style.height = `${this.cfg.height ?? 600}px`;
    this.#container.style.overflow = 'hidden';
    if (this.cfg.touchAction !== undefined) this.#container.style.touchAction = this.cfg.touchAction;
    container.appendChild(this.#container);

    // 按 layerIndex 顺序挂载各层。
    for (const layer of this.scene.layers) this.#mountLayer(layer);

    // 视口矩阵只挂在 Scene 上：节点 worldMatrix = scene × layer × node，
    // 层再挂一次就会被乘两遍（viewport 一旦不是默认值，图形会被放大两次）
    this.scene.setMatrix(this.#eventLayer.renderer.viewMatrix as Mat2d);
    this.observer.bindEvents();
    this.#mounted = true;

    // 自动 resize
    if (this.cfg.autoResize) {
      this.#resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          this.resize(width, height);
        }
      });
      this.#resizeObserver.observe(container);
    }

    // 允许先安装的插件等到容器和事件层都就绪后再挂载 DOM。
    this.bus.emit('app:mount');
    return this;
  }

  #mountLayer(layer: Layer) {
    const container = this.#container;
    if (!container) return;
    layer.whenRendererReady(({ el }) => {
      // 初次挂载按场景顺序追加。晚创建的元素插在下一张已有的画布前，
      // 同 z-index 的层仍按注册顺序叠放，与拾取、导出一致。
      if (this.#mounted) {
        const layers = this.scene.layers;
        for (let i = layers.indexOf(layer) + 1; i < layers.length; i++) {
          if (layers[i].hasRenderer) {
            container.insertBefore(el, layers[i].renderer.el);
            return;
          }
        }
      }
      container.appendChild(el);
    });
  }

  /** 添加渲染层 */
  addLayer(name: string, index: number) {
    if (this.scene.getLayer(name)) {
      throw new Error(`Layer "${name}" already exists.`);
    }
    const layer = new Layer(name, index, this.cfg);
    this.scene.registerLayer(layer);

    this.#mountLayer(layer);
    return layer;
  }

  /** 获取层 */
  getLayer(name: string) {
    return this.scene.getLayer(name);
  }

  /**
   * 获取或创建图层（get-or-create 语义）。
   * 多个插件声明同名图层时，只会创建一次。
   *
   * zIndex 语义：
   * - 传入时代表全局层级意图（负数 = default 之下，正数 = default 之上）
   * - 若与已有层冲突，自动向上偏移到最近可用值
   * - 省略时自动分配（当前最高非事件层 + 1）
   *
   * @param name - 层名称
   * @param zIndex - 全局层级意图（可选）
   */
  acquireLayer(name: string, zIndex?: number): Layer {
    const existing = this.scene.getLayer(name);
    if (existing) return existing;
    const index = zIndex !== undefined ? this.#resolveIndex(zIndex) : this.#nextAvailableIndex();
    return this.addLayer(name, index);
  }

  /**
   * 解析 zIndex：若已被占用则向上偏移到最近可用值。
   * 保证返回值不会与任何已有层的 layerIndex 冲突。
   */
  #resolveIndex(desired: number): number {
    // 沿有序层表跳过连续占用的索引。多个层可共用同一索引，只偏移一次。
    for (const layer of orderedLayers(this.scene.layers)) {
      if (layer.layerIndex > desired) break;
      if (layer.layerIndex === desired) desired++;
    }
    return desired;
  }

  /**
   * 自动分配：当前最高非事件层 index + 1。
   * 保证返回值始终 >= 1（default 层固定为 0）。
   */
  #nextAvailableIndex(): number {
    let max = 0;
    for (const l of this.scene.layers) {
      if (!l.isEventLayer && l.layerIndex > max) max = l.layerIndex;
    }
    return max + 1;
  }

  /**
   * 注册插件。流程：
   * 1. 检查安装条件并按名去重
   * 2. 注册 state 声明（key 冲突则抛错）
   * 3. 自动 acquireLayer（声明的图层）
   * 4. 调用 plugin.install(app)
   *
   * @param plugin - 实现 Plugin 接口的插件实例
   */
  use(plugin: Plugin) {
    plugin.validateInstall?.(this);
    if (this.#plugins.some((p) => p.name === plugin.name)) {
      console.warn(`Plugin "${plugin.name}" is already registered.`);
      return this;
    }

    // 先校验所有声明，包含同一插件内部的重复键。
    const state = plugin.state ?? [];
    const keys = new Set<string>();
    for (const { key } of state) {
      const owner = this.#stateMeta.get(key)?.owner ?? (keys.has(key) ? plugin.name : undefined);
      if (owner !== undefined) {
        throw new Error(`State key "${key}" already declared by plugin "${owner}". Plugin "${plugin.name}" cannot redeclare it.`);
      }
      keys.add(key);
    }
    const layers = [...(plugin.layers ?? [])].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
    const parent = this.#installUndo;
    const undo: (() => void)[] = [];
    this.#installUndo = undo;
    try {
      for (const decl of state) {
        const { key } = decl;
        undo.push(() => {
          this.#scheduler.forgetState(key);
          this.#stateMeta.delete(key);
          this.#state.delete(key);
        });
        this.#stateMeta.set(key, { owner: plugin.name, description: decl.description });
        this.#state.set(key, decl.initial);
      }
      for (const { name, zIndex } of layers) {
        const entry = this.#pluginLayers.get(name) ?? { refs: 0 };
        if (!this.getLayer(name)) entry.created = this.acquireLayer(name, zIndex);
        entry.refs++;
        this.#pluginLayers.set(name, entry);
        undo.push(() => {
          if (--entry.refs > 0) return;
          this.#pluginLayers.delete(name);
          if (entry.created && this.getLayer(name) === entry.created) this.scene.removeLayer(name);
        });
      }
      this.#plugins.push(plugin);
      undo.push(() => {
        const index = this.#plugins.indexOf(plugin);
        if (index !== -1) this.#plugins.splice(index, 1);
        this.interaction.unregister(plugin.name);
      });
      plugin.install(this);
      this.#pluginUndo.set(plugin, undo);
      return this;
    } catch (error) {
      this.#releasePlugin(plugin, undo, true);
      throw error;
    } finally {
      this.#installUndo = parent;
    }
  }

  /** 卸载指定实例，保留用户创建的层和仍由其他插件声明的层。 */
  unuse(plugin: Plugin) {
    const undo = this.#pluginUndo.get(plugin);
    if (!undo) return this;
    this.#pluginUndo.delete(plugin);
    this.#releasePlugin(plugin, undo, false);
    return this;
  }

  #releasePlugin(plugin: Plugin, undo: (() => void)[], rollback: boolean) {
    // dispose 仍可访问声明的层与状态。某一步出错也应继续清理，回滚时保留原始安装异常。
    if (this.#plugins.includes(plugin)) undo.push(() => plugin.dispose?.());
    const errors: unknown[] = [];
    while (undo.length) {
      const release = undo.pop()!;
      try {
        release();
      } catch (error) {
        if (rollback) console.warn(`Plugin "${plugin.name}" cleanup failed during installation rollback.`, error);
        else errors.push(error);
      }
    }
    const dispatcher = this.observer.dispatcher;
    if (dispatcher.last && !dispatcher.last.target.source(this.scene)) dispatcher.clear();
    if (errors.length) throw errors[0];
  }

  /** 获取已注册的插件 */
  getPlugin(name: string): Plugin | undefined {
    return this.#plugins.find((p) => p.name === name);
  }

  // ========================
  // Centralized State
  // ========================

  /**
   * 写入 state（同步写入 + 异步批量通知）。
   * key 必须先由某个插件在 `state[]` 中声明，否则抛错。
   * 写入后立即可通过 `getState()` 读到最新值，通知在微任务中批量发出。
   */
  setState(key: string, value: unknown) {
    if (!this.#stateMeta.has(key)) {
      throw new Error(`State key "${key}" is not declared by any plugin. ` + `Plugins must declare state keys in their "state" array.`);
    }
    this.#state.set(key, value);
    this.#scheduler.markState(key);
  }

  /**
   * 读取 state（同步读取，始终返回最新值）。
   * @returns 对应 key 的当前值，不存在则返回 undefined
   */
  getState<T>(key: string): T | undefined {
    return this.#state.get(key) as T | undefined;
  }

  /**
   * 导出完整 state 快照（调试/devtools 用）。
   * 返回每个 key 的当前值、所属插件和描述信息。
   */
  dumpState(): Record<string, { value: unknown; owner: string; description: string }> {
    const result: Record<string, { value: unknown; owner: string; description: string }> = {};
    for (const [key, value] of this.#state) {
      const meta = this.#stateMeta.get(key)!;
      result[key] = { value, owner: meta.owner, description: meta.description };
    }
    return result;
  }

  /** 同步渲染一帧。适用于静态内容，仅重绘脏层 */
  render() {
    if (this.#disposed) return;
    // 确保 Scene 的 local/world matrix 已刷新（zoom-plugin 等外部修改 translate/scale 后需要）
    const sceneChanged = this.scene.updateMatrix();
    for (const layer of this.scene.layers) {
      // scene 动了，层的 worldMatrix 就过期了：层自己不脏也得重算 + 重画。
      // 独立变换层不吃 scene 变换，不必跟着走。
      if (sceneChanged && !layer.independentTransform) layer.worldMatrixNeedUpdate = true;
      if (layer.sign()) {
        layer.draw();
      }
    }
  }

  /** 请求异步渲染帧（幂等，一帧只执行一次）。无变化时自动停止 rAF 链 */
  requestRender() {
    if (this.#disposed) return;
    this.#renderDirty = true;
    if (this.#rafId === null) {
      this.#rafId = requestAnimationFrame((t) => this.#frame(t));
    }
  }

  /**
   * 注册逐帧回调。
   *
   * 回调在动画推进和自然完成通知之后、绘制之前执行。返回 true 请求下一帧。
   * 同一函数每帧执行一次，每次注册返回独立的取消函数。
   */
  onFrame(hook: FrameHook): () => void {
    this.#frameHooks.set(hook, (this.#frameHooks.get(hook) ?? 0) + 1);
    let active = true;
    const off = () => {
      if (!active) return;
      active = false;
      const count = this.#frameHooks.get(hook) ?? 0;
      if (count > 1) this.#frameHooks.set(hook, count - 1);
      else this.#frameHooks.delete(hook);
    };
    this.#installUndo?.push(off);
    return off;
  }

  /**
   * 同步推进一帧：tick → 帧回调 → 绘制脏层。
   *
   * 返回「是否还需要下一帧」：有活跃动画、脏层、帧回调要求继续、或者这一帧里又有人调了
   * `requestRender()`。rAF 链（`#frame`）就是循环调用它；测试也能直接调它，
   * 用给定时间戳把动画推到确定的位置，不必等真实帧、也不必 mock rAF。
   */
  advance(time: number): boolean {
    if (this.#disposed) return false;
    // 先清标记，推进期间如果又有新请求会重新标脏
    this.#renderDirty = false;

    const frame = { pending: false, completions: [] as (() => void)[] };
    this.scene.tick(time, frame);
    for (const complete of frame.completions) {
      complete();
      if (this.#disposed) return false;
    }

    for (const hook of this.#frameHooks.keys()) {
      if (hook(time)) frame.pending = true;
      if (this.#disposed) return false;
    }

    const sceneChanged = this.scene.updateMatrix();

    let anyDirty = false;
    for (const layer of this.scene.layers) {
      if (sceneChanged && !layer.independentTransform) layer.worldMatrixNeedUpdate = true;
      if (layer.sign()) {
        layer.draw();
        anyDirty = true;
      }
    }

    return anyDirty || frame.pending || this.#renderDirty;
  }

  #frame(time: number) {
    const current = this.#rafId;
    const pending = this.advance(time);
    // 清场或销毁可能发生在帧回调中，不能重启已取消的调度或覆盖新的请求。
    if (this.#rafId !== current) return;
    if (pending) {
      this.#rafId = requestAnimationFrame((t) => this.#frame(t));
    } else {
      this.#rafId = null;
    }
  }

  /**
   * 调整画布尺寸，同步更新所有层、容器和视口矩阵
   * @param width - 新宽度（像素）
   * @param height - 新高度（像素）
   */
  resize(width: number, height: number) {
    this.cfg.width = width;
    this.cfg.height = height;

    // 同步 resize 所有层
    for (const layer of this.scene.layers) {
      layer.resize({ width, height });
    }

    // 更新容器尺寸
    if (this.#container) {
      this.#container.style.width = `${width}px`;
      this.#container.style.height = `${height}px`;
    }

    // 所有层共享同一 viewMatrix（挂在 Scene 上，见 mount()）
    this.scene.setMatrix(this.#eventLayer.renderer.viewMatrix as Mat2d);

    // resize 已经清空了位图：不重画，静态场景就只剩一张白纸
    for (const layer of this.scene.layers) {
      layer.setDirty(true);
    }

    // 通知插件 resize
    for (const plugin of this.#plugins) {
      plugin.resize?.(width, height);
    }

    this.requestRender();
  }

  // ========================
  // Cursor
  // ========================

  /**
   * 设置容器的鼠标光标样式。
   * @param cursor - CSS cursor 值（如 'pointer'、'crosshair'、'grab'）
   */
  setCursor(cursor: string) {
    if (this.#container) {
      this.#container.style.cursor = cursor;
    }
  }

  /**
   * 重置鼠标光标为默认值。
   */
  resetCursor() {
    if (this.#container) {
      this.#container.style.cursor = '';
    }
  }

  /**
   * 清空所有层的内容。
   *
   * 清完之后层是空的，插件手里那些「常驻池」节点（选框、提示框、预览线……）也随之离层：
   * 引用还指着一个已经不在画上的节点。所以清完必须通知插件自己重置——不通知的话，
   * 之后往那个已离层的组里加东西既不报错、也画不出来（`layer.find()` 更是找不到）。
   */
  clear() {
    this.observer.dispatcher.clear();
    if (this.#rafId !== null) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = null;
    }
    for (const layer of this.scene.layers) {
      layer.clear();
    }
    for (const plugin of this.#plugins) {
      plugin.clear?.();
    }
  }

  /** 结束应用生命周期。插件清理失败时，先释放其余资源再抛出首个异常。 */
  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    // 不调 clear()：那个会先让插件把节点重建一遍，而它们马上就要被 dispose 掉。
    // 这里只要把层里的节点摘干净。
    if (this.#rafId !== null) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = null;
    }
    for (const layer of this.scene.layers) {
      layer.clear();
    }

    // 卸载所有插件
    const errors: unknown[] = [];
    this.#pluginUndo.clear();
    for (const plugin of this.#plugins) {
      try {
        plugin.dispose?.();
      } catch (error) {
        errors.push(error);
      }
    }
    this.#plugins = [];
    this.#pluginLayers.clear();

    // 清理事件总线、帧回调、状态和交互管理器
    this.bus.removeAllListeners();
    this.#frameHooks.clear();
    this.#state.clear();
    this.#stateMeta.clear();
    this.#scheduler.clear();
    this.interaction.dispose();
    this.#unsubscribeImages();

    if (this.#resizeObserver) {
      this.#resizeObserver.disconnect();
      this.#resizeObserver = null;
    }
    for (const layer of this.scene.layers) {
      layer.dispose();
    }
    this.observer.dispose();
    this.scene.dispose();
    if (this.#container) {
      this.#container.remove();
      this.#container = null;
    }
    this.#mounted = false;
    if (errors.length) throw errors[0];
  }

  // ========================
  // Export & Serialization
  // ========================

  /** 将所有渲染层合成到一个 Canvas 上并返回 */
  toCanvas(): HTMLCanvasElement {
    this.render();
    const sources: HTMLCanvasElement[] = [];
    for (const layer of this.scene.layers) {
      if (layer.isEventLayer || !layer.hasRenderer) continue;
      const el = layer.renderer.el as HTMLCanvasElement;
      // 用能力探测而不是 instanceof：worker 里的 OffscreenCanvas 没有 tagName，SVG 元素没有 getContext
      if (typeof el?.getContext !== 'function') {
        throw new Error(`toCanvas() 只能导出 canvas 后端的层："${layer.layerName}" 的渲染器不是 <canvas>。` + '（SVG 后端是矢量 DOM，同步合成需要在 canvas 之外先把它光栅化）');
      }
      sources.push(el);
    }
    // 全空的延迟场景仍能导出透明画布，只借用事件层的设备尺寸，不绘制事件层。
    const reference = sources[0] ?? (this.#eventLayer.renderer.el as HTMLCanvasElement);
    if (!sources.length && (!this.scene.layers.some((l) => !l.isEventLayer) || typeof reference.getContext !== 'function')) throw new Error('toCanvas() 没有可导出的渲染层');

    const canvas = document.createElement('canvas');
    // 按源 canvas 的位图尺寸导出：它已经乘过 devicePixelRatio，
    // 写逻辑尺寸会把高分屏下的内容裁掉一半。
    canvas.width = reference.width;
    canvas.height = reference.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('toCanvas() 拿不到 2D 上下文');
    for (const src of sources) {
      if (src.width === canvas.width && src.height === canvas.height) {
        ctx.drawImage(src, 0, 0);
      } else {
        ctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, canvas.width, canvas.height);
      }
    }
    return canvas;
  }

  /** 序列化所有渲染层的场景图为 JSON，可用于保存/回放 */
  toJSON(): RendxJSON {
    // 插件自己的层不进快照：这些层的内容是插件状态的投影，由插件的 serialize() 负责重建。
    // 把它们当普通节点存下来，恢复时既会和插件重建的东西重叠，又会把插件持有的层换掉。
    const layers = this.scene.layers.filter((l) => !l.isEventLayer && !this.#pluginLayers.has(l.layerName));
    const json = serialize(layers, this.cfg.width ?? 800, this.cfg.height ?? 600);

    // 收集插件状态
    const pluginsData: Record<string, Record<string, unknown>> = {};
    for (const plugin of this.#plugins) {
      if (plugin.serialize) {
        pluginsData[plugin.name] = plugin.serialize();
      }
    }
    if (Object.keys(pluginsData).length > 0) {
      json.plugins = pluginsData;
    }

    return json;
  }

  /**
   * 从 JSON 快照创建新的 App 实例（静态工厂方法）
   * @param json - 由 toJSON() 生成的场景快照
   * @param cfg - 可选的额外配置（会与 json 中的 width/height 合并）
   */
  static fromJSON(json: RendxJSON, cfg: Partial<AppConfig> = {}): App {
    const merged: Partial<AppConfig> = {
      ...cfg,
      width: json.width,
      height: json.height,
    };
    const app = new App(merged);

    // 移除默认层（fromJSON 自行管理层）
    app.scene.removeLayer('default');

    // 反序列化各层
    const layers = deserialize(json, merged);
    for (const layer of layers) {
      app.scene.registerLayer(layer);
    }

    return app;
  }

  /**
   * 将 JSON 快照恢复到当前 App 实例（就地替换所有渲染层内容）。
   * 与静态 fromJSON 不同，此方法不创建新 App，保留挂载状态和插件。
   *
   * 层对象会保留（见下），**节点是新建的**：快照里只有几何、属性与 `data`，
   * 事件监听器和进行中的动画存不进 JSON，恢复之后需要重新绑定。
   */
  restoreFromJSON(json: RendxJSON) {
    assertJSONVersion(json);
    for (const plugin of this.#plugins) plugin.beforeRestore?.();
    this.observer.dispatcher.clear();

    // 就地恢复：名字与层级都对得上的层留着（层对象、画布元素都不换），只换内容。
    // 整层删了重建的话，外面拿着的 `getLayer()` 引用全部指向一张已经不在页面上的画布。
    const incoming = new Map(json.layers.map((l) => [l.name, l]));
    const isUserLayer = (l: Layer) => !l.isEventLayer && !this.#pluginLayers.has(l.layerName);

    for (const layer of this.scene.layers.filter(isUserLayer)) {
      const target = incoming.get(layer.layerName);
      if (target && target.index === layer.layerIndex) continue;
      this.scene.removeLayer(layer.layerName);
    }

    for (const layerJSON of json.layers) {
      // 插件声明的层由插件自己重建（`toJSON()` 本来也不会写出它们）
      if (this.#pluginLayers.has(layerJSON.name)) continue;
      const existing = this.scene.getLayer(layerJSON.name);
      if (existing) {
        deserializeLayerInto(existing, layerJSON);
        continue;
      }
      const layer = new Layer(layerJSON.name, layerJSON.index, this.cfg);
      deserializeLayerInto(layer, layerJSON);
      this.scene.registerLayer(layer);
      this.#mountLayer(layer);
    }

    // 恢复插件状态
    if (json.plugins) {
      for (const plugin of this.#plugins) {
        const data = json.plugins[plugin.name];
        if (data && plugin.deserialize) {
          plugin.deserialize(data);
        }
      }
    }
    for (const plugin of this.#plugins) plugin.afterRestore?.();
  }
}
