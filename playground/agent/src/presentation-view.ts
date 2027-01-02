import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { presentationFocus } from './presentation';
import { signed } from './brief';
import { briefFooter, companionSvg } from './brief-figure';
import { chartColors, mountAgentChart } from './chart';
import { presentationSvg } from './presentation-figure';
import { saveSvg } from './save-svg';

import type { BoundSeries } from '@weiliang0121/rendx-runtime';
import type { ChartColumns } from './chart';
import type { mountDensity } from './density-page';
import type { Presentation } from './presentation';

const get = (id: string) => document.getElementById(id)!;
const bars = get('companion');
const rows = get('rows') as HTMLTableElement;
let dark = themeState().dark;
let selection: string[] = [];
let layout: ChartColumns;
let plot: ReturnType<typeof mountAgentChart> | undefined;
let answer: Presentation;
let panel: ReturnType<typeof mountDensity> | undefined;
mountThemeToggle(document.querySelector('.topbar-end'));

export function enableDensity(mount: typeof mountDensity) {
  panel = mount(paintChart, (labels) => {
    plot?.select(labels);
    readSelection(labels);
  });
}

function drawBars() {
  if (answer.format === 'pair') bars.replaceChildren(companionSvg(answer.brief, layout, dark, selection));
}

function caption() {
  if (answer.format === 'number') return;
  const { chart } = answer;
  const index = chart.labels.indexOf(selection[0]);
  const readout = selection.length > 1 ? '选中 ' + selection.length + ' 项，解读仍基于完整结果表。' : index < 0 ? '点选图中一项查看原值。' : selection[0] + '　' + chart.series.map((s) => s.name + ' ' + s.values[index] + chart.unit).join('，');
  get('caption').textContent = answer.format === 'pair' ? briefFooter(answer.brief, selection) : readout;
  get('caption').toggleAttribute('data-empty', !selection.length);
  get('clear').hidden = !selection.length;
  for (const row of rows.tBodies[0].rows) {
    const active = selection.includes(chart.labels[row.sectionRowIndex]);
    row.toggleAttribute('data-selected', active);
    row.querySelector('button')!.setAttribute('aria-pressed', String(active));
  }
}

function readSelection(labels: string[]) {
  selection = labels;
  panel?.select(labels);
  drawBars();
  caption();
}

function highlight(label?: string) {
  const selected = label === undefined ? [] : [label];
  plot?.select(selected);
  readSelection(selected);
}

function toggle(label: string) {
  highlight(selection.length === 1 && selection[0] === label ? undefined : label);
}

bars.onclick = (event) => {
  if (answer.format !== 'pair') return;
  const column = (event.target as Element).closest('[data-brief-index]');
  if (column) toggle(answer.brief.companion.labels[Number(column.getAttribute('data-brief-index'))]);
};
bars.onkeydown = (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  if (answer.format !== 'pair') return;
  const { labels } = answer.brief.companion;
  const last = labels.length - 1;
  const current = labels.indexOf(selection[0]);
  switch (event.key) {
    case 'Home':
      highlight(labels[0]);
      break;
    case 'End':
      highlight(labels[last]);
      break;
    case 'ArrowLeft':
      highlight(labels[current < 0 ? last : Math.max(current - 1, 0)]);
      break;
    case 'ArrowRight':
      highlight(labels[Math.min(current + 1, last)]);
      break;
    case 'Escape':
      highlight();
      break;
    default:
      return;
  }
  event.preventDefault();
};
get('clear').onclick = () => {
  highlight();
  (answer.format === 'pair' ? bars : get('plot').querySelector<HTMLElement>('[role=listbox]'))?.focus({ preventScroll: true });
};

function table({ labels, series, unit }: BoundSeries, axis: string) {
  const brief = answer.format === 'pair' ? answer.brief : undefined;
  get('rows-title').textContent = brief ? '原始数据与差额' : '原始数据';
  rows.replaceChildren();
  const head = rows.createTHead().insertRow();
  for (const name of [axis, ...series.map((s) => s.name), ...(brief ? [brief.companion.title] : [])]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = name;
    head.append(th);
  }
  const body = rows.createTBody();
  labels.forEach((label, i) => {
    const row = body.insertRow();
    if (answer.format === 'number') {
      row.insertCell().textContent = label;
      row.toggleAttribute('data-evidence', answer.amount.indices.includes(i));
    } else {
      const action = document.createElement('button');
      action.textContent = label;
      action.onclick = () => toggle(label);
      row.insertCell().append(action);
    }
    for (const item of series) row.insertCell().textContent = String(item.values[i]);
    if (brief) row.insertCell().textContent = i < brief.offset ? '—' : signed(brief.companion.series[0].values[i - brief.offset]);
  });
  get('dimensions').textContent = labels.length + ' 行' + (unit ? ' · 单位（' + unit + '）' : '');
}

// 保留日期原文，让窄屏标题在完整日期之间换行。
function headlineParts(title: string) {
  return title.split(/(\d{4}-\d{2}-\d{2})/).map((part, i) => {
    if (i % 2 === 0) return part;
    const time = document.createElement('time');
    time.textContent = part;
    return time;
  });
}

function paintChart() {
  panel?.update(answer, dark, selection);
  if (answer.format === 'number') return;
  const { chart } = answer;
  const focus = panel ? panel.scene.focus : presentationFocus(answer);
  const palette = chartColors(dark, focus);
  const names = chart.series.map(({ name }, i) => {
    const item = document.createElement('span');
    item.style.setProperty('--series', palette[i]);
    item.textContent = name;
    return item;
  });
  get('legend').replaceChildren(...names, chart.unit ? '单位（' + chart.unit + '）' : '');

  if (!plot)
    plot = mountAgentChart(
      get('plot'),
      chart,
      dark,
      readSelection,
      (next) => {
        layout = next;
        drawBars();
      },
      panel?.drawing,
    );
  plot.update(chart, dark, selection, focus);
  caption();
}

export function showPresentation(result: Presentation, scope: string, axis: string, source: BoundSeries, reset: boolean) {
  answer = result;
  if (reset || result.format === 'number') selection = [];
  const brief = result.format === 'pair' ? result.brief : undefined;
  get('answer').dataset.format = result.format;
  get('scope').textContent = scope;
  get('headline').replaceChildren(...headlineParts(result.headline));
  get('detail').textContent = result.detail;
  get('amount').hidden = result.format !== 'number';
  for (const id of ['plot', 'legend', 'foot']) get(id).hidden = result.format === 'number';
  for (const id of ['difference', 'companion', 'key-values']) get(id).hidden = !brief;
  bars.replaceChildren();
  get('amount').replaceChildren();
  get('key-values').replaceChildren();
  get('note').textContent = brief?.note ?? '';
  get('subtitle').textContent = brief ? brief.companion.title + (source.unit ? '（' + source.unit + '）' : '') : '';
  if (result.format === 'number') {
    plot?.dispose();
    plot = undefined;
    get('plot').replaceChildren();
    get('legend').replaceChildren();
    get('caption').textContent = '';
    const { value, unit, signed: withSign } = result.amount;
    const suffix = document.createElement('small');
    suffix.textContent = unit;
    get('amount').append(withSign ? signed(value) : String(value), suffix);
  }
  if (brief)
    get('key-values').replaceChildren(
      ...brief.metrics.map((m) => {
        const group = document.createElement('div');
        const term = document.createElement('dt');
        term.textContent = m.label;
        const value = document.createElement('dd');
        const unit = document.createElement('small');
        unit.textContent = m.unit;
        value.append(m.signed ? signed(m.value) : String(m.value), unit);
        group.append(term, value);
        return group;
      }),
    );

  table(source, axis);
  paintChart();
}

get('verify').onclick = () => {
  const detail = get('rows-detail') as HTMLDetailsElement;
  detail.open = true;
  (rows.querySelector('[data-selected],[data-evidence]') ?? rows).scrollIntoView({ block: 'center' });
  detail.querySelector('summary')!.focus({ preventScroll: true });
};
get('export').onclick = () => saveSvg(presentationSvg(answer, get('scope').textContent!, dark, selection, panel?.scene), answer.format === 'number' ? answer.headline : answer.chart.title);
const off = onThemeChange((theme) => {
  dark = theme.dark;
  paintChart();
});
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    off();
    panel?.dispose();
    plot?.dispose();
  }
});
