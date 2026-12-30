import { Node, bindPointerEnd, isSecondaryTouch, matchesPointer } from '@weiliang0121/rendx-engine';

import { brushBox, brushSelection } from './brush';
import { tooltipLayout } from './tooltip';

import type { App, Layer, LineShape, RectShape, SimulatedEvent, TextShape } from '@weiliang0121/rendx-engine';

import type { BrushBox, BrushOptions, BrushSelection } from './brush';
import type { HitQuery } from './hit';
import type { ChartHit, TooltipOptions } from './tooltip';
import type { HitOptions } from './hit';
import type { FacetPanel } from '../internal/state';
import type { PlotRect } from '../types';

/**
 * 插件交给交互控制器的那一面。
 *
 * 命中查询留在插件里：`hitTest` 要读数据、通道、标度、窗口，那是**数据域**的事，
 * 而这里管的是**覆盖层**——提示盒子、十字准线、刷选框，以及指针状态机。
 * 两边只通过这一个接口来往，所以“怎么算命中”改了不会动到“怎么画提示”。
 */
export interface InteractionHost<T> {
  readonly name: string;
  app(): App | null;
  /** 覆盖层；没装就是 `null`（那时不画任何东西） */
  overlay(): Layer | null;
  tooltip(): TooltipOptions<T> | null;
  tooltipLines(hit: ChartHit<T>): readonly string[];
  brush(): BrushOptions | null;
  hitTest(px: number, py: number, options: HitOptions): ChartHit<T> | null;
  panelAt(px: number, py: number): FacetPanel | undefined;
  plotAt(panel: string | null): PlotRect | null;
  queryOf(panel: FacetPanel, options: HitOptions, target?: boolean): HitQuery | null;
  panels(): readonly FacetPanel[];
  kick(): void;
}

/** 一个 App 共用指针流，plot 重叠时由最上方的交互图表处理。 */
type InteractionRegion = Pick<InteractionHost<unknown>, 'overlay' | 'panelAt'>;
const regions = new WeakMap<App, Set<InteractionRegion>>();

/**
 * 交互的三件事：悬停提示、刷选、以及它们共用的指针状态。
 *
 * 只有一条状态机：`pointer` 记住停在哪，`hover` 记住命中了哪一行，`brush` 记住正在拖
 * 哪一格。三个入口（指针事件、测试直接调 `hoverAt`、`render()` 之后重算提示）都喂进
 * 同一条状态机，所以“测试里测到的”与“浏览器里看到的”是同一段代码。
 *
 * 节点分工也在这里定死：提示盒子 `z = 2`、十字准线 `z = 1`、刷选框 `z = 0`，
 * 全部 `pointerEvents = false`——覆盖层不参与命中，指针永远落到 marks 层。
 */
export class InteractionController<T = Record<string, unknown>> {
  readonly #host: InteractionHost<T>;
  #pointer: [number, number] | null = null;
  #hover: ChartHit<T> | null = null;
  #tip: { box: Node; crosshair: Node | null; lines: Node[] } | null = null;
  #brushRect: Node | null = null;
  #brush: { pointerId?: number; panel: string | null; from: [number, number]; last: [number, number]; moved: boolean } | null = null;
  #brushSelection: BrushSelection | null = null;
  #cleanup: (() => void)[] = [];

  constructor(host: InteractionHost<T>) {
    this.#host = host;
  }

  /** 当前悬停命中的那一行；没有就是 `null` */
  get hover(): ChartHit<T> | null {
    return this.#hover;
  }

  /**
   * 画面上正显示着的提示节点（盒子 / 十字准线 / 行文本）；没弹提示时是空数组。
   *
   * 节点是常驻池：第一次弹提示时建好，之后一直挂在 overlay 层上，收起只是
   * `setDisplay(false)`。所以「池里有几个节点」与「现在画着什么」是两件事，
   * 这个 getter 只回答后者——想要池就自己拿层去遍历。
   */
  get tooltipNodes(): readonly Node[] {
    const tip = this.#tip;
    if (!tip || !tip.box.display) return [];
    return [tip.box, ...(tip.crosshair && tip.crosshair.display ? [tip.crosshair] : []), ...tip.lines.filter((line) => line.display)];
  }

  /**
   * 画面上正显示着的刷选框节点；没有就是 `null`。
   *
   * 与提示框同一口径：框建好后常驻 overlay 层，收起只是 `setDisplay(false)`，
   * 字段本身留着复用，下一次刷选用的是同一个节点。
   */
  get brushNode(): Node | null {
    const node = this.#brushRect;
    return node && node.display ? node : null;
  }

  /** 最近一次刷选的结果；没选过就是 `null` */
  get brushSelection(): BrushSelection | null {
    return this.#brushSelection;
  }

  /** 挂在某个 App 上：指针事件只负责把坐标喂进状态机 */
  bind(app: App) {
    if (!this.#host.tooltip() && !this.#host.brush()) return;
    const charts = regions.get(app) ?? new Set<InteractionRegion>();
    charts.add(this.#host);
    regions.set(app, charts);
    this.#cleanup.push(() => charts.delete(this.#host));
    const accepts = ({ offsetX, offsetY }: SimulatedEvent) => {
      if (app.interaction.isLockedByOther('pointer-exclusive', this.#host.name)) return false;
      if (charts.size === 1) return true;
      const layer = this.#host.overlay();
      if (!layer || !this.#host.panelAt(offsetX, offsetY)) return false;
      for (const chart of charts) {
        const other = chart.overlay();
        if (other && other.layerIndex > layer.layerIndex && chart.panelAt(offsetX, offsetY)) return false;
      }
      return true;
    };
    const scene = app.scene;
    const onMove = (event: SimulatedEvent) => {
      if (isSecondaryTouch(event.nativeEvent) || !matchesPointer(this.#brush?.pointerId, event.nativeEvent)) return;
      // 正在刷选时，即使指针移出本图，预览仍跟随发起手势的指针。
      if (!this.#brush && !accepts(event)) return this.reset();
      this.handleMove(event.offsetX, event.offsetY);
    };
    const onDown = (event: SimulatedEvent) => {
      if (this.#brush || isSecondaryTouch(event.nativeEvent)) return;
      if (!accepts(event)) return this.reset();
      this.handleDown(event);
    };
    scene.on('pointermove', onMove);
    scene.on('pointerdown', onDown);
    this.#cleanup.push(() => scene.off('pointermove', onMove));
    this.#cleanup.push(() => scene.off('pointerdown', onDown));
    this.#cleanup.push(bindPointerEnd(app.interaction, this.#host.name, { pointerId: () => this.#brush?.pointerId, end: () => this.handleUp(), cancel: () => this.interrupt() }));
    // 允许先 use() 再 mount()。此时容器尚未创建，事件层已经存在。
    const host = app.container ?? app.observer.renderer.el;
    if (typeof host?.addEventListener === 'function') {
      // 指针离开画布时不会再收到 pointermove，提示会一直挂在上面，所以额外听一次
      const onLeave = (event: Event) => {
        if (!isSecondaryTouch(event)) this.reset();
      };
      host.addEventListener('pointerleave', onLeave);
      this.#cleanup.push(() => host.removeEventListener('pointerleave', onLeave));
    }
  }

  /**
   * 让提示出现在某个像素上；`hoverAt(null)` 收起。
   *
   * 指针事件与测试走同一条路径：事件处理器只负责把 `offsetX / offsetY` 喂进来，
   * 所以“测出来什么”与“浏览器里看到什么”是同一段代码。
   */
  hoverAt(px: number, py: number): ChartHit<T> | null;
  hoverAt(px: null, py?: number): null;
  hoverAt(px: number | null, py = 0): ChartHit<T> | null {
    const tooltip = this.#host.tooltip();
    if (!tooltip || px === null) {
      this.#pointer = null;
      this.#setHover(null);
      return null;
    }
    this.#pointer = [px, py];
    const hit = this.#host.hitTest(px, py, tooltip.hit ?? {});
    this.#setHover(hit);
    return hit;
  }

  /** 数据或布局变了之后重算提示：否则它会停在旧值上（刷选进行中时不弹） */
  refresh() {
    if (!this.#pointer || !this.#host.tooltip() || this.#brush) return;
    this.hoverAt(this.#pointer[0], this.#pointer[1]);
  }

  /** 收起提示与指针位置（指针离开画布时用） */
  reset() {
    this.#pointer = null;
    this.#setHover(null);
  }

  /** 开始在某个像素刷选；`false` 表示这个位置不在 plot 里（或没配 brush / 通道被占） */
  startBrush(px: number, py: number, pointerId?: number): boolean {
    const options = this.#host.brush();
    const app = this.#host.app();
    if (!options || !app || this.#brush) return false;
    if (app.interaction.isLockedByOther('pointer-exclusive', this.#host.name)) return false;
    const panel = this.#host.panelAt(px, py);
    if (!panel) return false;
    // 拿不到锁就不画：另一只手（拖拽 / 框选）已经在用这条通道了
    if (!app.interaction.acquire('pointer-exclusive', this.#host.name)) return false;
    this.#brush = { pointerId, panel: panel.id, from: [px, py], last: [px, py], moved: false };
    // 拖的时候先收起提示：盒子会挡住框
    this.#pointer = null;
    this.#setHover(null);
    return true;
  }

  brushTo(px: number, py: number) {
    const brush = this.#brush;
    const options = this.#host.brush();
    if (!brush || !options) return;
    brush.last = [px, py];
    const plot = this.#host.plotAt(brush.panel);
    if (!plot) return;
    const axes = options.axes ?? 'x';
    const dx = Math.abs(brush.last[0] - brush.from[0]);
    const dy = Math.abs(brush.last[1] - brush.from[1]);
    const distance = axes === 'x' ? dx : axes === 'y' ? dy : Math.hypot(dx, dy);
    // 没过阈值就什么都不做：一次不成立的拖拽不该把上一次的框抹掉（选择结果也还在）
    if (!brush.moved && distance <= (options.threshold ?? 3)) return;
    brush.moved = true;
    this.#drawBrush(brushBox(plot, brush.from, brush.last, axes));
  }

  #releaseBrush() {
    const brush = this.#brush;
    this.#brush = null;
    if (brush) this.#host.app()?.interaction.release('pointer-exclusive', this.#host.name);
    return brush;
  }

  /** 中断手势时丢弃预览，保留上次已确认的选区。 */
  interrupt() {
    const brush = this.#releaseBrush();
    this.reset();
    if (brush?.moved) this.#drawBrush(this.#brushSelection?.box ?? null);
  }

  /** 松手收尾：算选中了哪些行并回调。框留在画布上，直到 `clearBrush()` */
  endBrush(): BrushSelection | null {
    const brush = this.#releaseBrush();
    if (!brush) return null;
    const options = this.#host.brush();
    const plot = this.#host.plotAt(brush.panel);
    // 没拖开（当作点击）就不算刷选，上一次的选择保持不动
    if (!brush.moved || !options || !plot) return null;

    const axes = options.axes ?? 'x';
    const panel = this.#host.panels().find((item) => item.id === brush.panel);
    if (!panel) return null;
    const query = this.#host.queryOf(panel, { axis: axes === 'y' ? 'y' : 'x' });
    if (!query) return null;

    const selection = brushSelection(query, brushBox(plot, brush.from, brush.last, axes), axes, brush.panel);
    this.#brushSelection = selection;
    options.onSelect?.(selection);
    this.#host.kick();
    return selection;
  }

  /** 声明更新后按选框在面板内的相对位置重算，避免保留旧行键或再次触发 onSelect。 */
  reconcileBrush(before?: PlotRect | null) {
    const panels = this.#host.panels();
    if (this.#brush && !panels.some((item) => item.id === this.#brush?.panel)) this.interrupt();
    const selection = this.#brushSelection;
    if (!selection || !before) return;
    const panel = panels.find((item) => item.id === selection.panel);
    if (!panel) return this.clearBrush();
    const axes = this.#host.brush()?.axes ?? 'x';
    const query = this.#host.queryOf(panel, { axis: axes === 'y' ? 'y' : 'x' }, true);
    if (!query || !query.scales.x || !query.scales.y) return this.clearBrush();
    const { plot } = panel;
    const { x, y, width, height } = selection.box;
    const point = (px: number, py: number): [number, number] => [plot.x + ((px - before.x) * plot.width) / before.width, plot.y + ((py - before.y) * plot.height) / before.height];
    const box = brushBox(plot, point(x, y), point(x + width, y + height), axes);
    this.#brushSelection = brushSelection(query, box, axes, panel.id);
    if (!this.#brush?.moved) this.#drawBrush(box);
  }

  /** 收起刷选框与选择结果（框只是隐藏，节点留在池里复用） */
  clearBrush() {
    this.#releaseBrush();
    this.#brushSelection = null;
    this.#drawBrush(null);
  }

  handleMove(px: number, py: number) {
    if (this.#brush) {
      this.brushTo(px, py);
      return;
    }
    if (this.#host.tooltip()) this.hoverAt(px, py);
  }

  handleDown(event: SimulatedEvent) {
    const { button, pointerId } = (event.nativeEvent as PointerEvent | undefined) ?? {};
    if (button !== undefined && button !== 0) return;
    this.startBrush(event.offsetX, event.offsetY, pointerId);
  }

  handleUp() {
    if (!this.#brush) return;
    this.endBrush();
  }

  /**
   * `app.clear()` 之后调用：overlay 层的节点被清空了。
   *
   * 提示框与刷选框是常驻池，节点已经离层、引用作废，这里丢掉引用——
   * 下次弹提示 / 刷选时按需重建。悬停与刷选结果一并归零：它们指向的行
   * 已经不在图上了。
   */
  clear() {
    this.#releaseBrush();
    const tip = this.#tip;
    if (tip) {
      for (const node of [tip.box, ...(tip.crosshair ? [tip.crosshair] : []), ...tip.lines]) node.dispose();
    }
    this.#tip = null;
    if (this.#brushRect) this.#brushRect.dispose();
    this.#brushRect = null;
    this.#hover = null;
    this.#pointer = null;
    this.#brushSelection = null;
  }

  /** 拆插件：提示与刷选框是本控制器建的节点，拔的时候一并摘掉，不留给层 */
  dispose() {
    this.#releaseBrush();
    for (const off of this.#cleanup) off();
    this.#cleanup = [];
    const overlay = this.#host.overlay();
    // 注意取字段而不是 `tooltipNodes`：那个 getter 只报「现在显示着的」，
    // 收起状态的节点同样要摘掉、释放，否则它们会留在层上
    const tip = this.#tip;
    if (tip) {
      for (const node of [tip.box, ...(tip.crosshair ? [tip.crosshair] : []), ...tip.lines]) {
        if (overlay && node.parent === overlay) overlay.remove(node);
        node.dispose();
      }
    }
    if (this.#brushRect) {
      if (overlay && this.#brushRect.parent === overlay) overlay.remove(this.#brushRect);
      this.#brushRect.dispose();
      this.#brushRect = null;
    }
    this.#tip = null;
    this.#hover = null;
    this.#pointer = null;
    this.#brushSelection = null;
  }

  #setHover(hit: ChartHit<T> | null) {
    this.#hover = hit;
    if (!this.#host.tooltip()) return;
    if (!hit) this.#hideTip();
    else this.#drawTip(hit);
  }

  #hideTip() {
    const tip = this.#tip;
    if (!tip) return;
    if (!tip.box.display) return;
    tip.box.setDisplay(false);
    if (tip.crosshair) tip.crosshair.setDisplay(false);
    for (const line of tip.lines) line.setDisplay(false);
    this.#host.kick();
  }

  #drawTip(hit: ChartHit<T>) {
    const options = this.#host.tooltip();
    const layer = this.#host.overlay();
    if (!options || !layer) return;
    const plot = this.#host.plotAt(hit.panel);
    if (!plot) return;

    const lines = options.format ? options.format(hit) : this.#host.tooltipLines(hit);
    const layout = tooltipLayout(options, plot, [hit.px, hit.py], lines);
    const tip = this.#ensureTip(lines.length, Boolean(options.crosshair));

    tip.box.setDisplay(true);
    tip.box.attrs.from({ fill: options.fill ?? '#ffffff', stroke: options.stroke ?? '#d0d7de', strokeWidth: 1 });
    (tip.box.shape as RectShape).from(layout.box.x, layout.box.y, layout.box.width, layout.box.height);

    for (let i = 0; i < tip.lines.length; i += 1) {
      const node = tip.lines[i];
      const line = layout.lines[i];
      if (!line) {
        node.setDisplay(false);
        continue;
      }
      node.setDisplay(true);
      node.attrs.from({ fill: i === 0 ? (options.color ?? '#1f2933') : (options.color ?? '#475467'), fontSize: options.fontSize ?? 11, fontFamily: options.fontFamily ?? 'inherit', textAnchor: 'start', dominantBaseline: 'auto' });
      (node.shape as TextShape).from(line.text, line.x, line.y);
    }

    const crosshair = tip.crosshair;
    if (crosshair) {
      crosshair.setDisplay(true);
      crosshair.attrs.from({ stroke: options.crosshair?.stroke ?? '#98a2b3', strokeWidth: 1 });
      const shape = crosshair.shape as LineShape;
      if (hit.axis === 'x') shape.from(hit.snap[0], plot.y, hit.snap[0], plot.y + plot.height);
      else shape.from(plot.x, hit.snap[1], plot.x + plot.width, hit.snap[1]);
    }

    this.#host.kick();
  }

  #ensureTip(count: number, withCrosshair: boolean) {
    const layer = this.#host.overlay() as Layer;
    let tip = this.#tip;
    if (!tip) {
      const box = Node.create('rect', {});
      box.setName(`${this.#host.name}:tooltip`);
      box.setPointerEvents(false);
      // 同层里的顺序靠 z：刷选框在下、准线在中、文本在上
      box.z = 2;
      layer.add(box);
      tip = { box, crosshair: null, lines: [] };
      this.#tip = tip;
    }
    if (withCrosshair && !tip.crosshair) {
      const crosshair = Node.create('line', {});
      crosshair.setName(`${this.#host.name}:crosshair`);
      crosshair.setPointerEvents(false);
      crosshair.z = 1;
      layer.add(crosshair);
      tip.crosshair = crosshair;
    }
    while (tip.lines.length < count) {
      const line = Node.create('text', {});
      line.setName(`${this.#host.name}:tooltip:${tip.lines.length}`);
      line.setPointerEvents(false);
      line.z = 3;
      layer.add(line);
      tip.lines.push(line);
    }
    return tip;
  }

  /**
   * 画 / 收刷选框。
   *
   * 与提示框、`connect` 的预览线、`selection` 的框选矩形同一条约定：节点建一次就
   * 常驻 overlay 层，显隐只切 `display`，不摘层。摘层会让 `parent` 变 null 而
   * `display` 仍是 true，外部按 `display` 判断“在不在”就会得到反的答案。
   */
  #drawBrush(box: BrushBox | null) {
    const layer = this.#host.overlay();
    if (!layer) return;
    if (!box) {
      if (this.#brushRect?.display) this.#brushRect.setDisplay(false);
      this.#host.kick();
      return;
    }
    let node = this.#brushRect;
    if (!node) {
      node = Node.create('rect', {});
      node.setName(`${this.#host.name}:brush`);
      node.setPointerEvents(false);
      node.z = 0;
      this.#brushRect = node;
    }
    if (node.parent !== layer) layer.add(node);
    // 样式每次取当前配置：池里的节点不缓存第一帧的样式，与提示框一致
    const options = this.#host.brush();
    node.attrs.from({ fill: options?.fill ?? 'rgba(91, 143, 249, 0.14)', stroke: options?.stroke ?? '#5b8ff9', strokeWidth: 1 });
    node.setDisplay(true);
    (node.shape as RectShape).from(box.x, box.y, box.width, box.height);
    this.#host.kick();
  }
}
