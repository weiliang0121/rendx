import { createChartSession, estimateTextWidth, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';
import { App, bindPointerEnd, isSecondaryTouch } from '@weiliang0121/rendx-engine';
import { mountView } from '@weiliang0121/rendx-runtime';

import { comparisonAnnotation, comparisonDescription } from './chart-comparison.ts';
import { chartColors, checkedFocus, columnCenter, escapeText, focusDescription, pointAnnotation } from './chart-focus.ts';

import type { ChartLayerSpec, ChartRequest, ChartSession } from '@weiliang0121/rendx-chart-plugin';
import type { ViewAdapter } from '@weiliang0121/rendx-runtime';
import type { ChartFocus } from './chart-focus.ts';
import type { ChartData } from './protocol';

export { chartColors };
export type { ChartFocus };

// 实验页可以单独替换标注层。默认页面仍使用原来的标签和零基线。
export interface ChartDrawing {
  annotate?(session: ChartSession, data: ChartData, dark: boolean, focus?: ChartFocus): { markup: string; extraTop: number };
  localScale?: boolean;
}

function view({ labels, series, mark }: ChartData, dark: boolean, width: number, focus?: ChartFocus, drawing?: ChartDrawing): ChartRequest {
  const palette = chartColors(dark, focus);
  const background = dark ? '#171717' : '#ffffff';
  const values = series.flatMap((s) => s.values);
  // 目标超出原始范围时扩展纵轴，不向系列插入额外的数据点。
  if (focus?.goal !== undefined) values.push(focus.goal);
  // 只允许折线局部视图缩放值轴。柱形、面积、常量序列保留零基线。
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const zoom = drawing?.localScale && mark === 'line' && lo !== hi;
  const min = zoom ? lo : Math.min(0, lo);
  const max = zoom ? hi : Math.max(0, hi);
  const domain: [number, number] = min === max ? [0, 1] : [min, max];
  const y = (field: string) => ({ field, scale: { type: 'linear' as const, domain, nice: 4 } });
  const bar = mark === 'bar';
  const column = width / labels.length;
  // 超长类别只在轴上缩写。序号区分相同前缀，读数和追问保留原始标签。
  const limit = Math.floor(width / 30);
  const ticks = labels.some((label) => estimateTextWidth(label, 12) > limit * 12)
    ? labels.map((label, i) => {
        const chars = Array.from(label);
        return i + 1 + ' ' + (chars.length > limit - 2 ? chars.slice(0, limit - 3).join('') + '…' : label);
      })
    : labels;
  const gap = Math.max(series.length === 1 ? 0.52 : 0.32, 1 - (42 * series.length) / column);
  const children: ChartLayerSpec[] = [];
  if (bar) {
    children.push({ type: 'bar', options: { grouped: series.length > 1 } });
  } else {
    const layers = series.map((_, i) => ({ channels: { y: y('v' + i) }, color: palette[i], target: focus?.series === i }));
    // 目标系列最后绘制，重合点仍可见。保持输入顺序和图例颜色不变。
    if (focus) layers.push(...layers.splice(focus.series, 1));
    if (mark === 'area') for (const { channels, color } of layers) children.push({ type: 'area', channels, options: { fill: color + '26' } });
    for (const { channels, color, target } of layers) children.push({ type: 'line', channels, options: { stroke: color, strokeWidth: target ? 3 : focus ? 1.75 : 2.5 } });
    for (const { channels, color, target } of layers) children.push({ type: 'point', channels, options: { r: column < 16 ? 2.4 : focus && !target ? 3.2 : 4.2, fill: color, stroke: background, strokeWidth: 1.6 } });
  }
  return {
    data: bar ? ticks.flatMap((label, i) => series.map((s, j) => ({ label, i, group: j, value: s.values[i] }))) : ticks.map((label, i) => ({ label, i, ...Object.fromEntries(series.map((s, j) => ['v' + j, s.values[i]])) })),
    // 未挂载时没有子层节点，标注所用的 y 标度也在图级提供。
    channels: bar ? { x: { field: 'label', scale: { type: 'band', paddingInner: gap, paddingOuter: gap / 2 } }, y: y('value'), color: 'group' } : { x: { field: 'label', scale: { type: 'point', padding: 0.5 } }, ...(focus && { y: y('v' + focus.series) }) },
    children,
    clip: false,
    theme: { base: dark ? 'dark' : 'light', background, palette, grid: dark ? '#343434' : '#e8ebeb', muted: dark ? '#adadad' : '#6b7376', fontFamily: 'system-ui, sans-serif' },
    guides: [
      { type: 'grid', axis: 'y', tick: { count: 4 }, dash: [3, 3] },
      { type: 'axis', axis: 'y', line: { hidden: true }, tickLength: 0, tick: { count: 4, format: { type: 'number', compact: 'zh' } }, label: { offset: 10 } },
      { type: 'axis', axis: 'x', line: { hidden: true }, tickLength: 0, label: { offset: 10, fontSize: 12 } },
    ],
  };
}

const DEFAULT_SIZE = { width: 710, height: 226 };

function selectedLabels(chart: ChartData, selected: string[]) {
  return chart.labels.filter((label) => selected.includes(label));
}

function selectionBounds(session: ChartSession, labels: string[], selected: string[]) {
  const ranges: { left: number; right: number; y: number; height: number }[] = [];
  if (!selected.length) return ranges;
  const { y = 0, height } = session.current.spec.plot;
  // 选区已按原轴顺序规范化。仅合并相邻列，避免回放时把中间未选的日期也框进去。
  const pad = session.chart.scales.x.step!() * 0.46;
  let i = 0;
  while (i < selected.length) {
    const start = labels.indexOf(selected[i++]);
    let end = start;
    while (i < selected.length && labels[end + 1] === selected[i]) {
      end++;
      i++;
    }
    ranges.push({ left: columnCenter(session, start) - pad, right: columnCenter(session, end) + pad, y, height });
  }
  return ranges;
}

function selectionMarkup(ranges: ReturnType<typeof selectionBounds>, dark: boolean) {
  const stroke = chartColors(dark)[0];
  return ranges.map(({ left, right, y, height }) => `<rect x="${left}" y="${y}" width="${right - left}" height="${height}" fill="#11a68f" fill-opacity="0.1" stroke="${stroke}"/>`).join('');
}

function annotationLayer(session: ChartSession, data: ChartData, dark: boolean, focus?: ChartFocus, drawing?: ChartDrawing) {
  const layer = drawing?.annotate?.(session, data, dark, focus) ?? { markup: pointAnnotation(session, data, dark, focus), extraTop: 0 };
  return { markup: comparisonAnnotation(session, data, dark, focus) + layer.markup, extraTop: layer.extraTop };
}

function exportSVG(session: ChartSession, data: ChartData, selected: string[], dark: boolean, focus?: ChartFocus, drawing?: ChartDrawing) {
  const names = data.series.map((s) => s.name).join('、');
  const description = names + (data.unit ? '（' + data.unit + '）' : '') + focusDescription(data, focus) + comparisonDescription(data, focus) + (selected.length ? ' · 已选 ' + selected.join('、') : '');
  const svg = renderChartSVG(session.current.spec, { ...session.current.size, title: data.title, description });
  const { markup, extraTop } = annotationLayer(session, data, dark, focus, drawing);
  const overlay = selectionMarkup(selectionBounds(session, data.labels, selected), dark) + markup;
  if (extraTop > 0) {
    const { width, height } = session.current.size;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height + extraTop}" viewBox="0 ${-extraTop} ${width} ${height + extraTop}" role="img"><title>${escapeText(data.title)}</title><desc>${escapeText(description)}</desc><rect x="0" y="${-extraTop}" width="${width}" height="${extraTop}" fill="${dark ? '#171717' : '#fff'}"/>${svg}${overlay}</svg>`;
  }
  return overlay ? svg.replace('</svg>', () => overlay + '</svg>') : svg;
}

export interface ChartColumns {
  width: number;
  centers: number[];
}

// 把主图实际使用的列中心交给辅助图，避免窄屏、长标签或换图形时两图错位。
function columns(session: ChartSession): ChartColumns {
  return { width: session.current.size.width, centers: session.chart.scales.x.domain.map((_, index) => columnCenter(session, index)) };
}

/** 报告使用与对话卡片相同的声明和导出流程，无须挂载页面或启动交互。 */
export function renderAgentChartSVG(chart: ChartData, selected: string[], dark = false, size = DEFAULT_SIZE, focus?: ChartFocus, onLayout?: (columns: ChartColumns) => void, drawing?: ChartDrawing): string {
  focus = checkedFocus(chart, focus);
  const session = createChartSession(view(chart, dark, size.width, focus, drawing), { size });
  onLayout?.(columns(session));
  return exportSVG(session, chart, selectedLabels(chart, selected), dark, focus, drawing);
}

interface PlotState {
  chart: ChartData;
  selected: string[];
  focus?: ChartFocus;
}

interface PlotHost {
  element: HTMLElement;
  commit(labels: string[]): void;
  resize(): void;
  onLayout?(columns: ChartColumns): void;
  drawing?: ChartDrawing;
}

let chartId = 0;
const plotAdapter: ViewAdapter<PlotHost, PlotState, boolean> = ({ element, commit, resize, onLayout, drawing }, initial, onDispose) => {
  const { size } = initial;
  let { chart: data, selected, focus } = initial.data;
  let dark = initial.theme;
  const session = createChartSession({ ...view(data, dark, size.width, focus, drawing), brush: { axes: 'x', fill: 'rgba(17,166,143,.10)' } }, { size });
  const { chart } = session;
  const app = new App({ ...size, lazyLayers: true, touchAction: 'pan-y' });
  onDispose(() => {
    app.dispose();
    if (drawing?.annotate) element.style.removeProperty('--annotation-top');
  });
  app.mount(element).use(chart).render();
  const root = app.container!;
  root.style.isolation = 'isolate';
  root.style.outlineOffset = '-2px';
  root.style.cursor = 'crosshair';
  root.tabIndex = 0;
  root.setAttribute('role', 'listbox');
  root.setAttribute('aria-orientation', 'horizontal');
  root.setAttribute('aria-multiselectable', 'true');
  root.setAttribute('aria-description', '左右键浏览，回车选择，按住 Shift 连选，Esc 清除。');

  // 用同一列读数呈现悬停和键盘焦点，避免面积、折线、点三个子层重复报数。
  const tip = document.createElement('div');
  const id = 'agent-column-' + ++chartId + '-';
  tip.setAttribute('role', 'option');
  tip.style.cssText = 'position:absolute;z-index:100000;pointer-events:none;top:8px;max-width:75%;padding:8px 12px;border:1px solid var(--border);border-radius:9px;background:var(--card);color:var(--fg);box-shadow:0 4px 18px #0001;font-size:12px;line-height:1.7;overflow-wrap:anywhere;font-variant-numeric:tabular-nums';
  root.append(tip);
  let active = 0;
  let anchor = 0;
  let press: { id: number; previous: typeof chart.brushSelection } | undefined;
  const hide = () => {
    tip.style.opacity = '0';
  };
  function read(index: number, show = true) {
    active = index;
    const label = data.labels[index];
    const px = columnCenter(session, index);
    const width = session.current.size.width;
    const offset = Math.min(px + 14, width - px + 14, Math.max(8, width - 186)) + 'px';
    tip.style.left = px < width / 2 ? offset : 'auto';
    tip.style.right = px < width / 2 ? 'auto' : offset;
    tip.style.opacity = show ? '1' : '0';
    tip.id = id + index;
    tip.setAttribute('aria-selected', String(selected.includes(label)));
    tip.setAttribute('aria-setsize', String(data.labels.length));
    tip.setAttribute('aria-posinset', String(index + 1));
    const title = document.createElement('strong');
    title.textContent = label;
    const palette = chartColors(dark, focus);
    tip.replaceChildren(
      title,
      ...data.series.map((s, i) => {
        const line = document.createElement('div');
        const dot = document.createElement('span');
        dot.style.color = palette[i];
        dot.setAttribute('aria-hidden', 'true');
        dot.textContent = '● ';
        line.append(dot, s.name + '　' + s.values[index] + data.unit);
        return line;
      }),
    );
    root.setAttribute('aria-activedescendant', tip.id);
  }

  function overlay(markup: string, before?: SVGSVGElement) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:99999;pointer-events:none';
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = markup;
    root.insertBefore(svg, before ?? null);
    return svg;
  }

  let annotation: SVGSVGElement | undefined;
  let segments: SVGSVGElement | undefined;
  function release() {
    if (!press) return;
    if (segments) segments.style.visibility = '';
    const { id } = press;
    press = undefined;
    const el = app.observer.renderer.el;
    if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
  }
  onDispose(release);
  function restoreSelection() {
    release();
    chart.clearBrush();
    segments?.remove();
    segments = undefined;
    const ranges = selectionBounds(session, data.labels, selected);
    if (ranges.length > 1) {
      // 引擎刷选只支持一个矩形。非连续选区与导出共用分段标记，下一次手势仍由引擎处理。
      segments = overlay(selectionMarkup(ranges, dark), annotation);
    } else if (ranges.length) {
      const { left, right, y, height } = ranges[0];
      const mid = y + height / 2;
      if (chart.startBrush(left, mid)) {
        chart.brushTo(right, mid);
        chart.endBrush();
      }
    }
    tip.setAttribute('aria-selected', String(selected.includes(data.labels[active])));
    app.render();
  }
  function toggle() {
    anchor = active;
    const label = data.labels[active];
    commit(selected.length === 1 && selected[0] === label ? [] : [label]);
  }
  onDispose(() => {
    root.onfocus = root.onblur = root.onkeydown = root.onpointermove = root.onpointerleave = root.onpointerdown = null;
  });
  root.onfocus = () => read(active, !press);
  root.onblur = hide;
  root.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const last = data.labels.length - 1;
    switch (event.key) {
      case 'Home':
        active = 0;
        break;
      case 'End':
        active = last;
        break;
      case 'ArrowLeft':
        active = Math.max(0, active - 1);
        break;
      case 'ArrowRight':
        active = Math.min(last, active + 1);
        break;
      case 'Enter':
      case ' ':
        toggle();
        break;
      case 'Escape':
        commit([]);
        break;
      default:
        return;
    }
    event.preventDefault();
    if (event.shiftKey && event.key.startsWith('Arrow')) commit(data.labels.slice(Math.min(anchor, active), Math.max(anchor, active) + 1));
    else anchor = active;
    read(active, event.key !== 'Escape');
  };

  const hit = (event: PointerEvent) => {
    const [x, y] = app.observer.renderer.position([event.clientX, event.clientY]);
    return Number(chart.hitTest(x, y)?.datum.i ?? -1);
  };
  root.onpointermove = (event) => {
    if (press || isSecondaryTouch(event)) return;
    const index = hit(event);
    if (index === -1) hide();
    else if (index !== active || tip.style.opacity === '0') read(index);
  };
  root.onpointerleave = hide;
  root.onpointerdown = (event) => {
    if (press || event.button !== 0 || isSecondaryTouch(event)) return;
    const index = hit(event);
    if (index === -1) return;
    press = { id: event.pointerId, previous: chart.brushSelection };
    if (segments) segments.style.visibility = 'hidden';
    // 让离开图框后的拖动继续走引擎事件层，由插件将选区裁到绘图区。
    if (event.isTrusted) app.observer.renderer.el.setPointerCapture(event.pointerId);
    read(index, false);
  };
  // 在插件之后绑定，松手时用已提交的刷选结果区分点击和拖动。
  const unbind = bindPointerEnd(app.interaction, chart.name, {
    pointerId: () => press?.id,
    cancel: release,
    end() {
      if (!press) return;
      const { previous } = press;
      press = undefined;
      const selection = chart.brushSelection;
      if (selection === previous) return toggle();
      const indices = new Set(selection?.keys.map((key) => chart.rowOf(key)?.i));
      commit(data.labels.filter((_, i) => indices.has(i)));
    },
  });
  onDispose(unbind);

  function describe() {
    onLayout?.(columns(session));
    root.setAttribute('aria-label', data.title + focusDescription(data, focus) + comparisonDescription(data, focus));
    annotation?.remove();
    annotation = undefined;
    const { markup, extraTop } = annotationLayer(session, data, dark, focus, drawing);
    if (drawing?.annotate) {
      root.style.overflow = extraTop ? 'visible' : 'hidden';
      element.style.setProperty('--annotation-top', extraTop + 'px');
    }
    if (!markup) return;
    annotation = overlay(markup);
    if (extraTop) annotation.style.overflow = 'visible';
  }
  describe();
  read(0, false);
  const observer = new ResizeObserver(resize);
  onDispose(() => observer.disconnect());
  observer.observe(element);
  return {
    update(next, previous) {
      const { chart: nextChart } = next.data;
      const { size, theme } = next;
      // 单独同步选区时沿用当前标度、焦点与键盘连选锚点。
      const resized = size.width !== previous.size.width || size.height !== previous.size.height;
      const reflow = resized || theme !== previous.theme || nextChart !== previous.data.chart;
      if (reflow) {
        // 补丁整体替换 data、channels 和 children，切换柱图与多系列折线时不会混用字段。
        session.update(view(nextChart, theme, size.width, next.data.focus, drawing), { size });
        if (resized) app.resize(size.width, size.height);
        active = Math.max(0, nextChart.labels.indexOf(data.labels[active]));
        anchor = active;
        data = nextChart;
        dark = theme;
        focus = next.data.focus;
        describe();
      }
      selected = next.data.selected;
      restoreSelection();
      if (reflow) read(active, document.activeElement === root);
    },
    exportSVG: () => exportSVG(session, data, selected, dark, focus, drawing),
  };
};

export function mountAgentChart(host: HTMLElement, data: ChartData, dark: boolean, onSelect: (labels: string[]) => void, onLayout?: PlotHost['onLayout'], drawing?: ChartDrawing) {
  // 查看表格时图层被隐藏，导出和主题切换仍沿用最后一次可见尺寸。
  const measure = (fallback = DEFAULT_SIZE) => {
    const { clientWidth, clientHeight } = host;
    return clientWidth && clientHeight ? { width: Math.max(160, clientWidth), height: Math.max(100, clientHeight) } : fallback;
  };

  function select(labels: string[]) {
    const current = mounted.current.data;
    mounted.update({ data: { ...current, selected: selectedLabels(current.chart, labels) } });
  }

  function commit(labels: string[]) {
    select(labels);
    onSelect([...mounted.current.data.selected]);
  }

  function resize() {
    if (!mounted.disposed) mounted.update({ size: measure(mounted.current.size) });
  }
  const state: PlotState = { chart: data, selected: [] };
  const mounted = mountView({ element: host, commit, resize, onLayout, drawing }, plotAdapter, { data: state, size: measure(), theme: dark });
  return {
    update(next: ChartData, theme: boolean, selection = mounted.current.data.selected, focus?: ChartFocus) {
      // 显式更新总是重新排版，支持调用方在原对象上修改数据。
      mounted.update({ data: { chart: { ...next }, selected: selectedLabels(next, selection), focus: checkedFocus(next, focus) }, size: measure(mounted.current.size), theme });
    },
    select,
    svg: mounted.exportSVG,
    dispose: mounted.dispose,
  };
}
