import { chartColors, mountAgentChart } from './chart';
import markup from './card.html?raw';
import { DEFAULT_PERCENT, dispatchData, orderTotal, relatedChart } from './protocol';
import type { ChartData, View } from './protocol';
import type { ChartAction } from './session';
import type { mountDispatch } from './dispatch';

// 只解析随模块打包的固定模板。会话中的所有文字均通过 textContent 写入。
const templates = document.createElement('template');
templates.innerHTML = markup;

function cloneTemplate(id: 'chart-panel' | 'order-modes') {
  const template = templates.content.querySelector<HTMLTemplateElement>('#' + id)!;
  return template.content.firstElementChild!.cloneNode(true) as HTMLElement;
}

function tableOf(chart: ChartData) {
  const table = document.createElement('table');
  table.setAttribute('aria-label', chart.title);
  const head = table.createTHead().insertRow();
  for (const name of ['分类', ...chart.series.map((item) => item.name)]) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = name;
    head.append(cell);
  }
  const body = table.createTBody();
  chart.labels.forEach((label, i) => {
    const row = body.insertRow();
    row.insertCell().textContent = label;
    for (const series of chart.series) row.insertCell().textContent = series.values[i].toLocaleString('zh-CN', { maximumFractionDigits: 15 });
  });
  return table;
}

type Emit = (action: ChartAction) => void;
function saveSvg(svg: string, title: string) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = title + '.svg';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function mountPlot(parent: HTMLElement, chart: ChartData, panel: 'main' | 'related', emit: Emit, dark: boolean) {
  const card = cloneTemplate('chart-panel');
  card.className = panel + '-panel';
  const plot = card.querySelector<HTMLElement>('.plot')!;
  const table = card.querySelector<HTMLElement>('.data')!;
  const toggle = card.querySelector<HTMLButtonElement>('.table-toggle')!;
  const hint = card.querySelector<HTMLElement>('.chart-hint')!;
  const legend = card.querySelector<HTMLElement>('.legend')!;
  const subtitle = card.querySelector<HTMLElement>('.subtitle')!;
  parent.append(card);
  const instance = mountAgentChart(plot, chart, dark, (labels) => emit({ type: 'select', labels, panel }));
  function colors() {
    const palette = chartColors(dark);
    legend.replaceChildren(
      ...chart.series.map((s, i) => {
        const label = document.createElement('span');
        label.style.setProperty('--swatch', palette[i]);
        label.textContent = s.name;
        return label;
      }),
    );
  }
  function content() {
    card.querySelector('h2')!.textContent = chart.title;
    table.replaceChildren(tableOf(chart));
    colors();
  }
  function reflectSelection(labels: string[]) {
    hint.textContent = labels.length ? '已选 ' + labels.length + ' 项' : '点选单项，或拖动框选';
    Array.from(table.querySelectorAll('tbody tr')).forEach((row, i) => row.classList.toggle('selected', labels.includes(chart.labels[i])));
    if (panel === 'related') {
      const days = labels.length ? labels : chart.labels;
      const parts = chart.series.map((row) => {
        const sum = row.values.reduce((a, n, i) => (days.includes(chart.labels[i]) ? a + n : a), 0);
        return row.name + ' ' + sum + ' ' + chart.unit;
      });
      subtitle.textContent = parts.join(' · ');
    }
  }
  content();
  function showTable(open: boolean) {
    table.hidden = !open;
    plot.hidden = !table.hidden;
    toggle.setAttribute('aria-pressed', String(!table.hidden));
    toggle.title = table.hidden ? '查看数据' : '返回图表';
    toggle.setAttribute('aria-label', toggle.title);
    hint.hidden = !table.hidden;
  }
  toggle.onclick = () => emit({ type: 'table', panel, open: !!table.hidden });
  card.querySelector<HTMLButtonElement>('.download')!.onclick = () => {
    saveSvg(instance.svg(), chart.title);
    emit({ type: 'export', panel });
  };
  return {
    card,
    subtitle,
    select(labels: string[], origin?: 'main' | 'related') {
      if (origin !== panel) instance.select(labels);
      reflectSelection(labels);
    },
    replace(next: ChartData, labels: string[]) {
      showTable(false);
      instance.update(next, dark, labels);
      chart = next;
      content();
      reflectSelection(labels);
    },
    showTable,
    setTheme(next: boolean) {
      dark = next;
      instance.update(chart, dark);
      colors();
    },
    dispose() {
      instance.dispose();
      card.remove();
    },
  };
}

// 场景只在用户打开模拟时加载。回放跳转、切换模式及销毁都可能发生在模块到达之前。
function mountScene(parent: HTMLElement, view: View, percent: number, emit: Emit, dark: boolean) {
  const card = cloneTemplate('chart-panel');
  card.className = 'dispatch-panel';
  card.querySelector('h2')!.textContent = '订单分流模拟';
  const subtitle = card.querySelector<HTMLElement>('.subtitle')!;
  card.querySelector('.table-toggle')!.remove();
  card.querySelector('.data')!.remove();
  card.querySelector('.card-foot')!.remove();
  const host = card.querySelector<HTMLElement>('.plot')!;
  host.className = 'dispatch-host';
  const download = card.querySelector<HTMLButtonElement>('.download')!;
  download.disabled = true;
  parent.append(card);
  let data = dispatchData(view, percent);
  let scene: ReturnType<typeof mountDispatch> | undefined;
  let disposed = false;
  void import('./dispatch')
    .then(({ mountDispatch }) => {
      if (disposed) return;
      scene = mountDispatch(host, data, dark, (value) => emit({ type: 'detail', detail: { type: 'dispatch', percent: value } }));
      download.disabled = false;
    })
    .catch(() => {
      if (!disposed) host.textContent = '分流模拟加载失败，请切换到单图后重试。';
    });
  download.onclick = () => {
    if (!scene) return;
    saveSvg(scene.svg(), '订单分流模拟');
    emit({ type: 'export', panel: 'dispatch' });
  };
  return {
    update(next: View, ratio: number) {
      data = dispatchData(next, ratio);
      subtitle.textContent = '拖动分流点或使用方向键，调整 ' + data.total + ' 单的分配';
      scene?.update(data, dark);
    },
    setTheme(next: boolean) {
      dark = next;
      scene?.update(data, dark);
    },
    dispose() {
      disposed = true;
      scene?.dispose();
      card.remove();
    },
  };
}

function subtitleOf({ chart, source }: View) {
  const period = chart.labels.length === 7 ? '12 月 7 日至 13 日' : chart.labels.join('、');
  const meta = source === 'custom' ? [] : ['示例订单', period];
  if (chart.unit) meta.push('单位（' + chart.unit + '）');
  return meta.join(' · ');
}

// 每张回复卡片拥有独立视图。选择用日期同步，不复用另一张图的像素坐标。
export function addChart(parent: HTMLElement, initial: View, emit: Emit, dark: boolean) {
  const card = document.createElement('section');
  card.className = 'visual';
  card.dataset.detail = initial.detail?.type ?? 'single';
  parent.append(card);
  const main = mountPlot(card, initial.chart, 'main', emit, dark);
  main.subtitle.textContent = subtitleOf(initial);
  let related: ReturnType<typeof mountPlot> | undefined;
  let scene: ReturnType<typeof mountScene> | undefined;
  let lastPercent = DEFAULT_PERCENT;
  const tools = cloneTemplate('order-modes');
  const modes = tools.querySelectorAll<HTMLButtonElement>('[data-mode]');
  if (initial.source !== 'custom') {
    main.card.querySelector('.card-head')!.after(tools);
    for (const b of modes)
      b.onclick = () => {
        if (b.getAttribute('aria-pressed') === 'true') return;
        const mode = b.dataset.mode;
        emit({ type: 'detail', detail: mode === 'linked' ? { type: 'linked', focus: 'main' } : mode === 'dispatch' ? { type: 'dispatch', percent: lastPercent } : undefined });
        const viewport = card.closest('main')?.clientHeight ?? window.innerHeight;
        card.scrollIntoView({ block: card.clientHeight > viewport ? 'end' : 'nearest' });
      };
  }

  function sync(view: View, { origin, replace }: { origin?: 'main' | 'related'; replace?: boolean } = {}) {
    const { detail, selection } = view;
    card.dataset.detail = detail?.type ?? 'single';
    if (replace) {
      main.replace(view.chart, selection);
      main.subtitle.textContent = subtitleOf(view);
      lastPercent = DEFAULT_PERCENT;
    } else main.select(selection, origin);
    if (view.source !== 'custom') {
      for (const b of modes) b.setAttribute('aria-pressed', String(card.dataset.detail === b.dataset.mode));
      const total = orderTotal(view);
      tools.querySelector('.order-summary')!.textContent = (selection.length ? '已选 ' + selection.length + ' 天' : '合计') + ' · ' + total + ' 单';
    }
    if (related && detail?.type !== 'linked') {
      related.dispose();
      related = undefined;
    }
    if (scene && detail?.type !== 'dispatch') {
      scene.dispose();
      scene = undefined;
    }
    if (detail?.type === 'linked') {
      if (related && replace) related.replace(relatedChart(view), selection);
      else {
        related ??= mountPlot(card, relatedChart(view), 'related', emit, dark);
        related.select(selection, origin);
      }
    } else if (detail?.type === 'dispatch') {
      lastPercent = detail.percent;
      scene ??= mountScene(card, view, lastPercent, emit, dark);
      scene.update(view, lastPercent);
    }
  }
  sync(initial);
  return {
    element: card,
    update(view: View, origin?: 'main' | 'related') {
      sync(view, { origin });
    },
    /** 同一张卡片内替换订单视图或自定义数据，保留画布并返回图形模式。 */
    replace(view: View) {
      sync(view, { replace: true });
    },
    showTable(open: boolean, panel?: 'main' | 'related') {
      (panel === 'related' ? related : main)?.showTable(open);
    },
    setTheme(next: boolean) {
      dark = next;
      main.setTheme(dark);
      related?.setTheme(dark);
      scene?.setTheme(dark);
    },
    dispose() {
      main.dispose();
      related?.dispose();
      scene?.dispose();
      card.remove();
    },
  };
}
