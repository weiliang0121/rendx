import type { Group, Graphics } from '@weiliang0121/rendx-engine';

// ═══════════════════════════════════════════════
// Base data — 所有元素的公共字段
// ═══════════════════════════════════════════════

/** Node 基础字段 */
export interface NodeBase {
  id: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
}

/** Edge 基础字段 */
export interface EdgeBase {
  id: string;
  source: string;
  target: string;
}

// ═══════════════════════════════════════════════
// Render context — render fn 的第一参数
// ═══════════════════════════════════════════════

/** Node render fn 接收的上下文 */
export interface NodeContext {
  group: Group;
  width: number;
  height: number;
  onCleanup: (fn: () => void) => void;
}

/** Edge render fn 接收的上下文 */
export interface EdgeContext {
  group: Group;
  source: Element<NodeBase> | undefined;
  target: Element<NodeBase> | undefined;
  onCleanup: (fn: () => void) => void;
}

// ═══════════════════════════════════════════════
// Render function signatures
// ═══════════════════════════════════════════════

export type NodeRenderFn<T extends NodeBase = NodeBase> = (ctx: NodeContext, data: T & NodeBase, graph: GraphQuery) => void;

export type EdgeRenderFn<T extends EdgeBase = EdgeBase> = (ctx: EdgeContext, data: T & EdgeBase, graph: GraphQuery) => void;

// ═══════════════════════════════════════════════
// Element traits — 元素特征声明
// ═══════════════════════════════════════════════

/**
 * 端口解析器 — 从元素 Group 中返回可连接的端口 Graphics。
 *
 * 替代 className('connectable') 标记，在元素定义时声明端口解析逻辑，
 * 不可变、类型安全、与 CSS className 解耦。
 *
 * @example
 * ```ts
 * connectable: (group) => group.children.filter(c => c.data?.role === 'port')
 * ```
 */
export type PortResolver = (group: Group) => Graphics[];

/**
 * 元素特征声明。
 * 在 createNode / createEdge 时声明，供其他插件（drag、selection 等）
 * 通过 `app.interaction.queryTraits(target)` 查询。
 *
 * 已知特征：
 * - `draggable`        — 是否可拖拽（默认 node=true, edge=false）
 * - `selectable`       — 是否可选中（默认 true）
 * - `connectable`      — 是否可连线 / 端口解析器（默认 node=true, edge=false）
 *     - `false`        — 不可连线
 *     - `true`         — 可连线，element group 本身作为连接目标
 *     - `PortResolver` — 可连线，端口由函数返回（推荐）
 * - `deletable`        — 是否可删除（默认 true）
 * - `positionDerived`  — 位置是否由其他元素派生（默认 edge=true, node=false）
 */
export interface GraphElementTraits {
  draggable?: boolean;
  selectable?: boolean;
  connectable?: boolean | PortResolver;
  deletable?: boolean;
  positionDerived?: boolean;
  [key: string]: unknown;
}

// ═══════════════════════════════════════════════
// Element definition — createNode / createEdge 的返回值
// ═══════════════════════════════════════════════

export interface NodeDef<T extends NodeBase = NodeBase> {
  __element_def__: true;
  role: 'node';
  render: NodeRenderFn<T>;
  /** 元素特征声明，供其他插件查询。缺省时使用 node 默认值（draggable: true） */
  traits?: GraphElementTraits;
}

export interface EdgeDef<T extends EdgeBase = EdgeBase> {
  __element_def__: true;
  role: 'edge';
  render: EdgeRenderFn<T>;
  /** 元素特征声明，供其他插件查询。缺省时使用 edge 默认值（draggable: false, positionDerived: true） */
  traits?: GraphElementTraits;
}

export type ElementDef = NodeDef | EdgeDef;

/**
 * 任意数据类型的元素定义 —— 注册表的条目类型。
 *
 * 为什么不直接用 `ElementDef`：`render` 的 data 参数在逆变位置，
 * `NodeDef<CardData>` 不可赋给 `NodeDef<NodeBase>`（strictFunctionTypes），
 * 于是 `createNode<CardData>(...)` 的返回值到了 `register()` 这关就过不去，
 * 只能在调用处写 `as never`。
 *
 * 这里取 `never`：逆变位置上「参数的参数」是下界，`never` 能赋给任何类型，
 * 所以任何 `NodeDef<T>` 都能赋给 `NodeDef<never>`，而且不必引入 `any`。
 * 这与实际语义一致：注册表是「按名字查、数据由调用方给」的异构容器，
 * 具体数据类型在入口处已经丢掉了。
 *
 * `register()` 接受的就是它；只想写「默认数据类型」时才用 `ElementDef`。
 */
export type AnyElementDef = NodeDef<never> | EdgeDef<never>;

// ═══════════════════════════════════════════════
// Element 运行时实例
// ═══════════════════════════════════════════════

export interface Element<T = Record<string, unknown>> {
  readonly id: string;
  readonly role: 'node' | 'edge';
  readonly group: Group;
  readonly data: T & (NodeBase | EdgeBase);
  readonly mounted: boolean;
  readonly layer: string;
  readonly deps: string[];
  /** 元素特征（合并后的）— 来自定义时的 traits + 角色默认值 */
  readonly traits: Readonly<GraphElementTraits>;
  update(patch: Partial<T>): void;
  dispose(): void;
}

// ═══════════════════════════════════════════════
// Graph query — render fn 的第三参数
// ═══════════════════════════════════════════════

export interface GraphQuery {
  get<T = Record<string, unknown>>(id: string): Element<T> | undefined;
  has(id: string): boolean;
  count: number;
  getIds(): string[];
  getAll(): Element[];
  getNodes(): Element<NodeBase>[];
  getEdges(): Element<EdgeBase>[];
  getEdgesOf(nodeId: string): Element<EdgeBase>[];
}
