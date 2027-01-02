import { mountView } from '@weiliang0121/rendx-runtime';

import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { chartColors, mountAgentChart } from './chart';
import { mountDispatch } from './dispatch';
import { DEFAULT_PERCENT, orderChart, orders, splitOrders } from './protocol';
import { saveSvg } from './save-svg';
import { miniChartAdapter } from './views/mini-chart';

import type { MiniChartSpec } from '@weiliang0121/rendx-mini-chart';
import type { MountedView, ViewAdapter, ViewTheme } from '@weiliang0121/rendx-runtime';
import type { DiagramData } from './views/diagram';

const get = (id: string) => document.getElementById(id)!;
const size = (host: HTMLElement) => ({ width: host.clientWidth || 1, height: host.clientHeight || 1 });
const theme = (): ViewTheme => (dark ? 'dark' : 'light');
const week = orders.map((row) => row.day);
const daily = orderChart('daily', week, 'area');
const periods: Record<'week' | 'work' | 'weekend', string[]> = { week: [], work: week.slice(0, 5), weekend: week.slice(5) };
const routeHost = get('route');
const saveRoute = get('save-route') as HTMLButtonElement;
let dark = themeState().dark;
let percent = DEFAULT_PERCENT;
let rows = orders;
const sum = (key: 'App' | 'Web' | 'total') => rows.reduce((n, row) => n + row[key], 0);
let total = sum('total');
let generation = 0;
let route: { sync(): void; svg(): string; dispose(): void } | undefined;

mountThemeToggle(document.querySelector('.topbar-end'));
for (const button of document.querySelectorAll<HTMLButtonElement>('.save')) {
  button.append((get('download-icon') as HTMLTemplateElement).content.cloneNode(true));
  button.title = button.getAttribute('aria-label')!;
}

const chart = mountAgentChart(get('plot'), daily, dark, showSelection);
get('save-chart').onclick = () => saveSvg(chart.svg(), daily.title);

function mountResponsive<Data>(host: HTMLElement, adapter: ViewAdapter<HTMLElement, Data>, data: Data, reflow?: (width: number, previous: number) => Data | undefined) {
  const responsive: ViewAdapter<HTMLElement, Data> = (element, initial, onDispose) => {
    const observer = new ResizeObserver(() => {
      if (view.disposed || !element.clientWidth || !element.clientHeight) return;
      const next = size(element);
      view.update({ size: next, data: reflow?.(next.width, view.current.size.width) });
    });
    onDispose(() => observer.disconnect());
    observer.observe(element);
    return adapter(element, initial, onDispose);
  };
  const view: MountedView<Data> = mountView(host, responsive, { data, size: size(host), theme: theme() });
  return view;
}

function channel(key: 'App' | 'Web', index: number) {
  const id = key.toLowerCase();
  const host = get(id + '-chart');
  function spec(): MiniChartSpec {
    const values = rows.map((row) => row[key]);
    const color = chartColors(dark)[index];
    const label = key + ' 订单 · ' + rows.map((row) => row.day + ' ' + row[key] + ' 单').join('，');
    return values.length === 1 ? { type: 'progress', value: values[0] / total, fill: color, label } : { type: 'area', values, domain: [0, 100], stroke: color, strokeWidth: 2, fill: color, fillOpacity: 0.14, label };
  }
  const view = mountResponsive(host, miniChartAdapter, spec());
  get('save-' + id).onclick = () => saveSvg(view.exportSVG(), key + ' 渠道订单');
  return {
    sync() {
      const count = sum(key);
      get(id + '-total').textContent = String(count);
      get(id + '-share').textContent = ((count / total) * 100).toFixed(1) + '%';
      host.classList.toggle('share', rows.length === 1);
      view.update({ data: spec(), theme: theme(), size: size(host) });
    },
    dispose: view.dispose,
  };
}

const channels = [channel('App', 0), channel('Web', 1)];
const periodButtons = get('period').querySelectorAll<HTMLButtonElement>('button');
for (const button of periodButtons) {
  button.onclick = () => {
    const days = periods[button.dataset.period as keyof typeof periods];
    chart.select(days);
    showSelection(days);
  };
}
function showSelection(days: string[]) {
  rows = days.length ? orders.filter((row) => days.includes(row.day)) : orders;
  total = sum('total');
  get('total').textContent = String(total);
  get('range').textContent = rows.length === week.length ? '整周' : rows.length > 3 ? rows[0].day + ' 至 ' + rows[rows.length - 1].day : rows.map((row) => row.day).join('、');
  for (const button of periodButtons) {
    const labels = periods[button.dataset.period as keyof typeof periods];
    button.setAttribute('aria-pressed', String(labels.length ? rows.length === labels.length && rows.every((row) => labels.includes(row.day)) : rows.length === week.length));
  }
  channels.forEach((item) => item.sync());
  route?.sync();
}

function dispatch() {
  const scene = mountDispatch(routeHost, splitOrders(total, percent), dark, (value) => {
    percent = value;
  });
  get('hint').textContent = '拖动中间的分流点，或用方向键微调一号仓比例。切换到订单流程可查看分配结果。';
  return { sync: () => scene.update(splitOrders(total, percent), dark), svg: scene.svg, dispose: scene.dispose };
}

function flow(vertical: boolean): DiagramData {
  const { first, second } = splitOrders(total, percent);
  return {
    source: ['flowchart ' + (vertical ? 'TD' : 'LR'), 'A[App] --> C[订单汇总]', 'B[Web] --> C', 'C --> D[一号仓]', 'C --> E[二号仓]'].join('\n'),
    options: {
      theme: { padding: 6, nodeGap: 20, rankGap: vertical ? 32 : 90, colors: { background: dark ? '#171717' : '#ffffff' } },
      architecture: {
        nodes: {
          A: { detail: sum('App') + ' 单' },
          B: { detail: sum('Web') + ' 单' },
          C: { detail: total + ' 单', tone: 'primary' },
          D: { detail: first + ' 单 · ' + percent + '%', tone: 'primary' },
          E: { detail: second + ' 单 · ' + (100 - percent) + '%' },
        },
      },
    },
  };
}

async function diagram(token: number) {
  const { diagramAdapter } = await import('./views/diagram');
  if (token !== generation) return;
  const vertical = (width: number) => width < 590;
  const view = mountResponsive(routeHost, diagramAdapter, flow(vertical(routeHost.clientWidth)), (width, previous) => (vertical(width) === vertical(previous) ? undefined : flow(vertical(width))));
  get('hint').textContent = '流程图按所选日期和当前分流比例生成。切回仓库分流可继续调整。';
  return {
    sync: () => view.update({ data: flow(vertical(view.current.size.width)), theme: theme() }),
    svg: view.exportSVG,
    dispose: view.dispose,
  };
}

const modes = get('mode').querySelectorAll<HTMLButtonElement>('button');
async function switchMode(mode: string) {
  const token = ++generation;
  route?.dispose();
  route = undefined;
  routeHost.dataset.mode = mode;
  saveRoute.disabled = true;
  for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  get('hint').textContent = '正在加载流程图…';
  try {
    if (mode === 'dispatch') route = dispatch();
    else {
      const next = await diagram(token);
      if (token !== generation) return next?.dispose();
      route = next;
    }
    saveRoute.disabled = !route;
  } catch {
    if (token === generation) get('hint').textContent = '视图加载失败，点击上方视图名称重试。';
  }
}
for (const button of modes)
  button.onclick = () => {
    if (!route || routeHost.dataset.mode !== button.dataset.mode) void switchMode(button.dataset.mode!);
  };
saveRoute.onclick = () => {
  if (route) saveSvg(route.svg(), routeHost.dataset.mode === 'diagram' ? '订单流程' : '仓库分流');
};

showSelection([]);
void switchMode('dispatch');
const off = onThemeChange((state) => {
  dark = state.dark;
  chart.update(daily, dark);
  channels.forEach((item) => item.sync());
  route?.sync();
});
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  generation++;
  off();
  chart.dispose();
  channels.forEach((item) => item.dispose());
  route?.dispose();
});
