import type {App, Layer, Node, Plugin} from 'rendx-engine';

import {barMark} from './mark';
import type {Coord, Key, MarkContext, MarkDefinition, Scale} from './types';

/** 图层名：三个都低于 selection 的 zIndex 10，选中框永远压在图上 */
export const CHART_LAYERS = {
  marks: 'chart:marks',
  labels: 'chart:labels',
  guides: 'chart:guides',
} as const;

export interface ChartPluginOptions<T = Record<string, unknown>> {
  /** 初始数据 */
  data?: readonly T[];
  /** 行身份，默认按数组下标；内容相同的新对象应得到同一个 key */
  key?: (datum: T, index: number) => Key;
  /** 通道 → 字段名 */
  encoding?: Record<string, string>;
  /** 通道 → 标度 */
  scales?: Record<string, Scale>;
  /** 坐标系 */
  coord?: Coord;
  /** 额外注册的 mark 类型 */
  marks?: MarkDefinition<T>[];
  /** 用哪个 mark 类型画，默认 'bar' */
  markType?: string;
}

/**
 * 图表插件。
 *
 * 只做三件事：持有数据和标度、按 key 做 join、把节点放进自己的图层。
 * 不实现 `serialize` / `deserialize`——图表的节点是数据的投影，快照应该存输入而不是投影
 * （`app.toJSON()` 只收集实现了 `serialize` 的插件）。
 */
export class ChartPlugin<T = Record<string, unknown>> implements Plugin {
  name = 'chart';

  // 三层分开的目的不只是 z 序：每层的脏标记独立，改标签颜色时 marks 层不会重绘
  layers = [
    {name: CHART_LAYERS.marks, zIndex: 1},
    {name: CHART_LAYERS.labels, zIndex: 2},
    {name: CHART_LAYERS.guides, zIndex: 3},
  ];

  #marksLayer: Layer | null = null;
  #registry = new Map<string, MarkDefinition<T>>();
  #nodes = new Map<Key, Node>();
  #rows = new Map<Key, T>();

  #data: readonly T[] = [];
  #keyFn: (datum: T, index: number) => Key = (_datum, index) => index;
  #encoding: Record<string, string> = {};
  #scales: Record<string, Scale> = {};
  #coord: Coord | null = null;
  #markType = 'bar';

  constructor(options: ChartPluginOptions<T> = {}) {
    if (options.data) this.#data = options.data;
    if (options.key) this.#keyFn = options.key;
    if (options.encoding) this.#encoding = options.encoding;
    if (options.scales) this.#scales = options.scales;
    if (options.coord) this.#coord = options.coord;
    if (options.markType) this.#markType = options.markType;
    this.register(barMark as MarkDefinition<T>);
    for (const def of options.marks ?? []) this.register(def);
  }

  install(app: App) {
    this.#marksLayer = app.getLayer(CHART_LAYERS.marks) ?? null;
    for (const name of Object.values(CHART_LAYERS)) {
      const layer = app.getLayer(name);
      if (!layer) continue;
      // 图表的坐标全部来自 scale / coord 映射，与 scene 矩阵无关：
      // 即便同一个 App 里装了 zoom-plugin，也不该把图缩放
      layer.independentTransform = true;
      // 只有 marks 接受指针，标签层与坐标轴层不参与命中
      if (name !== CHART_LAYERS.marks) layer.setPointerEvents(false);
    }
    this.render();
  }

  /** 注册一种 mark 类型 */
  register(def: MarkDefinition<T>) {
    this.#registry.set(def.type, def);
    return this;
  }

  /** 替换数据：只换输入，节点仍按 key 复用 */
  setData(data: readonly T[]) {
    this.#data = data;
    return this;
  }

  setEncoding(encoding: Record<string, string>) {
    this.#encoding = encoding;
    return this;
  }

  /** 换标度。缩放就是换这里的 domain，场景矩阵不动。 */
  setScales(scales: Record<string, Scale>) {
    this.#scales = scales;
    return this;
  }

  setCoord(coord: Coord) {
    this.#coord = coord;
    return this;
  }

  setMarkType(type: string) {
    this.#markType = type;
    return this;
  }

  /** 当前存活的节点：key → 节点，用于命中后的反查 */
  get nodes(): ReadonlyMap<Key, Node> {
    return this.#nodes;
  }

  /** 按 key 反查一行数据 */
  rowOf(key: Key) {
    return this.#rows.get(key);
  }

  /**
   * 按当前数据重算几何。
   *
   * enter / update 都走 `update`：mark 拿到的总是完整上下文，不需要自己判断三态。
   * exit 只做“从层里摘掉并销毁”，节点池留到窗口化那一步再加。
   */
  render() {
    const layer = this.#marksLayer;
    const def = this.#registry.get(this.#markType);
    const coord = this.#coord;
    if (!layer || !def || !coord) return this;

    const ctx: MarkContext = {coord, scales: this.#scales, encoding: this.#encoding};
    const seen = new Set<Key>();
    this.#rows.clear();

    this.#data.forEach((datum, index) => {
      const key = this.#keyFn(datum, index);
      seen.add(key);
      this.#rows.set(key, datum);

      let node = this.#nodes.get(key);
      if (!node) {
        node = def.create();
        node.setName(`mark-${String(key)}`);
        this.#nodes.set(key, node);
        layer.add(node);
      }
      def.update(node, {key, datum, index}, ctx);
    });

    const exiting: Key[] = [];
    for (const key of this.#nodes.keys()) {
      if (!seen.has(key)) exiting.push(key);
    }
    for (const key of exiting) {
      const node = this.#nodes.get(key);
      if (!node) continue;
      def.destroy?.(node);
      node.parent?.remove(node);
      this.#nodes.delete(key);
      this.#rows.delete(key);
    }

    return this;
  }

  dispose() {
    const def = this.#registry.get(this.#markType);
    for (const node of this.#nodes.values()) {
      def?.destroy?.(node);
      node.parent?.remove(node);
    }
    this.#nodes.clear();
    this.#rows.clear();
    this.#marksLayer = null;
  }
}

/** 创建图表插件 */
export function chartPlugin<T = Record<string, unknown>>(options?: ChartPluginOptions<T>): ChartPlugin<T> {
  return new ChartPlugin<T>(options);
}
