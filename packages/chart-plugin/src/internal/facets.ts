import { channelValue, groupKey } from '../channel/channel';
import { cartesian } from '../coord';

import type { ChartPluginOptions, FacetOptions } from '../options';
import type { Coord, Key, PlotRect } from '../types';
import type { ChartRows } from './rows';
import type { FacetPanel } from './state';

interface PanelLayout {
  readonly dataVersion: number;
  readonly panels: FacetPanel[];
  readonly plots: Readonly<Record<string, PlotRect>> | null;
  readonly ofKey: Map<Key, string>;
  readonly indices: Map<string, number[]>;
}

/** 目标布局与面板归属。重排中的插值由过渡引擎负责。 */
export class FacetLayout<T> {
  readonly #rows: ChartRows<T>;
  #layout: PanelLayout | null;
  #coord: Coord | null;
  #facet: FacetOptions<T> | null;
  panels: readonly FacetPanel[] = [];

  constructor(rows: ChartRows<T>, options: Pick<ChartPluginOptions<T>, 'coord' | 'facet'>) {
    this.#rows = rows;
    this.#coord = options.coord ?? null;
    this.#facet = options.facet ?? null;
    this.#layout = this.#compute();
  }

  get coord(): Coord | null {
    return this.#coord;
  }

  set coord(coord: Coord) {
    this.#coord = coord;
    this.#layout = null;
  }

  get facet() {
    return this.#facet;
  }

  set facet(facet: FacetOptions<T> | null) {
    this.#facet = facet;
    this.#layout = null;
  }

  /** 读取新标度可以早于 render。预先求出目标布局，不改上一轮已挂载的面板。 */
  #target() {
    if (this.#layout?.dataVersion !== this.#rows.version) this.#layout = this.#compute();
    return this.#layout;
  }

  sync() {
    const panels = this.#target().panels;
    if (this.panels === panels) return false;
    this.panels = panels;
    return true;
  }

  clear() {
    this.#layout = null;
    this.panels = [];
  }

  /**
   * 面板与「key → 面板」「面板 → 行」一次算齐。
   *
   * 面板顺序是 `facet.field` 取值的**首次出现顺序**，与类别域同一套口径：
   * 于是格子的排列顺序与类别轴上的顺序是同一件事，不需要再排一次。
   * 缺值的行不进任何一格——给它一个「空面板」等于把「没填」画成一种分类。
   */
  #compute(): PanelLayout {
    const coord = this.#coord;
    const facet = this.#facet;
    const ofKey = new Map<Key, string>();
    const indices = new Map<string, number[]>();
    const panels: FacetPanel[] = [];
    const plots: Record<string, PlotRect> = Object.create(null);

    if (coord && !facet) {
      // 没开 facet：外层 plot 就是它自己的 plot，与以前逐值一致
      panels.push({ id: null, value: null, index: 0, cell: coord.plot, plot: coord.plot, title: null });
    } else if (coord && facet) {
      const outer = coord.plot;
      const rows = this.#rows;
      const data = rows.data;
      const order: string[] = [];
      const valueOf = new Map<string, unknown>();
      const idOf = new Map<Key, string>();
      const taken = new Set<string>();
      for (let i = 0; i < data.length; i += 1) {
        const raw = channelValue({ field: facet.field }, data[i], i);
        if (raw === null || raw === undefined) continue;
        const key = groupKey(raw, i, facet.field);
        let id = idOf.get(key);
        if (id === undefined) {
          id = String(key);
          for (let n = 2; taken.has(id); n += 1) id = `${String(key)}#${n}`;
          taken.add(id);
          idOf.set(key, id);
          order.push(id);
          valueOf.set(id, raw);
          indices.set(id, []);
        }
        ofKey.set(rows.keyAt(i), id);
        indices.get(id)!.push(i);
      }

      const columns = Math.max(1, Math.floor(facet.columns));
      const gapX = facet.gap?.x ?? 0;
      const gapY = facet.gap?.y ?? 0;
      const titleHeight = facet.titleHeight ?? 0;
      const gridRows = Math.max(1, Math.ceil(order.length / columns));
      const width = (outer.width - gapX * (columns - 1)) / columns;
      const height = (outer.height - gapY * (gridRows - 1)) / gridRows;
      order.forEach((id, index) => {
        const col = index % columns;
        const row = Math.floor(index / columns);
        const cell = { x: outer.x + col * (width + gapX), y: outer.y + row * (height + gapY), width, height };
        const plot = { x: cell.x, y: cell.y + titleHeight, width, height: Math.max(0, height - titleHeight) };
        const value = valueOf.get(id);
        const title = titleHeight > 0 ? (facet.title ? facet.title(value, index) : String(id)) : null;
        plots[id] = plot;
        panels.push({ id, value, index, cell, plot, title });
      });
    }

    return { dataVersion: this.#rows.version, panels, plots: facet && panels.length ? plots : null, ofKey, indices };
  }

  /**
   * 一块 plot 的坐标系。
   *
   * 没开 facet 时直接用调用方给的那个 coord（不重新建，对象身份也不变）；
   * facet 下每格一块 plot，缺省 `cartesian`，要极坐标就自己给 `facet.coord`。
   */
  coordFor(plot: PlotRect): Coord {
    const facet = this.#facet;
    if (!facet) return this.#coord as Coord;
    return facet.coord ? facet.coord(plot) : cartesian(plot);
  }

  /** 各面板的目标 plot；没开 facet 时是 `null`（不参与重排） */
  plotMap(): Readonly<Record<string, PlotRect>> | null {
    return this.#target().plots;
  }

  /** 按原表下标取行，保证面板聚合和 mark 调用字段函数时用同一份 index。 */
  indicesOf(panel: string | null): readonly number[] | undefined {
    if (panel === null || !this.#facet) return undefined;
    return this.#target().indices.get(panel) ?? [];
  }

  /** 按窗口顺序分组，每帧只扫一次候选行。所有子层共用同一份分组。 */
  visibleByPanel(visible: readonly Key[]): ReadonlyMap<string, readonly Key[]> | null {
    if (!this.#facet) return null;
    const ofKey = this.#target().ofKey;
    const groups = new Map<string, Key[]>();
    for (const key of visible) {
      const panel = ofKey.get(key);
      if (panel === undefined) continue;
      const keys = groups.get(panel);
      if (keys) keys.push(key);
      else groups.set(panel, [key]);
    }
    return groups;
  }

  /** 命中行缓存与绘制使用同一份面板归属。 */
  panelOf(key: Key) {
    return this.#layout?.ofKey.get(key);
  }

  /** 同一份面板归属可复用系列索引，切换分面时一起失效。 */
  get panelByKey(): ReadonlyMap<Key, string> | null {
    return this.#facet ? this.#target().ofKey : null;
  }
}
