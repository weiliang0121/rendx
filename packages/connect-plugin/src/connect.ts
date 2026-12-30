import { uid8 } from '@weiliang0121/rendx-core';
import { Node as EngineNode, bindPointerEnd, isSecondaryTouch, matchesPointer } from '@weiliang0121/rendx-engine';

import type { App, Plugin, Graphics, SimulatedEvent, Layer } from '@weiliang0121/rendx-engine';
import type { Point } from '@weiliang0121/rendx-core';
import type { Element as GraphElement, GraphQuery } from '@weiliang0121/rendx-graph-plugin';
import type { ConnectPluginOptions, ConnectStartEvent, ConnectMoveEvent, ConnectCompleteEvent, ConnectCancelEvent, ConnectionRecord } from './types';

// ── 默认值 ───────────────────────────────────────────────

const DEFAULT_SNAP_RADIUS = 20;
const DEFAULT_CURSOR = 'crosshair';
const DEFAULT_PREVIEW_STROKE = '#1890ff';
const DEFAULT_PREVIEW_STROKE_WIDTH = 2;
const DEFAULT_PREVIEW_DASH = [6, 4];
const DEFAULT_LINE_STROKE = '#999';
const DEFAULT_LINE_STROKE_WIDTH = 2;

interface EndpointRef {
  elementId: string;
  portKey?: string;
  ordinal?: number;
}

interface SavedConnection {
  id: string;
  source: EndpointRef;
  target: EndpointRef;
}

// 同一个元素重建后，端口对象和 uid 都会变化。优先显式标识；匿名端口按
// 相同数据（例如 role、side）中的出现顺序区分，不依赖背景等非端口节点。
function portKey(port: Graphics): string {
  if (port.name) return 'name:' + port.name;
  const { id } = port.data;
  if (typeof id === 'string' || typeof id === 'number') return 'id:' + JSON.stringify(id);
  const keys = Object.keys(port.data).filter((key) => ['string', 'number', 'boolean'].includes(typeof port.data[key]));
  return JSON.stringify(keys.sort().map((key) => [key, port.data[key]]));
}

type ConnectGraph = GraphQuery & { add(type: string, data: Record<string, unknown>): void };

function matchingPorts(element: GraphElement, key: string): Graphics[] {
  const resolver = element.traits.connectable;
  return typeof resolver === 'function' ? resolver(element.group).filter((port) => portKey(port) === key) : [];
}

function resolveEndpoint(graph: GraphQuery, ref: EndpointRef): Graphics | undefined {
  const element = graph.get(ref.elementId);
  if (!element) return;
  return ref.portKey === undefined ? element.group : matchingPorts(element, ref.portKey)[ref.ordinal ?? 0];
}

// ── 状态枚举 ─────────────────────────────────────────────

const enum ConnectState {
  Idle,
  Connecting,
}

// ── 内部完整配置 ─────────────────────────────────────────

interface ResolvedOptions {
  canConnect: ((source: Graphics, target: Graphics) => boolean) | null;
  allowSelfLoop: boolean;
  anchor: ((target: Graphics) => Point) | null;
  edgeType: string | null;
  edgeFactory: ((source: Graphics, target: Graphics) => Record<string, unknown>) | null;
  lineStroke: string;
  lineStrokeWidth: number;
  previewStroke: string;
  previewStrokeWidth: number;
  previewDash: number[];
  previewPath: ((source: Point, target: Point) => string) | null;
  snapRadius: number;
  cursor: string;
}

// ════════════════════════════════════════════════════════════
//  ConnectPlugin
// ════════════════════════════════════════════════════════════

export class ConnectPlugin implements Plugin {
  readonly name = 'connect';

  readonly state = [
    { key: 'connect:connecting', description: '是否正在连接', initial: false },
    { key: 'connect:source', description: '连接起点 Graphics', initial: null as Graphics | null },
  ];

  readonly layers = [{ name: 'selection', zIndex: 10 }];

  // ── 私有字段 ──

  #app: App | null = null;
  #opts: ResolvedOptions;

  /** 状态机 */
  #state: ConnectState = ConnectState.Idle;
  #pointerId: number | undefined;

  /** 连接起点 */
  #source: Graphics | null = null;

  /** 起点世界坐标 */
  #sourceAnchor: Point = [0, 0];

  /** 当前吸附的目标 */
  #snapTarget: Graphics | null = null;

  /** 当前 hover 的可连接端口（用于 idle cursor 反馈） */
  #hoveringPort: Graphics | null = null;

  /** 预览线 Node */
  #previewLine: EngineNode | null = null;

  /** overlay 层（与 selection-plugin 共享的交互层） */
  #overlayLayer: Layer | null = null;

  /** 普通连线模式下维护的连接列表 */
  #connections = new Map<string, { record: ConnectionRecord; refs: SavedConnection }>();
  #restoring: SavedConnection[] = [];

  /** 清理回调 */
  #cleanups: (() => void)[] = [];

  // ──────────────────────────────────────────────────────────

  constructor(options: ConnectPluginOptions = {}) {
    this.#opts = {
      canConnect: options.canConnect ?? null,
      allowSelfLoop: options.allowSelfLoop ?? false,
      anchor: options.anchor ?? null,
      edgeType: options.edgeType ?? null,
      edgeFactory: options.edgeFactory ?? null,
      lineStroke: options.lineStyle?.stroke ?? DEFAULT_LINE_STROKE,
      lineStrokeWidth: options.lineStyle?.strokeWidth ?? DEFAULT_LINE_STROKE_WIDTH,
      previewStroke: options.previewStroke ?? DEFAULT_PREVIEW_STROKE,
      previewStrokeWidth: options.previewStrokeWidth ?? DEFAULT_PREVIEW_STROKE_WIDTH,
      previewDash: options.previewDash ?? DEFAULT_PREVIEW_DASH,
      previewPath: options.previewPath ?? null,
      snapRadius: options.snapRadius ?? DEFAULT_SNAP_RADIUS,
      cursor: options.cursor ?? DEFAULT_CURSOR,
    };
  }

  // ════════════════════════════════════════════════════════════
  //  Plugin lifecycle
  // ════════════════════════════════════════════════════════════

  install(app: App) {
    this.#app = app;

    // 优先级高于拖拽和框选，仍可能被图表刷选等手势抢占。
    app.interaction.register('connect', {
      channels: ['pointer-exclusive'],
      priority: 15,
    });

    // 获取交互层（与 selection-plugin 共享 'selection' 层）
    this.#overlayLayer = app.getLayer('selection')!;
    this.#overlayLayer.setPointerEvents(false);
    this.#overlayLayer.culling = false;
    // 预览线用的是元素的 worldBBox（已含 scene 的缩放平移），也就是屏幕像素坐标，
    // 而独立变换层不乘 scene.worldMatrix。单独装 connect（没装 selection-plugin）时
    // 这个标记没人设，场景一旦缩放/平移预览线就会偏——所以自己负责置上。
    this.#overlayLayer.independentTransform = true;

    // 创建预览线（默认隐藏，永久驻留在 overlay 层中）
    this.#createPreviewLine();

    this.#bindEvents();
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  resize(_w: number, _h: number) {
    // 无需处理
  }

  serialize(): Record<string, unknown> {
    // 保留旧格式的 uid 供调用方读取，恢复只使用跨实例稳定的元素和端口标识。
    const connections = [];
    for (const { record, refs } of this.#connections.values()) {
      connections.push({ id: refs.id, sourceUid: record.source.uid, targetUid: record.target.uid, source: { ...refs.source }, target: { ...refs.target } });
    }
    return { connections };
  }

  beforeRestore() {
    this.cancel();
    if (this.#hoveringPort) this.#app?.resetCursor();
    this.#hoveringPort = null;
    this.#connections.clear();
    this.#restoring = [];
  }

  deserialize(data: Record<string, unknown>) {
    this.#restoring = Array.isArray(data.connections) ? data.connections : [];
  }

  afterRestore() {
    // graph 可能在 connect 之后安装，要等所有插件恢复完才能取得新端点。
    const saved = this.#restoring;
    this.#restoring = [];
    const graph = this.#getGraph();
    const layer = this.#app?.getLayer('default');
    if (!graph || !layer) return;
    for (const refs of saved) {
      // 旧快照没有端点标识和线名，保留原有静态线，不按图形顺序猜测绑定。
      if (!refs?.source || !refs.target) continue;
      const line = layer.find('__connect_' + refs.id);
      if (!(line instanceof EngineNode) || line.shapeType !== 'line') continue;
      const source = resolveEndpoint(graph, refs.source);
      const target = resolveEndpoint(graph, refs.target);
      if (!source || !target) continue;
      const record = { id: refs.id, line, source, target };
      this.#connections.set(record.id, { record, refs: { id: record.id, source: { ...refs.source }, target: { ...refs.target } } });
    }
  }

  dispose() {
    for (const fn of this.#cleanups) fn();
    this.#cleanups = [];
    this.cancel();

    // 清理普通连线模式的连接线
    for (const { record: conn } of this.#connections.values()) {
      if (conn.line.parent) {
        conn.line.parent.remove(conn.line);
      }
    }
    this.#connections.clear();

    // 清理预览线（从 overlay 层移除）
    if (this.#previewLine) {
      this.#overlayLayer?.remove(this.#previewLine);
    }
    this.#previewLine = null;

    this.#app?.interaction.unregister('connect');
    if (this.#hoveringPort && !this.#app?.interaction.isLocked('pointer-exclusive')) this.#app?.resetCursor();
    this.#hoveringPort = null;
    this.#reset();
    this.#app = null;
  }

  /**
   * `app.clear()` 之后调用：所有层的内容都被清空了。
   *
   * 普通连线模式的连接线挂在场景层上，线和端点都已离场，
   * 记录一起丢掉；预览线的节点同样离层，字段置空，下次绘制时由
   * `#ensurePreviewLine()` 重建。
   */
  clear() {
    if (this.#state === ConnectState.Connecting) this.#cancelConnect();
    for (const { record: conn } of this.#connections.values()) {
      if (conn.line.parent) conn.line.parent.remove(conn.line);
    }
    this.#connections.clear();
    this.#previewLine = null;
    this.#hoveringPort = null;
    this.#reset();
    this.#app?.resetCursor();
    this.#app?.requestRender();
  }

  // ════════════════════════════════════════════════════════════
  //  Public API
  // ════════════════════════════════════════════════════════════

  /** 当前是否正在连接 */
  isConnecting(): boolean {
    return this.#state === ConnectState.Connecting;
  }

  /** 获取当前连接起点 */
  getSource(): Graphics | null {
    return this.#source;
  }

  /** 编程式取消当前连接 */
  cancel(): void {
    if (this.#state === ConnectState.Connecting) {
      this.#cancelConnect();
    }
  }

  /** 获取普通连线模式下的所有连接记录（只读） */
  getConnections(): readonly ConnectionRecord[] {
    return Array.from(this.#connections.values(), (entry) => entry.record);
  }

  /** 移除普通连线模式下的连接 */
  removeConnection(id: string): boolean {
    const conn = this.#connections.get(id)?.record;
    if (!conn) return false;

    if (conn.line.parent) {
      conn.line.parent.remove(conn.line);
    }
    this.#connections.delete(id);
    this.#app?.requestRender();
    return true;
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 预览线
  // ════════════════════════════════════════════════════════════

  #createPreviewLine() {
    this.#previewLine = EngineNode.create('path', {
      stroke: this.#opts.previewStroke,
      strokeWidth: this.#opts.previewStrokeWidth,
      strokeDasharray: this.#opts.previewDash,
      fill: 'none',
    });
    // 默认隐藏，永久挂载到 overlay 层
    this.#previewLine.setDisplay(false);
    this.#previewLine.setName('connect-preview-line');
    this.#overlayLayer!.add(this.#previewLine);
  }

  /**
   * 拿一条挂在 overlay 层上的预览线，必要时重建。
   *
   * 预览线是常驻节点，但层里的内容会被别人清掉——`app.clear()` 清空所有层，
   * 或别的插件在这一层上重建自己的节点。节点一旦离层，后面只改 shape / display
   * 是画不出来的（也不报错），所以每次要显示时先确认它还在层上。
   */
  #ensurePreviewLine(): EngineNode | null {
    const layer = this.#overlayLayer ?? this.#app?.getLayer('selection') ?? null;
    if (!layer) return null;
    this.#overlayLayer = layer;
    if (!this.#previewLine) {
      this.#createPreviewLine();
      return this.#previewLine;
    }
    if (this.#previewLine.parent !== layer) layer.add(this.#previewLine);
    return this.#previewLine;
  }

  #showPreview(x1: number, y1: number, x2: number, y2: number) {
    const line = this.#ensurePreviewLine();
    if (!line) return;

    const source: Point = [x1, y1];
    const target: Point = [x2, y2];
    const pathData = this.#opts.previewPath ? this.#opts.previewPath(source, target) : `M${x1} ${y1}L${x2} ${y2}`;

    line.shape.from(pathData);
    line.setDisplay(true);
  }

  #hidePreview() {
    if (!this.#previewLine) return;
    this.#previewLine.setDisplay(false);
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 事件绑定
  // ════════════════════════════════════════════════════════════

  #bindEvents() {
    const { scene, interaction } = this.#app!;
    this.#cleanups.push(bindPointerEnd(interaction, this.name, { pointerId: () => this.#pointerId, end: this.#onPointerUp, cancel: () => this.cancel() }));

    scene.on('pointerdown', this.#onPointerDown);
    this.#cleanups.push(() => scene.off('pointerdown', this.#onPointerDown));

    scene.on('pointermove', this.#onPointerMove);
    this.#cleanups.push(() => scene.off('pointermove', this.#onPointerMove));

    window.addEventListener('keydown', this.#onKeyDown);
    this.#cleanups.push(() => window.removeEventListener('keydown', this.#onKeyDown));
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 事件回调
  // ════════════════════════════════════════════════════════════

  #onPointerDown = (e: SimulatedEvent) => {
    if (this.#state !== ConnectState.Idle || isSecondaryTouch(e.nativeEvent)) return;

    // 通道锁检查：pointer-exclusive 被其他插件占用时跳过
    if (this.#app!.interaction.isLockedByOther('pointer-exclusive', 'connect')) return;

    // 解析连接起点
    const source = this.#resolveConnectable(e.target);
    if (!source) return;

    // acquired 通知期间也可能被更高优先级的插件同步抢占。
    const { interaction } = this.#app!;
    if (!interaction.acquire('pointer-exclusive', this.name)) return;

    // 开始连接
    this.#pointerId = (e.nativeEvent as PointerEvent).pointerId;
    this.#source = source;
    this.#sourceAnchor = this.#getAnchor(source);
    this.#state = ConnectState.Connecting;
    this.#hoveringPort = null; // 清除 idle hover 状态

    this.#app!.setCursor(this.#opts.cursor);
    this.#app!.setState('connect:connecting', true);
    this.#app!.setState('connect:source', source);

    // 显示预览线（起点 = 终点，后续 pointermove 更新）
    // offsetX/offsetY = 画布像素坐标，与 #getAnchor()、selection 层坐标系一致
    this.#showPreview(this.#sourceAnchor[0], this.#sourceAnchor[1], e.offsetX, e.offsetY);
    this.#app!.requestRender();

    this.#app!.bus.emit('connect:start', {
      source,
      origin: [e.worldX, e.worldY],
    } satisfies ConnectStartEvent);
  };

  #onPointerMove = (e: SimulatedEvent) => {
    if (!matchesPointer(this.#pointerId, e.nativeEvent)) return;
    if (this.#state !== ConnectState.Connecting) {
      if ((e.nativeEvent as PointerEvent)?.pointerType === 'touch') return;
      if (this.#app!.interaction.isLockedByOther('pointer-exclusive', this.name)) return;
      // ── Idle 状态：hover 到可连接端口时显示 crosshair ──
      const connectable = this.#resolveConnectable(e.target);
      if (connectable) {
        if (!this.#hoveringPort) {
          this.#hoveringPort = connectable;
          this.#app!.setCursor(this.#opts.cursor);
        }
      } else if (this.#hoveringPort) {
        this.#hoveringPort = null;
        this.#app!.resetCursor();
      }
      return;
    }

    // offsetX/offsetY = 画布像素坐标，与 #getAnchor()、selection 层坐标系一致
    const px = e.offsetX;
    const py = e.offsetY;

    // 扫描吸附目标
    const prevSnap = this.#snapTarget;
    const snapTarget = this.#findSnapTarget(px, py);
    if (this.#state !== ConnectState.Connecting) return;
    this.#snapTarget = snapTarget;

    // 吸附目标变化 → 更新光标
    if (this.#snapTarget !== prevSnap) {
      this.#app!.setCursor(this.#snapTarget ? 'cell' : this.#opts.cursor);
    }

    // 更新预览线终点
    let endX = px;
    let endY = py;
    if (this.#snapTarget) {
      const anchor = this.#getAnchor(this.#snapTarget);
      endX = anchor[0];
      endY = anchor[1];
    }

    this.#showPreview(this.#sourceAnchor[0], this.#sourceAnchor[1], endX, endY);
    this.#app!.requestRender();

    this.#app!.bus.emit('connect:move', {
      source: this.#source!,
      cursor: [e.worldX, e.worldY],
      snapTarget: this.#snapTarget,
    } satisfies ConnectMoveEvent);
  };

  #onPointerUp = () => {
    if (this.#state !== ConnectState.Connecting) return;

    if (this.#snapTarget) {
      this.#completeConnect(this.#snapTarget);
    } else {
      this.#cancelConnect();
    }
  };

  #onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.#state === ConnectState.Connecting) {
      this.#cancelConnect();
    }
  };

  // ════════════════════════════════════════════════════════════
  //  Internal — 连接操作
  // ════════════════════════════════════════════════════════════

  /**
   * 完成连接：委托 graph 或自行创建 line
   */
  #completeConnect(target: Graphics) {
    const source = this.#source!;

    this.#hidePreview();

    let created: boolean;
    try {
      created = !this.#hasDuplicateEdge(source, target) && this.#createEdge(source, target);
    } catch (error) {
      // 让历史监听器丢弃暂存步骤，即使取消监听器也失败，仍报告建边时的原始异常。
      try {
        this.cancel();
      } catch {
        // 手势状态和交互锁已在派发取消事件前清理。
      }
      throw error;
    }
    if (!created) {
      this.cancel();
      return;
    }

    // 建边通知可能同步取消手势或卸载插件。
    if (this.#source !== source) return;
    const app = this.#app!;
    this.#cleanupState();
    app.bus.emit('connect:complete', { source, target } satisfies ConnectCompleteEvent);
  }

  /**
   * 取消连接
   */
  #cancelConnect() {
    this.#hidePreview();

    const app = this.#app!;
    const source = this.#source!;
    this.#cleanupState();
    app.bus.emit('connect:cancel', { source } satisfies ConnectCancelEvent);
  }

  /**
   * 连接结束后的状态清理
   */
  #cleanupState() {
    this.#app!.resetCursor();
    this.#app!.setState('connect:connecting', false);
    this.#app!.setState('connect:source', null);
    this.#app!.requestRender();
    this.#reset();
    this.#app!.interaction.release('pointer-exclusive', 'connect');
  }

  /**
   * 复位内部状态
   */
  #reset() {
    this.#state = ConnectState.Idle;
    this.#pointerId = undefined;
    this.#source = null;
    this.#sourceAnchor = [0, 0];
    this.#snapTarget = null;
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 边的创建（两种路径）
  // ════════════════════════════════════════════════════════════

  /**
   * 创建边。优先走 graph-plugin，否则自行创建 line。
   */
  #createEdge(source: Graphics, target: Graphics) {
    const graph = this.#getGraph();

    if (graph && this.#opts.edgeType) {
      // ── Graph 模式 ──
      const edgeData = this.#buildEdgeData(source, target);
      graph.add(this.#opts.edgeType, edgeData);
      this.#app!.requestRender();
      return true;
    }

    // ── 普通连线模式 ── 自行创建 line Node
    return this.#createEngineLine(source, target);
  }

  /**
   * Graph 模式：构建 edge data
   */
  #buildEdgeData(source: Graphics, target: Graphics): Record<string, unknown> {
    // 用户自定义工厂优先
    if (this.#opts.edgeFactory) {
      return this.#opts.edgeFactory(source, target);
    }

    // 默认工厂：自动溯源 element ID
    const sourceId = this.#resolveElement(source)?.id;
    const targetId = this.#resolveElement(target)?.id;

    const data: Record<string, unknown> = {
      id: `edge-${uid8()}`,
      source: sourceId ?? source.uid,
      target: targetId ?? target.uid,
    };

    // 如果端口 Graphics 上有 data，自动带上为 sourcePort / targetPort
    if (source.data && Object.keys(source.data).length > 0) {
      data.sourcePort = { ...source.data };
    }
    if (target.data && Object.keys(target.data).length > 0) {
      data.targetPort = { ...target.data };
    }

    return data;
  }

  #endpointRef(endpoint: Graphics): EndpointRef | undefined {
    const element = this.#resolveElement(endpoint);
    if (!element) return;
    if (element.group === endpoint) return { elementId: element.id };
    const key = portKey(endpoint);
    const ordinal = matchingPorts(element, key).indexOf(endpoint);
    if (ordinal >= 0) return { elementId: element.id, portKey: key, ordinal };
  }

  /** 预览用画布像素，实际的线随父节点变换，写入几何前要换回父节点坐标。 */
  #setLineGeometry(line: EngineNode, parent: Graphics, source: Graphics, target: Graphics): boolean {
    const start = parent.worldToLocal(this.#getAnchor(source));
    const end = parent.worldToLocal(this.#getAnchor(target));
    if (!start || !end) return false;
    line.shape.from(start[0], start[1], end[0], end[1]);
    return true;
  }

  #createEngineLine(source: Graphics, target: Graphics) {
    const parent = this.#app!.getLayer('default');
    const from = this.#endpointRef(source);
    const to = this.#endpointRef(target);
    if (!parent || !from || !to) return false;

    const line = EngineNode.create('line', {
      stroke: this.#opts.lineStroke,
      strokeWidth: this.#opts.lineStrokeWidth,
    });
    if (!this.#setLineGeometry(line, parent, source, target)) return false;

    const id = `conn-${uid8()}`;
    line.setName('__connect_' + id);
    parent.add(line);
    this.#connections.set(id, { record: { id, line, source, target }, refs: { id, source: from, target: to } });

    this.#app!.requestRender();
    this.#app!.bus.emit('connect:edge-created', { id, source, target });
    return true;
  }

  /**
   * 同步普通连线模式下的连接线位置。
   * 在端点变换经 render 或 advance 更新后调用，刷新线段并请求重绘。
   */
  syncConnections() {
    if (this.#connections.size === 0) return;

    let dirty = false;
    for (const { record: conn, refs } of this.#connections.values()) {
      if (!conn.line.parent) continue;
      // Graph 非位置更新会重建子节点。只在旧端口已离场时重新解析。
      if (conn.source.root() !== this.#app!.scene || conn.target.root() !== this.#app!.scene) {
        const graph = this.#getGraph();
        if (!graph) continue;
        const source = resolveEndpoint(graph, refs.source);
        const target = resolveEndpoint(graph, refs.target);
        if (!source || !target) continue;
        conn.source = source;
        conn.target = target;
      }
      // 几何改动只靠 from() 的 needUpdate 就会被画到；再 setDirty 只是让整层重排队列
      if (this.#setLineGeometry(conn.line, conn.line.parent, conn.source, conn.target)) dirty = true;
    }

    if (dirty) {
      this.#app?.requestRender();
    }
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 目标解析
  // ════════════════════════════════════════════════════════════

  /**
   * 检查 Graphics 是否是可连接端口。
   *
   * 解析策略：
   * 1. 沿 parent chain 走到 element group（graph.has(name)）。
   * 2. 查询 connectable trait：
   *    - false → 不可连线
   *    - PortResolver 函数 → 调用取端口列表，匹配 target
   *    - true → element group 本身作为连接目标
   */
  #resolveConnectable(target: Graphics): Graphics | null {
    if (target === this.#app!.scene) return null;

    const elementGroup = this.#resolveElement(target)?.group;
    if (!elementGroup) return null;

    const traits = this.#app!.interaction.queryTraits(elementGroup);
    const connectable = traits.connectable;

    // connectable === false → 不可连线
    if (connectable === false) return null;

    if (typeof connectable === 'function') {
      // PortResolver：调用函数获取端口列表，匹配 target
      const ports = (connectable as (g: Graphics) => Graphics[])(elementGroup);
      return this.#matchPort(target, elementGroup, ports);
    }

    // connectable === true → element group 本身作为连接目标
    return elementGroup;
  }

  /**
   * 在 ports 列表中查找与 target 匹配的端口。
   * target 本身或其祖先（不超过 elementGroup）若在 ports 中则返回。
   */
  #matchPort(target: Graphics, elementGroup: Graphics, ports: Graphics[]): Graphics | null {
    let current: Graphics | null = target;
    while (current && current !== elementGroup.parent) {
      if (ports.includes(current)) return current;
      current = current.parent;
    }
    return null;
  }

  /**
   * 在 snapRadius 内寻找最近的可连接目标
   */
  #findSnapTarget(px: number, py: number): Graphics | null {
    const candidates = this.#collectConnectables();
    const radius = this.#opts.snapRadius;
    const radiusSq = radius * radius;

    let best: Graphics | null = null;
    let bestDistSq = Infinity;

    for (const candidate of candidates) {
      // 跳过起点自身（除非允许自环）
      if (!this.#opts.allowSelfLoop && this.#isSameElement(candidate, this.#source!)) {
        continue;
      }

      // 自定义验证
      if (this.#opts.canConnect && !this.#opts.canConnect(this.#source!, candidate)) {
        continue;
      }

      // px/py 和 anchor 都是画布像素坐标，可直接做距离比较
      const [ax, ay] = this.#getAnchor(candidate);
      const dx = px - ax;
      const dy = py - ay;
      const distSq = dx * dx + dy * dy;

      if (distSq < radiusSq && distSq < bestDistSq) {
        bestDistSq = distSq;
        best = candidate;
      }
    }

    return best;
  }

  /**
   * 收集场景中所有可连接的端口 Graphics。
   *
   * 遍历所有 graph 元素，根据 connectable trait 收集端口：
   * - false → 跳过
   * - PortResolver → 调用函数获取端口
   * - true → element group 本身
   */
  #collectConnectables(): Graphics[] {
    const result: Graphics[] = [];
    const graph = this.#getGraph();
    if (!graph || typeof graph.getAll !== 'function') return result;
    for (const el of graph.getAll()) {
      const connectable = el.traits?.connectable;

      if (connectable === false || connectable === undefined) continue;

      if (typeof connectable === 'function') {
        // PortResolver
        const ports = connectable(el.group);
        for (const port of ports) {
          if (port.renderable()) result.push(port);
        }
      } else if (connectable === true) {
        // element group 本身作为连接目标
        if (el.group.renderable()) result.push(el.group);
      }
    }

    return result;
  }

  /**
   * 判断两个端口是否属于同一个元素。
   * 有 graph-plugin 时按 element ID 比较；否则按 Graphics 引用比较。
   */
  #isSameElement(a: Graphics, b: Graphics): boolean {
    const element = this.#resolveElement(a);
    return element ? element === this.#resolveElement(b) : a === b;
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 坐标与溯源
  // ════════════════════════════════════════════════════════════

  /**
   * 获取 Graphics 的连接锚点（画布像素）。
   */
  #getAnchor(target: Graphics): Point {
    // 用户自定义 anchor
    if (this.#opts.anchor) {
      return this.#opts.anchor(target);
    }

    return this.#defaultAnchor(target);
  }

  /**
   * 默认锚点计算：
   * - Node（type=3）: 取 getWorldBBox() 中心
   * - Group: 遍历子节点合并 worldBBox 取中心
   * - fallback: 取 worldMatrix 的 translation 部分
   */
  #defaultAnchor(target: Graphics): Point {
    // type=3 是 Node，有 getWorldBBox
    if (target.type === 3) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const bbox = (target as any).getWorldBBox();
      if (bbox && !bbox.empty) {
        return [bbox.cx, bbox.cy];
      }
    }

    // Group: 遍历子节点，合并 worldBBox 取中心
    if (target.children.length) {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      let found = false;
      for (const child of target.children) {
        if (child.type !== 3) continue;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const bbox = (child as any).getWorldBBox();
        if (bbox && !bbox.empty) {
          if (bbox.x < minX) minX = bbox.x;
          if (bbox.y < minY) minY = bbox.y;
          if (bbox.right > maxX) maxX = bbox.right;
          if (bbox.bottom > maxY) maxY = bbox.bottom;
          found = true;
        }
      }
      if (found) {
        return [(minX + maxX) / 2, (minY + maxY) / 2];
      }
    }

    // fallback: worldMatrix 的 translation 部分 (e[4], e[5])
    const m = target.worldMatrix;
    return [m[4], m[5]];
  }

  /**
   * 从端口 Graphics 沿 parent chain 向上走，
   * 找到 graph-plugin 认识的 element group（group.name === element.id）。
   */
  #resolveElement(graphics: Graphics): GraphElement | null {
    const graph = this.#getGraph();
    if (!graph) return null;

    let current: Graphics | null = graphics;
    while (current) {
      // 端口的名字也可能恰好是另外一个元素的 ID。
      const element: GraphElement | undefined = current.name ? graph.get(current.name) : undefined;
      if (element?.group === current) return element;
      current = current.parent;
    }
    return null;
  }

  /**
   * 检查 graph-plugin 中是否已存在相同 source→target 的边（防止重复连线）。
   *
   * 当 source/target 是端口级 Graphics（PortResolver 模式）时，
   * 除元素 ID 外还比较两端的端口数据。
   */
  #hasDuplicateEdge(source: Graphics, target: Graphics): boolean {
    const graph = this.#getGraph();
    if (!graph || typeof graph.getEdges !== 'function') return false;

    const sourceId = this.#resolveElement(source)?.id;
    const targetId = this.#resolveElement(target)?.id;
    if (!sourceId || !targetId) return false;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const edges = graph.getEdges() as any[];

    // 「有端口信息」与 #buildEdgeData 用同一条判据：data 是非空对象。
    // Graphics.data 默认是 `{}`，两个默认 `{}` 意味着「都没端口」，不是「端口相同」；
    // 不区分它的话，connectable:true 模式的重复边永远判不出来（`!{}` 恒为假）
    const portOf = (data: Record<string, unknown> | undefined) => (data && Object.keys(data).length > 0 ? data : null);

    return edges.some((e: { data: Record<string, unknown> }) => {
      if (e.data.source !== sourceId || e.data.target !== targetId) return false;

      // 节点 ID 匹配后，检查端口级别是否也匹配
      // sourcePort/targetPort 存在时说明是端口模式，需要进一步比较
      const srcPortData = portOf(source.data);
      const tgtPortData = portOf(target.data);
      const edgeSrcPort = e.data.sourcePort as Record<string, unknown> | undefined;
      const edgeTgtPort = e.data.targetPort as Record<string, unknown> | undefined;

      // 两端都没有端口信息 → connectable: true 模式，节点 ID 匹配即为重复
      if (!srcPortData && !edgeSrcPort && !tgtPortData && !edgeTgtPort) return true;

      // 比较端口：通过 JSON 序列化比较端口 data
      const srcMatch = JSON.stringify(srcPortData ?? null) === JSON.stringify(edgeSrcPort ?? null);
      const tgtMatch = JSON.stringify(tgtPortData ?? null) === JSON.stringify(edgeTgtPort ?? null);
      return srcMatch && tgtMatch;
    });
  }

  // ════════════════════════════════════════════════════════════
  //  Internal — 插件感知
  // ════════════════════════════════════════════════════════════

  /**
   * 获取 graph-plugin 实例（软感知，无则返回 null）
   */
  #getGraph(): ConnectGraph | null {
    const graph = this.#app?.getPlugin('graph') as (Plugin & ConnectGraph) | undefined;
    if (!graph || typeof graph.add !== 'function' || typeof graph.get !== 'function') return null;
    return graph;
  }
}

// ── 工厂函数 ──────────────────────────────────────────────

export function connectPlugin(options?: ConnectPluginOptions): ConnectPlugin {
  return new ConnectPlugin(options);
}
