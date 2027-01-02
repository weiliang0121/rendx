import { briefSelection, signed } from './brief';
import { companionSvg } from './brief-figure';
import { chartColors, mountAgentChart } from './chart';
import { presentationFocus } from './presentation';
import { readingStats } from './reading-stats';

import type { ChartColumns } from './chart';
import type { Presentation } from './presentation';
import type { ReadingMode } from './reading-order';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function summary(result: Presentation) {
  const lead = element('figcaption', 'reading-lead');
  const copy = element('div', 'reading-copy');
  lead.append(copy);
  copy.append(element('strong', 'reading-title', result.headline));
  if (result.format === 'number') {
    const { value, signed: withSign, unit } = result.amount;
    const amount = element('div', 'reading-amount', withSign ? signed(value) : String(value));
    if (unit) amount.append(element('small', 'reading-unit', ' ' + unit));
    copy.append(amount);
  }
  if (result.detail) copy.append(element('p', 'reading-detail', result.detail));
  if (result.format === 'pair') {
    const metrics = element('dl', 'reading-metrics');
    for (const metric of result.brief.metrics) {
      const group = element('div', 'reading-metric');
      group.append(element('dt', 'reading-label', metric.label), element('dd', 'reading-value', (metric.signed ? signed(metric.value) : metric.value) + ' ' + metric.unit));
      metrics.append(group);
    }
    lead.append(metrics);
  }
  return lead;
}

// 三种条件使用同一个原图组件。对照条件不把解读写入 DOM，避免隐藏文案经辅助技术读出。
export function mountReadingFigure(host: HTMLElement, result: Presentation, mode: ReadingMode, dark: boolean): () => void {
  if (mode !== 'adaptive' && result.format !== 'chart') throw new Error('普通图和标注图需要一张原值图。');
  const figure = element('figure', 'reading-figure');
  figure.dataset.format = result.format;
  if (mode === 'adaptive') figure.append(summary(result));
  host.replaceChildren(figure);
  if (result.format === 'number') return () => figure.remove();

  const { chart } = result;
  const focus = mode === 'plain' ? undefined : presentationFocus(result);
  const palette = chartColors(dark, focus);
  const legend = element('div', 'reading-legend');
  chart.series.forEach((series, i) => {
    const item = element('span', 'reading-series', series.name);
    item.style.setProperty('--reading-color', palette[i]);
    legend.append(item);
  });
  if (chart.unit) legend.append(element('span', 'reading-label', '单位（' + chart.unit + '）'));
  if (mode === 'annotated') {
    const stats = readingStats(result);
    if (stats.length) {
      const row = element('div', 'reading-stats');
      if (focus?.comparison === 'higher') row.classList.add('reading-higher');
      for (const value of stats) row.append(element('span', 'reading-stat', value));
      legend.append(row);
    }
  }
  const main = element('div', 'reading-main');
  figure.append(legend, main);
  const pair = result.format === 'pair' ? result.brief : undefined;
  const bars = element('div', 'reading-bars');
  if (pair) {
    const heading = element('div', 'reading-subtitle', pair.companion.title + (chart.unit ? '（' + chart.unit + '）' : ''));
    figure.append(heading, bars);
  }
  const readout = element('div', 'reading-readout');
  readout.setAttribute('role', 'status');
  figure.append(readout);

  let selection: string[] = [];
  let columns: ChartColumns;
  function drawBars(layout: ChartColumns) {
    columns = layout;
    if (pair) bars.replaceChildren(companionSvg(pair, layout, dark, selection));
  }
  function read(selected: string[]) {
    selection = selected;
    if (pair) drawBars(columns);
    const index = chart.labels.indexOf(selected[0]);
    if (index < 0) readout.textContent = '点选一项，或用左右键查看原值';
    else if (selected.length > 1) readout.textContent = '已选 ' + selected.length + ' 项，点选单项查看原值';
    else if (pair) readout.textContent = briefSelection(pair, selected);
    else readout.textContent = selected[0] + '　' + chart.series.map((s) => s.name + ' ' + s.values[index] + chart.unit).join('，');
  }
  const plot = mountAgentChart(main, chart, dark, read, pair ? drawBars : undefined);
  if (focus) plot.update(chart, dark, [], focus);
  read([]);
  if (pair) {
    bars.onclick = (event) => {
      const column = (event.target as Element).closest('[data-brief-index]');
      if (!column) return;
      const label = pair.companion.labels[Number(column.getAttribute('data-brief-index'))];
      const next = selection.length === 1 && selection[0] === label ? [] : [label];
      plot.select(next);
      read(next);
    };
  }
  return () => {
    bars.onclick = null;
    plot.dispose();
    figure.remove();
  };
}
