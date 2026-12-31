import { createChartSession, estimateTextWidth, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';
import { App, bindPointerEnd, isSecondaryTouch } from '@weiliang0121/rendx-engine';

import type { ChartLayerSpec, ChartRequest, ChartSession } from '@weiliang0121/rendx-chart-plugin';
import type { ChartData } from './protocol';

export const chartColors = (dark: boolean): string[] => (dark ? ['#49d2bd', '#ffbc5c', '#91aaff', '#f791b2'] : ['#099b87', '#e59a30', '#5b78d5', '#ce5780']);

function view({ labels, series, mark }: ChartData, dark: boolean, width: number): ChartRequest {
  const palette = chartColors(dark);
  const background = dark ? '#171717' : '#ffffff';
  const values = series.flatMap((s) => s.values);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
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
    const layers = series.map((_, i) => ({ channels: { y: y('v' + i) }, color: palette[i] }));
    if (mark === 'area') for (const { channels, color } of layers) children.push({ type: 'area', channels, options: { fill: color + '26' } });
    for (const { channels, color } of layers) children.push({ type: 'line', channels, options: { stroke: color, strokeWidth: 2.5 } });
    for (const { channels, color } of layers) children.push({ type: 'point', channels, options: { r: column < 16 ? 2.4 : 4.2, fill: color, stroke: background, strokeWidth: 1.6 } });
  }
  return {
    data: bar ? ticks.flatMap((label, i) => series.map((s, j) => ({ label, i, group: j, value: s.values[i] }))) : ticks.map((label, i) => ({ label, i, ...Object.fromEntries(series.map((s, j) => ['v' + j, s.values[i]])) })),
    channels: bar ? { x: { field: 'label', scale: { type: 'band', paddingInner: gap, paddingOuter: gap / 2 } }, y: y('value'), color: 'group' } : { x: { field: 'label', scale: { type: 'point', padding: 0.5 } } },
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

function columnCenter(session: ChartSession, index: number) {
  const scale = session.chart.scales.x;
  return (session.current.spec.plot.x ?? 0) + scale.map(scale.domain[index]);
}

function selectionBounds(session: ChartSession, labels: string[], selected: string[]) {
  const { y = 0, height } = session.current.spec.plot;
  // 轴标签可能已被缩写。用原始标签找到列号，再从同一次排版的标度取列中心。
  const pad = session.chart.scales.x.step!() * 0.46;
  const left = columnCenter(session, labels.indexOf(selected[0])) - pad;
  const right = columnCenter(session, labels.indexOf(selected[selected.length - 1])) + pad;
  return { left, right, y, height };
}

function exportSVG(session: ChartSession, data: ChartData, selected: string[], dark: boolean) {
  const names = data.series.map((s) => s.name).join('、');
  const description = names + (data.unit ? '（' + data.unit + '）' : '') + (selected.length ? ' · 已选 ' + selected.join('、') : '');
  const svg = renderChartSVG(session.current.spec, { ...session.current.size, title: data.title, description });
  if (!selected.length) return svg;
  const { left, right, y, height } = selectionBounds(session, data.labels, selected);
  const overlay = `<rect x="${left}" y="${y}" width="${right - left}" height="${height}" fill="#11a68f" fill-opacity="0.1" stroke="${chartColors(dark)[0]}"/>`;
  return svg.replace('</svg>', overlay + '</svg>');
}

/** 报告使用与对话卡片相同的声明和导出流程，无须挂载页面或启动交互。 */
export function renderAgentChartSVG(chart: ChartData, selected: string[], dark = false, size = DEFAULT_SIZE): string {
  const session = createChartSession(view(chart, dark, size.width), { size });
  return exportSVG(session, chart, selectedLabels(chart, selected), dark);
}

let chartId = 0;
export function mountAgentChart(host: HTMLElement, data: ChartData, dark: boolean, onSelect: (labels: string[]) => void) {
  // 查看表格时图层被隐藏，导出和主题切换仍沿用最后一次可见尺寸。
  let measured = DEFAULT_SIZE;
  const measure = () => {
    if (host.clientWidth && host.clientHeight) measured = { width: Math.max(160, host.clientWidth), height: Math.max(100, host.clientHeight) };
    return measured;
  };
  const size = measure();
  const session = createChartSession({ ...view(data, dark, size.width), brush: { axes: 'x', fill: 'rgba(17,166,143,.10)' } }, { size });
  const { chart } = session;
  const app = new App({ ...size, lazyLayers: true, touchAction: 'pan-y' }).mount(host);
  app.use(chart).render();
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
  let selected: string[] = [];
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
    const palette = chartColors(dark);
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

  function select(labels: string[]) {
    press = undefined;
    selected = selectedLabels(data, labels);
    chart.clearBrush();
    if (selected.length) {
      const { left, right, y, height } = selectionBounds(session, data.labels, selected);
      const mid = y + height / 2;
      if (chart.startBrush(left, mid)) {
        chart.brushTo(right, mid);
        chart.endBrush();
      }
    }
    tip.setAttribute('aria-selected', String(selected.includes(data.labels[active])));
    app.render();
  }
  function commit(labels: string[]) {
    select(labels);
    onSelect([...selected]);
  }
  function toggle() {
    anchor = active;
    const label = data.labels[active];
    commit(selected.length === 1 && selected[0] === label ? [] : [label]);
  }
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
    // 让离开图框后的拖动继续走引擎事件层，由插件将选区裁到绘图区。
    if (event.isTrusted) app.observer.renderer.el.setPointerCapture(event.pointerId);
    read(index, false);
  };
  // 在插件之后绑定，松手时用已提交的刷选结果区分点击和拖动。
  const unbind = bindPointerEnd(app.interaction, chart.name, {
    pointerId: () => press?.id,
    cancel: () => {
      press = undefined;
    },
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

  function update(next: ChartData, nextDark: boolean, selection = selected) {
    const size = measure();
    // 补丁整体替换 data、channels 和 children，切换柱图与多系列折线时不会混用字段。
    session.update(view(next, nextDark, size.width), { size });
    if (size.width !== app.cfg.width || size.height !== app.cfg.height) app.resize(size.width, size.height);
    active = Math.max(0, next.labels.indexOf(data.labels[active]));
    anchor = active;
    data = next;
    dark = nextDark;
    root.setAttribute('aria-label', data.title);
    select(selection);
    read(active, document.activeElement === root);
  }
  root.setAttribute('aria-label', data.title);
  read(0, false);
  const observer = new ResizeObserver(() => {
    const { width, height } = measure();
    if (width !== app.cfg.width || height !== app.cfg.height) update(data, dark);
  });
  observer.observe(host);
  return {
    update,
    select,
    svg: () => exportSVG(session, data, selected, dark),
    dispose() {
      observer.disconnect();
      unbind();
      app.dispose();
    },
  };
}
