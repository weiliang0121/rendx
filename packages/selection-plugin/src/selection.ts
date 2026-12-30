import { BoundingBox } from '@weiliang0121/rendx-bounding';

import { getWorldBBox } from './bbox';

import { Group, Node, bindPointerEnd, isSecondaryTouch, matchesPointer } from '@weiliang0121/rendx-engine';

import type { App, Plugin, Graphics, SimulatedEvent } from '@weiliang0121/rendx-engine';
import type { Point } from '@weiliang0121/rendx-core';
import type { SelectionPluginOptions, SelectionBoxStyle, HoverStyle, MarqueeStyle, SelectionChangeEvent, HoverChangeEvent } from './types';

// ── 默认样式 ─────────────────────────────────────────────

const DEFAULT_SELECTION_STYLE: Required<SelectionBoxStyle> = {
  stroke: '#1890ff',
  strokeWidth: 2,
  strokeDasharray: '6, 3',
  fill: 'transparent',
  padding: 2,
};

const DEFAULT_HOVER_STYLE: Required<HoverStyle> = {
  stroke: '#1890ff',
  strokeWidth: 1,
  strokeDasharray: '4, 2',
  fill: 'transparent',
  padding: 2,
};

const DEFAULT_MARQUEE_STYLE: Required<MarqueeStyle> = {
  stroke: '#1890ff',
  strokeWidth: 1,
  strokeDasharray: '4, 2',
  fill: 'rgba(24,144,255,0.08)',
};

// ── 最小拖拽距离（px），防止点击误触框选 ──
const DRAG_THRESHOLD = 3;

// ── 内部完整配置 ─────────────────────────────────────────

interface ResolvedOptions {
  selectionStyle: Required<SelectionBoxStyle>;
  hoverStyle: Required<HoverStyle>;
  marqueeStyle: Required<MarqueeStyle>;
  enableHover: boolean;
  enableMultiSelect: boolean;
  enableMarquee: boolean;
  zIndex: number;
  hitDelegate: ((target: Graphics) => Graphics | null) | null;
  filter: ((target: Graphics) => boolean) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  renderOverlay: ((target: Graphics, type: 'selection' | 'hover') => any | null) | null;
}

/** 覆盖矩形用得到的样式字段（与 `#createOverlayRect` 的入参一致） */
type OverlayStyle = { fill?: string; stroke?: string; strokeWidth?: number; strokeDasharray?: string };

/** 一帧里的一个覆盖层条目：要么是调用方给的自定义节点，要么是一个矩形（坐标已含 padding） */
type OverlayEntry = { custom: Graphics } | { x: number; y: number; width: number; height: number };

// ════════════════════════════════════════════════════════════
//  SelectionPlugin
// ════════════════════════════════════════════════════════════

export class SelectionPlugin implements Plugin {
  readonly name = 'selection';

  readonly state = [
    { key: 'selection:selected', description: '当前选中的节点列表', initial: [] as Graphics[] },
    { key: 'selection:hovering', description: '当前悬停的节点', initial: null as Graphics | null },
  ];

  get layers() {
    return [{ name: 'selection', zIndex: this.#opts.zIndex }];
  }

  // ── 私有字段 ──

  #app: App | null = null;
  #opts: ResolvedOptions;

  /** 当前选中列表 */
  #selected: Graphics[] = [];
  /** 当前悬停节点 */
  #hovering: Graphics | null = null;

  // ── 框选拖拽状态 ──
  #isDragging = false;
  #pointerId: number | undefined;
  #dragStartOffset: Point | null = null;
  #lastDragOffset: Point | null = null;
  /** 框选完成后跳过下一次 click 事件 */
  #skipNextClick = false;

  // ── 场景图覆盖节点 ──
  /**
   * 默认覆盖矩形的池（选中框 / 悬停框各一个）。
   *
   * 与 marquee 同一条约定：节点建一次就常驻组里，显隐只切 `display`。
   * 拖动时 drag-plugin 每帧调 `refreshOverlay()`，池化后不再每帧 create/remove。
   */
  #boxPool: Node[] = [];
  #hoverPool: Node[] = [];
  #boxGroup: Group | null = null;
  #hoverGroup: Group | null = null;
  #marqueeNode: Node | null = null;

  // ── 清理回调 ──
  #cleanups: (() => void)[] = [];

  // ──────────────────────────────────────────────────────────

  constructor(options: SelectionPluginOptions = {}) {
    this.#opts = {
      selectionStyle: { ...DEFAULT_SELECTION_STYLE, ...options.selectionStyle },
      hoverStyle: { ...DEFAULT_HOVER_STYLE, ...options.hoverStyle },
      marqueeStyle: { ...DEFAULT_MARQUEE_STYLE, ...options.marqueeStyle },
      enableHover: options.enableHover ?? false,
      enableMultiSelect: options.enableMultiSelect ?? true,
      enableMarquee: options.enableMarquee ?? false,
      zIndex: options.zIndex ?? 10,
      hitDelegate: options.hitDelegate ?? null,
      filter: options.filter ?? null,
      renderOverlay: options.renderOverlay ?? null,
    };
  }

  // ════════════════════════════════════════════════════════════
  //  Plugin lifecycle
  // ════════════════════════════════════════════════════════════

  install(app: App) {
    this.#app = app;

    // 注册到交互管理器（低优先级，被 drag/connect 抢占）
    app.interaction.register('selection', {
      channels: ['pointer-exclusive'],
      priority: 5,
    });

    const layer = app.getLayer('selection');
    if (!layer) {
      throw new Error('[rendx-selection-plugin] Layer "selection" not acquired. ' + 'Ensure the plugin is installed via app.use() so layers are auto-created.');
    }

    // 不参与命中检测 — 选框层仅做视觉装饰
    layer.setPointerEvents(false);
    // 不裁剪 — overlay 始终绘制
    layer.culling = false;
    // 独立变换 — overlay 使用 worldBBox 屏幕坐标绘制，不跟随 scene 缩放平移
    layer.independentTransform = true;

    // ── 创建几何容器（框选矩形默认隐藏） ──
    this.#buildOverlay();

    // ── 事件绑定 ──
    this.#bindEvents();
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  resize(_w: number, _h: number) {
    // 层的 resize 由 App 统一处理
  }

  dispose() {
    for (const fn of this.#cleanups) fn();
    this.#cleanups = [];

    this.#endMarquee();
    // 共享层在卸载后仍会保留，下一帧清掉已绘制的覆盖层。
    if (this.#boxGroup?.parent) this.#app?.requestRender();
    this.#dropOverlay();

    this.#app?.interaction.unregister('selection');
    if (this.#hovering && !this.#app?.interaction.isLocked('pointer-exclusive')) this.#app?.resetCursor();
    this.#selected = [];
    this.#hovering = null;
    this.#app = null;
  }

  /**
   * `app.clear()` 之后调用：所有层的节点都被清空了。
   *
   * 覆盖层容器与池里的矩形随之离层，选中集里的节点也不再是场景的一部分，
   * 两者一起丢掉，再把容器重建一遍——否则后续选框会往一个离层的组里加，
   * 不报错，也永远画不出来。
   */
  clear() {
    const removed = [...this.#selected];
    this.#resetState();
    this.#emitSelectionChange([], removed);
    this.#dropOverlay();
    this.#buildOverlay();
  }

  /** 快照可能来自没有安装 selection 的应用，这种情况下不会调用 deserialize。 */
  beforeRestore() {
    this.#resetState();
    this.#updateOverlay();
  }

  /** 清掉一切「指向场景里的节点」的交互态（不碰覆盖层容器） */
  #resetState() {
    this.#endMarquee();
    if (this.#hovering) this.#app?.resetCursor();
    this.#selected = [];
    this.#hovering = null;
    this.#syncState();
    this.#app?.setState('selection:hovering', null);
  }

  /** 摘掉自己建的三个覆盖层节点并清空池（不动同层里别人的节点） */
  #dropOverlay() {
    const layer = this.#app?.getLayer('selection');
    this.#boxGroup?.removeChildren();
    this.#hoverGroup?.removeChildren();
    for (const node of [this.#boxGroup, this.#hoverGroup, this.#marqueeNode]) {
      if (node && layer && node.parent === layer) layer.remove(node);
    }
    this.#boxGroup = null;
    this.#hoverGroup = null;
    this.#marqueeNode = null;
    this.#boxPool = [];
    this.#hoverPool = [];
  }

  /** 在 selection 层上建容器、池与框选矩形（install 与重建共用同一段） */
  #buildOverlay() {
    const layer = this.#app?.getLayer('selection');
    if (!layer) return;

    this.#boxGroup = this.#createGroup('__sel_boxes__');
    this.#hoverGroup = this.#createGroup('__sel_hover__');
    layer.add(this.#boxGroup);
    layer.add(this.#hoverGroup);

    this.#marqueeNode = this.#createOverlayRect(this.#opts.marqueeStyle);
    this.#marqueeNode.setDisplay(false);
    layer.add(this.#marqueeNode);
  }

  // ── 序列化 / 反序列化（供 history-plugin 等消费） ──

  /**
   * 选中状态是临时交互态，不序列化具体内容。
   * 返回空对象让 history-plugin 识别到该插件并在 restore 时调用 deserialize。
   */
  serialize(): Record<string, unknown> {
    return {};
  }

  /**
   * 场景快照恢复后重建覆盖层。
   *
   * restoreFromJSON 只替换用户内容层，插件声明过的层（含 "selection"）原样保留：
   * 这一层与 connect-plugin 等共用，`removeChildren()` 会把别人的常驻节点
   * （如连线预览线）一起删掉，而对方不一定会重建。
   *
   * 此方法：
   * 1. 清空选中 / 悬停状态
   * 2. 只摘自己建的那三个节点，连同池一起丢掉
   * 3. 重建覆盖层容器并挂载
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  deserialize(_data: Record<string, unknown>) {
    if (!this.#app) return;

    // 1. 清空交互状态
    this.#resetState();

    // 2. 层还在（restoreFromJSON 保留插件层），只摘自己的节点
    const layer = this.#app.getLayer('selection');
    if (!layer) return;

    layer.setPointerEvents(false);
    layer.culling = false;
    layer.independentTransform = true;

    // 3. 重建覆盖层容器
    this.#dropOverlay();
    this.#buildOverlay();

    // 4. 触发 selection:change 通知外部（如 info-panel）
    this.#emitSelectionChange([], []);
  }

  // ════════════════════════════════════════════════════════════
  //  Public API
  // ════════════════════════════════════════════════════════════

  /** 获取当前选中列表（只读视图） */
  getSelected(): readonly Graphics[] {
    return this.#selected;
  }

  /** 获取当前悬停节点 */
  getHovering(): Graphics | null {
    return this.#hovering;
  }

  /** 编程式设置选中列表 */
  select(targets: Graphics[]) {
    const filtered = this.#applyFilter(targets);
    const added = filtered.filter((t) => !this.#selected.includes(t));
    const removed = this.#selected.filter((t) => !filtered.includes(t));
    if (!added.length && !removed.length) return;

    this.#selected = filtered;
    this.#syncState();
    this.#updateOverlay();
    this.#emitSelectionChange(added, removed);
  }

  /** 刷新 overlay（供外部插件在位置变化后调用） */
  refreshOverlay() {
    // 拖拽和历史回放在绘制前写入位置。只提前更新发生变换的目标子树，
    // 保留世界矩阵更新标记，让所属层在下一帧仍能检测到这次位移。
    for (const target of this.#selected) this.#updateTarget(target);
    if (this.#hovering && !this.#selected.includes(this.#hovering)) this.#updateTarget(this.#hovering);
    this.#updateOverlay();
  }

  #updateTarget(target: Graphics) {
    if ((!target.needUpdate && !target.worldMatrixNeedUpdate) || !target.display) return;
    target.update();
    target.worldMatrixNeedUpdate = true;
  }

  /** 编程式清空选中 */
  clearSelection() {
    if (!this.#selected.length) return;
    const removed = [...this.#selected];
    this.#selected = [];
    this.#syncState();
    this.#updateOverlay();
    this.#emitSelectionChange([], removed);
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 事件绑定
  // ════════════════════════════════════════════════════════════

  #bindEvents() {
    const scene = this.#app!.scene;

    // click 始终监听（选中 / 切换 / 清空）
    scene.on('click', this.#onClick);
    this.#cleanups.push(() => scene.off('click', this.#onClick));

    // pointermove: hover 和 marquee 都需要，统一绑定
    if (this.#opts.enableHover || this.#opts.enableMarquee) {
      scene.on('pointermove', this.#onPointerMove);
      this.#cleanups.push(() => scene.off('pointermove', this.#onPointerMove));
    }

    // marquee 专用：pointerdown + window pointerup
    if (this.#opts.enableMarquee) {
      scene.on('pointerdown', this.#onPointerDown);
      this.#cleanups.push(() => scene.off('pointerdown', this.#onPointerDown));

      const { interaction } = this.#app!;
      this.#cleanups.push(bindPointerEnd(interaction, this.name, { pointerId: () => this.#pointerId, end: this.#onPointerUp, cancel: () => this.#endMarquee(true) }));
    }

    // zoom 变化后刷新 overlay（选中节点的 worldBBox 跟随 scene 变换而改变）
    const onZoom = () => {
      if (this.#selected.length > 0 || this.#hovering) {
        this.#updateOverlay();
      }
    };
    this.#app!.bus.on('zoom:change', onZoom);
    this.#cleanups.push(() => this.#app?.bus.off('zoom:change', onZoom));
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 事件回调
  // ════════════════════════════════════════════════════════════

  #onClick = (e: SimulatedEvent) => {
    // 框选拖拽后的 click → 跳过
    if (this.#skipNextClick) {
      this.#skipNextClick = false;
      return;
    }

    // 其他插件交互进行中 → 跳过
    if (this.#isOtherPluginBusy()) return;

    const hit = this.#resolve(e.target);

    if (!hit) {
      this.clearSelection();
      return;
    }

    const multi = this.#opts.enableMultiSelect && ((e.nativeEvent as PointerEvent).shiftKey || (e.nativeEvent as PointerEvent).metaKey);

    if (multi) {
      const idx = this.#selected.indexOf(hit);
      const added: Graphics[] = [];
      const removed: Graphics[] = [];
      if (idx >= 0) {
        this.#selected.splice(idx, 1);
        removed.push(hit);
      } else {
        this.#selected.push(hit);
        added.push(hit);
      }
      this.#syncState();
      this.#updateOverlay();
      this.#emitSelectionChange(added, removed);
    } else {
      if (this.#selected.length === 1 && this.#selected[0] === hit) return;
      const removed = this.#selected.filter((t) => t !== hit);
      this.#selected = [hit];
      this.#syncState();
      this.#updateOverlay();
      this.#emitSelectionChange([hit], removed);
    }
  };

  #onPointerMove = (e: SimulatedEvent) => {
    if (!matchesPointer(this.#pointerId, e.nativeEvent)) return;
    // 其他插件交互进行中 → 跳过
    if (this.#isOtherPluginBusy()) {
      if (this.#dragStartOffset) this.#endMarquee(true);
      return;
    }

    // ── 框选拖拽中 ──
    if (this.#isDragging && this.#dragStartOffset) {
      this.#lastDragOffset = [e.offsetX, e.offsetY];
      this.#updateMarquee(e.offsetX, e.offsetY);
      return;
    }

    // 已 pointerdown 但未达拖拽阈值 → 检测是否开始拖拽
    if (this.#dragStartOffset) {
      const dx = e.offsetX - this.#dragStartOffset[0];
      const dy = e.offsetY - this.#dragStartOffset[1];
      if (Math.abs(dx) > DRAG_THRESHOLD || Math.abs(dy) > DRAG_THRESHOLD) {
        const { interaction } = this.#app!;
        if (!interaction.acquire('pointer-exclusive', this.name)) return;
        this.#isDragging = true;
        this.#lastDragOffset = [e.offsetX, e.offsetY];
        this.#marqueeNode!.setDisplay(true);
        this.#app!.setCursor('crosshair');
        this.#updateMarquee(e.offsetX, e.offsetY);
      }
      return;
    }

    // ── 悬停高亮 ──
    if (!this.#opts.enableHover || (e.nativeEvent as PointerEvent)?.pointerType === 'touch') return;

    const hit = this.#resolve(e.target);
    if (hit === this.#hovering) return;

    const previous = this.#hovering;
    this.#hovering = hit;

    // 光标样式：悬停到可选节点时显示 pointer
    if (hit) {
      this.#app!.setCursor('pointer');
    } else {
      this.#app!.resetCursor();
    }

    this.#app!.setState('selection:hovering', hit);
    this.#updateHoverOverlay();
    this.#app!.bus.emit('selection:hover-change', {
      current: hit,
      previous,
    } satisfies HoverChangeEvent);
  };

  #onPointerDown = (e: SimulatedEvent) => {
    // 其他插件交互进行中 → 跳过框选
    if (isSecondaryTouch(e.nativeEvent) || this.#dragStartOffset || this.#isOtherPluginBusy()) return;
    this.#skipNextClick = false;

    // 仅空白区域开始框选
    const hit = this.#resolve(e.target);
    if (hit) return;

    this.#pointerId = (e.nativeEvent as PointerEvent).pointerId;
    this.#dragStartOffset = [e.offsetX, e.offsetY];
    this.#isDragging = false;
  };

  #onPointerUp = () => {
    if (!this.#dragStartOffset) return;
    const start = this.#dragStartOffset;
    const end = this.#lastDragOffset;
    this.#endMarquee(true);
    if (end && !this.#isOtherPluginBusy()) {
      this.#skipNextClick = true;
      this.#finishMarquee(start, end);
    }
  };

  /** 先释放交互状态，再结算正常松手的选区。中断时不改动既有选区。 */
  #endMarquee(redraw = false) {
    const active = this.#isDragging;
    this.#isDragging = false;
    this.#pointerId = undefined;
    this.#dragStartOffset = null;
    this.#lastDragOffset = null;
    this.#skipNextClick = false;
    if (!active) return;
    this.#marqueeNode?.setDisplay(false);
    this.#app?.resetCursor();
    this.#app?.interaction.release('pointer-exclusive', this.name);
    if (redraw) this.#app?.requestRender();
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 框选（marquee）
  // ════════════════════════════════════════════════════════════

  #updateMarquee(currentX: number, currentY: number) {
    const [sx, sy] = this.#dragStartOffset!;

    // 画布像素坐标直接使用（和 worldBBox 同一坐标系）
    const lx = Math.min(sx, currentX);
    const ly = Math.min(sy, currentY);
    const lw = Math.abs(currentX - sx);
    const lh = Math.abs(currentY - sy);

    const node = this.#marqueeNode!;
    // 包围盒与路径都只认 shape.needUpdate，from() 已置上；不必再 setDirty
    node.shape.from(lx, ly, lw, lh);
    this.#app!.requestRender();
  }

  #finishMarquee([sx, sy]: Point, [ex, ey]: Point) {
    const mx = Math.min(sx, ex);
    const my = Math.min(sy, ey);
    const mw = Math.abs(ex - sx);
    const mh = Math.abs(ey - sy);
    const marqueeBBox = BoundingBox.fromRect(mx, my, mw, mh);

    // ── 收集相交的节点 ──
    const defaultLayer = this.#app!.getLayer('default');
    if (!defaultLayer) return;

    const hits: Graphics[] = [];
    const seen = new Set<Graphics>();

    defaultLayer.traverse((child: Graphics) => {
      if (child.type !== 3 || !child.renderable() || !child.pointerEvents) return;
      const worldBB = (child as Node).getWorldBBox();
      if (!worldBB || worldBB.empty) return;
      if (!marqueeBBox.intersects(worldBB)) return;

      const resolved = this.#resolveGraphics(child);
      if (!resolved || seen.has(resolved)) return;
      seen.add(resolved);
      hits.push(resolved);
    });

    const added = hits.filter((t) => !this.#selected.includes(t));
    const removed = this.#selected.filter((t) => !hits.includes(t));
    this.#selected = hits;
    this.#syncState();
    this.#updateOverlay();
    if (added.length || removed.length) {
      this.#emitSelectionChange(added, removed);
    }
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 覆盖层 overlay 更新
  // ════════════════════════════════════════════════════════════

  /**
   * 重建选中框和悬停框的 overlay 节点。
   *
   * 坐标策略：
   * - getWorldBBox() 返回的是 worldMatrix 变换后的 AABB（画布像素坐标）。
   * - selection Layer 设置了 independentTransform = true，其 worldMatrix 不继承
   *   Scene 的变换，因此 overlay rect 的 shape 坐标就是最终屏幕坐标，不会被
   *   scene 的 zoom/pan 再次叠加。
   * - 当 zoom 变化时，target 的 worldBBox 随之改变，需通过 zoom:change 事件
   *   触发 #updateOverlay() 来同步。
   */
  #updateOverlay() {
    this.#updateSelectionOverlay();
    this.#updateHoverOverlay();
    this.#app!.requestRender();
  }

  #updateSelectionOverlay() {
    const style = this.#opts.selectionStyle;
    const entries: OverlayEntry[] = [];
    for (const target of this.#selected) {
      // 自定义 overlay → 优先使用（调用方造的节点，不进池）
      const custom = this.#opts.renderOverlay?.(target, 'selection');
      if (custom) {
        this.#inheritTargetTransform(custom, target);
        entries.push({ custom });
        continue;
      }

      // 默认矩形 overlay
      const bbox = getWorldBBox(target);
      if (!bbox || bbox.empty) continue;

      const p = style.padding;
      entries.push({ x: bbox.x - p, y: bbox.y - p, width: bbox.width + p * 2, height: bbox.height + p * 2 });
    }
    this.#syncOverlayGroup(this.#boxGroup!, this.#boxPool, style, entries);
  }

  #updateHoverOverlay() {
    const style = this.#opts.hoverStyle;
    const entries: OverlayEntry[] = [];
    if (this.#hovering && !this.#selected.includes(this.#hovering)) {
      // 自定义 overlay → 优先使用（调用方造的节点，不进池）
      const custom = this.#opts.renderOverlay?.(this.#hovering, 'hover');
      if (custom) {
        this.#inheritTargetTransform(custom, this.#hovering);
        entries.push({ custom });
      } else {
        const bbox = getWorldBBox(this.#hovering);
        if (bbox && !bbox.empty) {
          const p = style.padding;
          entries.push({ x: bbox.x - p, y: bbox.y - p, width: bbox.width + p * 2, height: bbox.height + p * 2 });
        }
      }
    }
    this.#syncOverlayGroup(this.#hoverGroup!, this.#hoverPool, style, entries);

    this.#app!.requestRender();
  }

  /**
   * 把这一帧的 overlay 同步进组。
   *
   * 默认矩形从池里取（建一次、之后复用），多出来的 `setDisplay(false)` 而不摘层；
   * 自定义 overlay 不池化——节点是 `renderOverlay` 的调用方造的，只负责按需挂/摘。
   * 两条路都不再 `removeChildren()` 建了又拆：拖动时这里每帧都会跑。
   */
  #syncOverlayGroup(group: Group, pool: Node[], style: OverlayStyle, entries: readonly OverlayEntry[]) {
    const customs: Graphics[] = [];
    let used = 0;
    for (const entry of entries) {
      if ('custom' in entry) {
        if (entry.custom.parent !== group) group.add(entry.custom);
        customs.push(entry.custom);
        continue;
      }
      let rect = pool[used];
      if (!rect) {
        rect = this.#createOverlayRect(style);
        group.add(rect);
        pool.push(rect);
      }
      used += 1;
      rect.setDisplay(true);
      rect.shape.from(entry.x, entry.y, entry.width, entry.height);
    }
    for (let i = used; i < pool.length; i += 1) pool[i].setDisplay(false);
    // 自定义节点本次没用到就摘掉；池里的矩形永远留在组里
    for (const child of [...group.children]) {
      if ((pool as Graphics[]).includes(child)) continue;
      if (!customs.includes(child)) group.remove(child);
    }
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 工具方法
  // ════════════════════════════════════════════════════════════

  /**
   * 将 target 的 worldMatrix 复制到自定义 overlay 节点上。
   *
   * 自定义 overlay（如 edge 路径高亮）的 shape 数据使用场景局部坐标，
   * 需要 target 的完整 worldMatrix（含 scene 缩放/平移）来正确变换到屏幕空间。
   * 由于 selection layer 设置了 independentTransform，overlay 的 parent chain
   * worldMatrix 为 identity，因此 overlay.matrix = target.worldMatrix 即可使
   * overlay.worldMatrix = target.worldMatrix。
   */
  #inheritTargetTransform(overlay: Graphics, target: Graphics) {
    const m = target.worldMatrix;
    const om = overlay.matrix;
    om[0] = m[0];
    om[1] = m[1];
    om[2] = m[2];
    om[3] = m[3];
    om[4] = m[4];
    om[5] = m[5];
    // 复用同一个覆盖节点时也要通知图层重绘，并由引擎更新矩阵版本与裁剪范围。
    overlay.needUpdate = false;
    overlay.worldMatrixNeedUpdate = true;
  }

  /**
   * 检测其他交互插件是否正忙。
   *
   * 通过 InteractionManager 的通道锁机制判断：当 pointer-exclusive 通道
   * 被其他插件（drag / connect）持有时，selection 应退让。
   * 同时保留旧版 state 软感知作为 fallback，兼容未适配 InteractionManager 的第三方插件。
   */
  #isOtherPluginBusy(): boolean {
    if (!this.#app) return false;

    // 优先通过 InteractionManager 通道锁判断
    if (this.#app.interaction.isLockedByOther('pointer-exclusive', 'selection')) return true;

    // fallback: 旧版 state 软感知（兼容未适配的第三方插件）
    return this.#readState<boolean>('connect:connecting') || this.#readState<boolean>('drag:dragging');
  }

  /**
   * 安全读取 state，未注册时返回 false。
   */
  #readState<T>(key: string): boolean {
    try {
      return this.#app!.getState<T>(key) === true;
    } catch {
      return false;
    }
  }

  /** 通过 hitDelegate + filter 解析真正的选中目标 */
  #resolve(target: Graphics): Graphics | null {
    if (target === this.#app!.scene) return null;
    return this.#resolveGraphics(target);
  }

  #resolveGraphics(target: Graphics): Graphics | null {
    const resolved = this.#opts.hitDelegate ? this.#opts.hitDelegate(target) : target;
    if (!resolved) return null;
    if (this.#opts.filter && !this.#opts.filter(resolved)) return null;

    // 通过 InteractionManager 查询 selectable trait
    const traits = this.#app!.interaction.queryTraits(resolved);
    if (traits.selectable === false) return null;

    return resolved;
  }

  #applyFilter(targets: Graphics[]): Graphics[] {
    if (!this.#opts.filter) return targets;
    return targets.filter((t) => this.#opts.filter!(t));
  }

  #syncState() {
    this.#app!.setState('selection:selected', [...this.#selected]);
  }

  #emitSelectionChange(added: Graphics[], removed: Graphics[]) {
    this.#app!.bus.emit('selection:change', {
      selected: [...this.#selected],
      added,
      removed,
    } satisfies SelectionChangeEvent);
  }

  #createGroup(name: string): Group {
    const g = new Group();
    g.setName(name);
    return g;
  }

  /** 创建带虚线样式的覆盖矩形节点 */
  #createOverlayRect(style: { fill?: string; stroke?: string; strokeWidth?: number; strokeDasharray?: string }): Node {
    return Node.create('rect', {
      fill: style.fill ?? 'transparent',
      stroke: style.stroke ?? '#1890ff',
      strokeWidth: style.strokeWidth ?? 1,
      strokeDasharray: style.strokeDasharray ?? '',
    });
  }
}

// ── 工厂函数 ──────────────────────────────────────────────

export function selectionPlugin(options?: SelectionPluginOptions): SelectionPlugin {
  return new SelectionPlugin(options);
}
