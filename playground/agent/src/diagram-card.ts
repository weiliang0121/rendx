import { mountView } from '@weiliang0121/rendx-runtime';

import { cloneTemplate } from './card';
import { diagramData, diagramNames, diagramTable } from './diagram-spec';
import { saveSvg } from './save-svg';

import type { MountedView } from '@weiliang0121/rendx-runtime';
import type { DiagramSpec, DiagramView } from './protocol';
import type { ChartAction } from './session';
import type { DiagramData, diagramAdapter } from './views/diagram';

function connections(spec: DiagramSpec) {
  const { headers, rows } = diagramTable(spec);
  const table = document.createElement('table');
  table.setAttribute('aria-label', spec.title);
  const head = table.createTHead().insertRow();
  for (const name of headers) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = name;
    head.append(cell);
  }
  const body = table.createTBody();
  for (const values of rows) {
    const row = body.insertRow();
    for (const value of values) row.insertCell().textContent = value;
  }
  return table;
}

export function addDiagram(parent: HTMLElement, initial: DiagramView, emit: (action: ChartAction) => void, dark: boolean) {
  const element = document.createElement('section');
  element.className = 'visual';
  element.dataset.detail = 'single';
  const panel = cloneTemplate('chart-panel');
  panel.className = 'main-panel diagram-panel';
  panel.querySelector('.card-foot')!.remove();
  const host = panel.querySelector<HTMLElement>('.plot')!;
  host.classList.add('diagram-host');
  host.tabIndex = 0;
  host.setAttribute('role', 'region');
  const table = panel.querySelector<HTMLElement>('.data')!;
  const toggle = panel.querySelector<HTMLButtonElement>('.table-toggle')!;
  const download = panel.querySelector<HTMLButtonElement>('.download')!;
  element.append(panel);
  parent.append(element);

  let spec = initial.diagram;
  let adapter: typeof diagramAdapter | undefined;
  let mounted: MountedView<DiagramData> | undefined;
  let disposed = false;
  const fit = document.createElement('button');
  fit.type = 'button';
  fit.className = 'diagram-fit';
  fit.hidden = true;
  toggle.before(fit);

  function reflectFit() {
    const compact = host.classList.contains('fit');
    fit.hidden = host.hidden || !mounted || (compact ? mounted.current.size.width <= host.clientWidth : host.scrollWidth <= host.clientWidth);
    fit.textContent = compact ? '放大查看' : '适应宽度';
  }
  fit.onclick = () => {
    host.classList.toggle('fit');
    host.scrollTo(0, 0);
    reflectFit();
  };
  const observer = new ResizeObserver(reflectFit);
  observer.observe(host);

  async function draw() {
    try {
      if (!adapter) {
        host.textContent = '正在加载配图…';
        const module = await import('./views/diagram');
        // 等待期间可能已换图、切换主题或跳转回放。只挂载一次，读取最新状态。
        if (disposed || adapter) return;
        adapter = module.diagramAdapter;
      }
      const data = diagramData(spec);
      data.options.theme = { colors: { background: dark ? '#171717' : '#ffffff' } };
      const theme = dark ? 'dark' : 'light';
      if (mounted) mounted.update({ data, theme });
      else {
        host.replaceChildren();
        mounted = mountView(host, adapter, { data, size: { width: 1, height: 1 }, theme });
      }
      // 布局完成后按原始尺寸导出，页面上的缩放和滚动只由 CSS 处理。
      const svg = host.querySelector('svg')!;
      const { width, height } = svg.viewBox.baseVal;
      mounted.update({ size: { width, height } });
      svg.querySelector('title')!.textContent = spec.title;
      host.style.setProperty('--diagram-width', width + 'px');
      download.disabled = false;
      reflectFit();
    } catch {
      if (disposed) return;
      mounted?.dispose();
      mounted = undefined;
      fit.hidden = true;
      download.disabled = true;
      host.textContent = '配图加载失败，可通过「查看数据」阅读连接关系。';
    }
  }

  function showTable(open: boolean) {
    table.hidden = !open;
    host.hidden = open;
    reflectFit();
    toggle.setAttribute('aria-pressed', String(open));
    toggle.title = open ? '返回配图' : '查看数据';
    toggle.setAttribute('aria-label', toggle.title);
  }

  function replace(view: DiagramView) {
    if (disposed) return;
    spec = view.diagram;
    panel.querySelector('h2')!.textContent = spec.title;
    const counts = spec.kind === 'sequence' ? [spec.nodes.length + ' 个参与者', spec.edges.length + ' 条消息'] : [spec.nodes.length + ' 个节点', spec.edges.length + ' 条连线'];
    panel.querySelector('.subtitle')!.textContent = [diagramNames[spec.kind], ...counts].join(' · ');
    table.replaceChildren(connections(spec));
    host.classList.remove('fit');
    showTable(false);
    host.setAttribute('aria-label', spec.title);
    host.scrollTo(0, 0);
    download.disabled = true;
    void draw();
  }

  toggle.onclick = () => emit({ type: 'table', open: !host.hidden, panel: 'main' });
  download.onclick = () => {
    if (!mounted) return;
    saveSvg(mounted.exportSVG(), spec.title);
    emit({ type: 'export', panel: 'main' });
  };
  replace(initial);
  return {
    element,
    replace,
    showTable,
    setTheme(next: boolean) {
      if (disposed || dark === next) return;
      dark = next;
      if (mounted) void draw();
    },
    dispose() {
      disposed = true;
      observer.disconnect();
      fit.onclick = toggle.onclick = download.onclick = null;
      mounted?.dispose();
      element.remove();
    },
  };
}
