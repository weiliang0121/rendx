import { Group } from '@weiliang0121/rendx-engine';

import { ElementImpl } from './element';

import type { App, Plugin } from '@weiliang0121/rendx-engine';
import type { Element, AnyElementDef, NodeBase, EdgeBase, GraphQuery, GraphElementTraits } from './types';

interface SavedElement {
  typeName: string;
  data: Record<string, unknown> & (NodeBase | EdgeBase);
  layer: string;
  deps: string[];
}

/** 按可枚举字段复制普通业务数据，兼容响应式代理。函数与类实例仍由宿主管理。 */
function cloneData<T>(value: T, copies: Map<object, unknown>): T {
  if (value === null || typeof value !== 'object') return value;
  const cached = copies.get(value);
  if (cached) return cached as T;
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return value;

  const copy = (Array.isArray(value) ? value.slice() : { ...value }) as typeof value;
  copies.set(value, copy);
  for (const key of Object.keys(copy) as (keyof T)[]) copy[key] = cloneData(copy[key], copies);
  return copy;
}

/**
 * GraphPlugin — 元素生命周期管理器。
 *
 * 核心职责:
 * 1. 注册元素类型定义 (register)
 * 2. 增删查改元素实例 (add / remove / get / update)
 * 3. 自动分层: Node → 'nodes' Group, Edge → 'edges' Group
 * 4. 自动依赖: Edge 的 deps 从 source/target 自动派生
 * 5. 依赖追踪: 被依赖元素更新时自动重绘依赖方
 * 6. Graph 查询: getNodes / getEdges / getEdgesOf
 */
export class GraphPlugin implements Plugin, GraphQuery {
  readonly name = 'graph';

  readonly state = [
    {
      key: 'graph:elements',
      description: 'All element IDs in the graph',
      initial: [] as string[],
    },
  ];

  #app!: App;
  #types = new Map<string, AnyElementDef>();
  #elements = new Map<string, ElementImpl>();

  /** node → 依赖它的元素 id 列表 */
  #dependents = new Map<string, Set<string>>();
  #updates?: Set<string>;

  /** 批量操作标志 */
  #batching = false;
  #batchAdded = false;
  #batchRemoved = false;

  /** 场景分组 */
  #edgesGroup!: Group;
  #nodesGroup!: Group;
  #restoringScene = false;

  get edgesGroup(): Group {
    return this.#edgesGroup;
  }
  get nodesGroup(): Group {
    return this.#nodesGroup;
  }

  // ── Plugin lifecycle ──

  install(app: App): void {
    this.#app = app;

    // 注册到交互管理器（提供元素特征查询）
    app.interaction.register('graph');
    app.interaction.registerTraitProvider('graph', (target) => {
      return this.#resolveTraits(target);
    });

    this.#mountGroups(false);
  }

  dispose(): void {
    // 安装第二个分组失败时也会回滚，只摘掉本实例已经挂上的组。
    this.#edgesGroup?.parent?.remove(this.#edgesGroup);
    this.#nodesGroup?.parent?.remove(this.#nodesGroup);
    this.#disposeElements();
    this.#types.clear();
  }

  #disposeElements(): void {
    for (const el of this.#elements.values()) el.dispose();
    this.#elements.clear();
    this.#dependents.clear();
    this.#edgesGroup?.removeChildren();
    this.#nodesGroup?.removeChildren();
  }

  /** 清空图，保留注册表。app.clear() 已摘掉默认层的所有子节点，需重新挂组。 */
  clear(): void {
    const attached = !!this.#edgesGroup.parent && !!this.#nodesGroup.parent;
    if (this.#elements.size === 0 && attached) return;

    this.#disposeElements();
    this.#mountGroups(false);
    this.#syncState();
    this.#app.bus.emit('graph:removed');
  }

  #mountGroups(restore: boolean): void {
    const layer = this.#app.acquireLayer('default', 0);
    const mount = (name: string, previous?: Group) => {
      // 只接管默认层中的插件分组。保留快照中的位置、变换与可见性，清掉静态子树。
      const saved = restore && layer.find(name);
      if (saved instanceof Group) return saved.removeChildren();
      // 直接调用 graph.clear() 时旧组仍在层上，原位换新。
      let index: number | undefined;
      if (previous?.parent === layer) {
        index = layer.children.indexOf(previous);
        layer.remove(previous);
      }
      const group = new Group().setName(name);
      layer.add(group, index);
      return group;
    };
    this.#edgesGroup = mount('__graph_edges__', this.#edgesGroup);
    this.#nodesGroup = mount('__graph_nodes__', this.#nodesGroup);

    // 单独导入插件数据时保持边在节点下方，完整场景快照则以保存的顺序为准。
    if (restore && !this.#restoringScene) {
      const nodesIndex = layer.children.indexOf(this.#nodesGroup);
      if (layer.children.indexOf(this.#edgesGroup) > nodesIndex) layer.add(this.#edgesGroup, nodesIndex);
    }
  }

  // ── 序列化 / 反序列化 ──

  /** 在其他插件按 id 重绑前先丢弃旧元素。缺少 graph 数据时引擎不会调用 deserialize。 */
  beforeRestore(): void {
    this.#restoringScene = true;
    this.#disposeElements();
    this.#syncState();
  }

  afterRestore(): void {
    if (!this.#edgesGroup.parent || !this.#nodesGroup.parent) this.#mountGroups(true);
    this.#restoringScene = false;
  }

  /** 数据和依赖在快照写入和读出时都复制，类型定义由应用注册。 */
  serialize(): Record<string, unknown> {
    const elements: SavedElement[] = [];
    const copies = new Map<object, unknown>();
    for (const el of this.#elements.values()) {
      elements.push({ typeName: el.typeName, data: cloneData(el.data, copies), layer: el.layer, deps: [...el.deps] });
    }
    return { elements };
  }

  /** 先按类型分组，批量重建时保证边能查到已恢复的端点。 */
  deserialize(data: Record<string, unknown>): void {
    if (!Array.isArray(data.elements)) return;
    const nodes: SavedElement[] = [];
    const edges: SavedElement[] = [];
    const missing = new Set<string>();
    for (const elem of data.elements as SavedElement[]) {
      const def = this.#types.get(elem.typeName);
      if (!def) missing.add(elem.typeName);
      else if (def.role === 'node') nodes.push(elem);
      else edges.push(elem);
    }
    for (const type of missing) {
      console.warn(`[rendx-graph-plugin] Cannot restore elements: type "${type}" not registered`);
    }

    // 也支持独立调用 deserialize()，此时没有 beforeRestore()。
    if (this.#elements.size) this.#disposeElements();
    this.#mountGroups(true);
    this.batch(() => {
      const copies = new Map<object, unknown>();
      for (const elem of [...nodes, ...edges]) {
        this.add(elem.typeName, cloneData(elem.data, copies), { layer: elem.layer, deps: elem.deps?.slice() });
      }
    });
  }

  // ── 类型注册 ──

  /**
   * 注册元素类型定义。
   *
   * 接受任意数据类型的定义（`AnyElementDef`）：`NodeDef<CardData>` 能直接传进来，
   * 不需要在调用处写 `as never`——render 的 data 参数逆变，此处存的本来就是异构表。
   */
  register(name: string, def: AnyElementDef): void {
    this.#types.set(name, def);
  }

  // ── CRUD ──

  add<T>(type: string, data: T & (NodeBase | EdgeBase), options?: { layer?: string; deps?: string[] }): Element<T> {
    const def = this.#types.get(type);
    if (!def) throw new Error(`Unknown element type: "${type}"`);

    const id = data.id;
    if (this.#elements.has(id)) throw new Error(`Element "${id}" already exists`);

    // 自动派生 layer 和 deps
    let layer: string;
    let deps: string[];

    if (def.role === 'edge') {
      layer = options?.layer ?? 'edges';
      const edgeData = data as unknown as EdgeBase;
      deps = options?.deps ?? [edgeData.source, edgeData.target];
    } else {
      layer = options?.layer ?? 'nodes';
      deps = options?.deps ?? [];
    }

    const el = new ElementImpl<T>(id, type, def, data, this, layer, deps, (elId) => this.notifyUpdate(elId));

    // 挂载到场景
    const targetGroup = layer === 'edges' ? this.#edgesGroup : this.#nodesGroup;
    targetGroup.add(el.group);

    this.#elements.set(id, el as unknown as ElementImpl);

    // 注册依赖追踪
    for (const depId of deps) {
      if (!this.#dependents.has(depId)) {
        this.#dependents.set(depId, new Set());
      }
      this.#dependents.get(depId)!.add(id);
    }

    // 通知
    if (!this.#batching) {
      this.#syncState();
      this.#app.bus.emit('graph:added', el);
    } else {
      this.#batchAdded = true;
    }

    return el as unknown as Element<T>;
  }

  remove(id: string): boolean {
    const el = this.#elements.get(id);
    if (!el) return false;

    // 移除依赖追踪
    for (const depId of el.deps) {
      const set = this.#dependents.get(depId);
      if (set) {
        set.delete(id);
        if (set.size === 0) this.#dependents.delete(depId);
      }
    }

    // 从场景卸载
    const parent = el.group.parent;
    if (parent) {
      parent.remove(el.group);
    }

    el.dispose();
    this.#elements.delete(id);

    if (!this.#batching) {
      this.#syncState();
      this.#app.bus.emit('graph:removed', id);
    } else {
      this.#batchRemoved = true;
    }

    return true;
  }

  /** 每轮只重绘一次。源节点已更新，依赖方在 update() 末尾发出的通知也不再启动新一轮。 */
  notifyUpdate(id: string): void {
    const direct = this.#dependents.get(id);
    if (!direct || this.#updates?.has(id)) return;

    const outer = this.#updates;
    const seen = outer ?? new Set<string>();
    seen.add(id);
    const order = this.#updateOrder(direct, seen);
    this.#updates = seen;
    try {
      for (const target of order) this.#elements.get(target)?.update({});
    } finally {
      this.#updates = outer;
    }
  }

  /** 迭代深度优先遍历，逆后序让上游先重绘。遇到环时跳过已经访问的元素。 */
  #updateOrder(direct: Set<string>, seen: Set<string>): string[] {
    // id 表示首次进入，实例表示其下游已处理完毕。用显式栈支持长依赖链。
    const stack: (string | ElementImpl)[] = [...direct];
    const order: string[] = [];
    while (stack.length) {
      const next = stack.pop()!;
      if (typeof next !== 'string') {
        order.push(next.id);
        continue;
      }
      if (seen.has(next)) continue;
      seen.add(next);
      const el = this.#elements.get(next);
      if (!el) continue;
      stack.push(el);
      const children = this.#dependents.get(next);
      if (children) for (const child of children) stack.push(child);
    }
    return order.reverse();
  }

  // ── GraphQuery 实现 ──

  get<T = Record<string, unknown>>(id: string): Element<T> | undefined {
    return this.#elements.get(id) as unknown as Element<T> | undefined;
  }

  has(id: string): boolean {
    return this.#elements.has(id);
  }

  get count(): number {
    return this.#elements.size;
  }

  getIds(): string[] {
    return [...this.#elements.keys()];
  }

  getAll(): Element[] {
    return [...this.#elements.values()];
  }

  getNodes(): Element<NodeBase>[] {
    return [...this.#elements.values()].filter((el) => el.role === 'node') as unknown as Element<NodeBase>[];
  }

  getEdges(): Element<EdgeBase>[] {
    return [...this.#elements.values()].filter((el) => el.role === 'edge') as unknown as Element<EdgeBase>[];
  }

  getEdgesOf(nodeId: string): Element<EdgeBase>[] {
    return [...this.#elements.values()].filter((el) => {
      if (el.role !== 'edge') return false;
      const data = el.data as unknown as EdgeBase;
      return data.source === nodeId || data.target === nodeId;
    }) as unknown as Element<EdgeBase>[];
  }

  // ── 批量操作 ──

  batch(fn: () => void): void {
    this.#batching = true;
    this.#batchAdded = false;
    this.#batchRemoved = false;

    try {
      fn();
    } finally {
      this.#batching = false;
      this.#syncState();

      if (this.#batchAdded) {
        this.#app.bus.emit('graph:added');
      }
      if (this.#batchRemoved) {
        this.#app.bus.emit('graph:removed');
      }
    }
  }

  // ── internal ──

  #syncState(): void {
    this.#app.setState('graph:elements', this.getIds());
  }

  /**
   * 通过 Graphics 节点查找对应 element 的特征。
   * 作为 TraitProvider 注册到 InteractionManager。
   */
  #resolveTraits(target: unknown): GraphElementTraits | null {
    if (!(target instanceof Group)) return null;
    const el = this.#elements.get(target.name);
    return el?.group === target ? { ...el.traits } : null;
  }

  /**
   * 获取指定元素的特征。
   * @param id - 元素 ID
   * @returns 特征对象，或 null（元素不存在）
   */
  getTraits(id: string): Readonly<GraphElementTraits> | null {
    const el = this.#elements.get(id);
    return el ? el.traits : null;
  }
}

/**
 * 创建 GraphPlugin 实例。
 */
export function graphPlugin(): GraphPlugin {
  return new GraphPlugin();
}
