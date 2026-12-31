import { chartColors, mountAgentChart } from './chart';
import { themeState } from '../../shared/src/theme';

import type { ChartData, View } from './protocol';

export function cloneTemplate(id: string) {
  const template = document.querySelector<HTMLTemplateElement>('#' + id)!;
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

export function addChart(parent: HTMLElement, view: View, onSelect: (selection: string[]) => void, onTable: (open: boolean) => void, onExport: () => void) {
  const card = cloneTemplate('visual');
  const plot = card.querySelector<HTMLElement>('.plot')!;
  const table = card.querySelector<HTMLElement>('.data')!;
  const toggle = card.querySelector<HTMLButtonElement>('.table-toggle')!;
  const hint = card.querySelector<HTMLElement>('.chart-hint')!;
  const legend = card.querySelector<HTMLElement>('.legend')!;
  const { chart } = view;
  card.querySelector('h2')!.textContent = chart.title;
  const period = chart.labels.length === 7 ? '12 月 7 日至 13 日' : chart.labels.join('、');
  const meta = view.source === 'custom' ? [] : ['示例订单', period];
  if (chart.unit) meta.push('单位（' + chart.unit + '）');
  card.querySelector('.subtitle')!.textContent = meta.join(' · ');
  table.append(tableOf(chart));
  parent.append(card);

  const dark = themeState().dark;
  const instance = mountAgentChart(plot, chart, dark, (labels) => {
    reflectSelection(labels);
    onSelect(labels);
  });
  function colors(dark: boolean) {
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
  function reflectSelection(labels: string[]) {
    hint.textContent = labels.length ? '已选 ' + labels.length + ' 项' : '点选单项，或拖动框选';
    Array.from(table.querySelectorAll('tbody tr')).forEach((row, i) => row.classList.toggle('selected', labels.includes(chart.labels[i])));
  }
  function select(labels: string[]) {
    instance.select(labels);
    reflectSelection(labels);
  }
  colors(dark);
  select(view.selection);

  function showTable(open: boolean) {
    table.hidden = !open;
    plot.hidden = !table.hidden;
    toggle.setAttribute('aria-pressed', String(!table.hidden));
    toggle.title = table.hidden ? '查看数据' : '返回图表';
    toggle.setAttribute('aria-label', toggle.title);
    hint.hidden = !table.hidden;
  }
  toggle.onclick = () => {
    showTable(!!table.hidden);
    onTable(!table.hidden);
  };
  const download = card.querySelector<HTMLButtonElement>('.download')!;
  download.onclick = () => {
    const url = URL.createObjectURL(new Blob([instance.svg()], { type: 'image/svg+xml;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = chart.title + '.svg';
    a.click();
    onExport();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return {
    select,
    showTable,
    setTheme(next: boolean) {
      instance.update(chart, next);
      colors(next);
    },
    dispose: () => instance.dispose(),
  };
}
