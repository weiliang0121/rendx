import { chartTheme } from './chart-theme';

import type { App } from '@weiliang0121/rendx-engine';
import type { ChartLayoutDiagnostic, ChartPlugin, ChartTheme, PreparedChartRequest, ResolvedChartRequest, chartFromSpec, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

export interface DemoOptions {
  title: string;
  choices: string[];
}

export type PrepareDemo = (choice: string, theme: ChartTheme) => PreparedChartRequest;

interface DemoHost {
  App: typeof App;
  chartFromSpec: typeof chartFromSpec;
  renderChartSVG: typeof renderChartSVG;
  onSize?: (width: number, height: number) => void;
}

const messages: Record<ChartLayoutDiagnostic['code'], string> = {
  'axis-labels-rotated': '标签已斜排',
  'axis-labels-thinned': '已减少标签',
  'axis-labels-overlap': '标签可能重叠',
  'legend-columns-changed': '已调整图例列数',
  'legend-moved': '已移动图例',
};

// 表格与导出共用当前画布的解析结果，保留列名和原始数值，便于逐行对照源码。
function showRows(table: HTMLTableElement, rows: ResolvedChartRequest['spec']['data']) {
  table.replaceChildren();
  if (!rows.length) {
    table.createCaption().textContent = '没有符合条件的记录';
    return;
  }
  const visible = rows.slice(0, 100);
  const columns = new Set(visible.flatMap((row) => Object.keys(row)));
  const header = table.createTHead().insertRow();
  for (const name of columns) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = name;
    header.append(cell);
  }
  const body = table.createTBody();
  for (const row of visible) {
    const line = body.insertRow();
    for (const name of columns) {
      const value = row[name];
      const cell = line.insertCell();
      const raw = String(value ?? '—');
      cell.textContent = typeof value === 'number' && !Number.isInteger(value) ? String(Number(value.toPrecision(6))) : raw;
      if (raw !== cell.textContent) cell.title = raw;
    }
  }
  if (rows.length > 100) table.createCaption().textContent = `共 ${rows.length} 行，显示前 100 行`;
}

/** 参数变化时重新准备请求。拖动分栏只重算布局，保留已变换的数据。 */
export function mountChartDemo(container: HTMLElement, { title, choices }: DemoOptions, prepare: PrepareDemo, host: DemoHost) {
  const c = chartTheme();
  const theme: ChartTheme = { base: c.dark ? 'dark' : 'light', background: c.paper, foreground: c.ink, muted: c.muted, axis: c.axis, grid: c.grid, palette: c.series, fontFamily: 'system-ui, sans-serif' };
  const root = document.createElement('div');
  root.className = 'chart-demo';
  root.innerHTML = `
    <div class="chart-demo-head"><strong></strong><div class="chart-modes" role="group" aria-label="图表参数"></div></div>
    <div class="chart-stage">
      <div class="chart-plot"></div>
      <div class="chart-rows" hidden><table></table></div>
      <p role="alert" hidden></p>
    </div>
    <div class="chart-demo-foot">
      <button type="button" class="btn" data-table></button>
      <label><input type="checkbox" /> 320 px</label>
      <span aria-live="polite"></span>
      <button type="button" class="btn" data-download>导出 SVG</button>
    </div>`;
  root.querySelector('strong')!.textContent = title;
  const modes = root.querySelector<HTMLElement>('.chart-modes')!;
  const stage = root.querySelector<HTMLElement>('.chart-stage')!;
  const plot = root.querySelector<HTMLElement>('.chart-plot')!;
  const rows = root.querySelector<HTMLElement>('.chart-rows')!;
  const table = root.querySelector('table')!;
  table.setAttribute('aria-label', title + '结果表');
  const error = root.querySelector('p')!;
  const changes = root.querySelector('span')!;
  const narrow = root.querySelector('input')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-table]')!;
  const download = root.querySelector<HTMLButtonElement>('[data-download]')!;
  let app: App | undefined;
  let request: PreparedChartRequest | undefined;
  let result: ResolvedChartRequest | undefined;
  let active: ChartPlugin | undefined;

  function displayError(reason: unknown) {
    result = undefined;
    plot.hidden = rows.hidden = true;
    error.hidden = false;
    error.textContent = reason instanceof Error ? reason.message : String(reason);
    changes.textContent = '';
    toggle.textContent = '查看数据';
    toggle.disabled = download.disabled = true;
    host.onSize?.(0, 0);
  }

  function showTable(open: boolean) {
    rows.hidden = !open;
    plot.hidden = open;
    narrow.parentElement!.hidden = open || stage.clientWidth <= 320;
    changes.textContent = open ? '' : [...new Set(result?.diagnostics?.map(({ code }) => messages[code]))].join(' · ');
    toggle.textContent = open ? '返回图表' : `查看数据 · ${result?.spec.data.length ?? 0} 行`;
    if (open && result) showRows(table, result.spec.data);
  }

  function layout() {
    if (!request || !stage.clientWidth || !stage.clientHeight) return;
    const width = narrow.checked ? Math.min(320, stage.clientWidth) : stage.clientWidth;
    const height = stage.clientHeight;
    if (result?.size.width === width && result.size.height === height) {
      narrow.parentElement!.hidden = !rows.hidden || stage.clientWidth <= 320;
      return;
    }
    try {
      const next = request.layout({ width, height });
      const chart = host.chartFromSpec(next.spec);
      if (!app) app = new host.App({ width, height, lazyLayers: true }).mount(plot);
      if (active) app.unuse(active);
      if (width !== app.cfg.width || height !== app.cfg.height) app.resize(width, height);
      active = chart;
      app.use(chart).render();
      result = next;
      error.hidden = true;
      toggle.disabled = download.disabled = false;
      showTable(!rows.hidden);
      host.onSize?.(width, height);
    } catch (reason) {
      displayError(reason);
    }
  }

  function select(choice: string) {
    for (const button of modes.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.textContent === choice));
    result = undefined;
    request = undefined;
    try {
      request = prepare(choice, theme);
      layout();
    } catch (reason) {
      displayError(reason);
    }
  }

  for (const choice of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = choice;
    button.onclick = () => select(choice);
    modes.append(button);
  }
  narrow.onchange = layout;
  toggle.onclick = () => showTable(!!rows.hidden);
  download.onclick = () => {
    if (!result) return;
    const link = document.createElement('a');
    link.download = title + '.svg';
    link.href = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(host.renderChartSVG(result.spec, result.size));
    link.click();
  };

  container.append(root);
  select(choices[0]);
  const observer = new ResizeObserver(layout);
  observer.observe(stage);
  return {
    dispose() {
      observer.disconnect();
      app?.dispose();
      root.remove();
    },
  };
}
