import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { BINDING_SAMPLES } from './binding-samples';
import { requestBinding } from './binding-transport';
import { chartColors, mountAgentChart } from './chart';
import { mountPlanPrompt } from './plan-prompt';
import { saveSvg } from './save-svg';
import { POINT_NAMES, requestVisual, resolveVisual } from './visual';

import type { VisualPlan } from './visual';

const get = (id: string) => document.getElementById(id)!;
const visual = new URL(document.baseURI).searchParams.get('mode') === 'visual';
const focusSeries = get('focus-series') as HTMLSelectElement;
const focusPoint = get('focus-point') as HTMLSelectElement;
const compare = get('compare');
const source = get('dataset') as HTMLSelectElement;
const label = get('label') as HTMLSelectElement;
const series = get('series');
const marks = get('mark').querySelectorAll('button');

let sample = BINDING_SAMPLES[0];

function initialPlan(): VisualPlan {
  return visual ? { ...sample.initial, focus: sample.focus } : sample.initial;
}

let plan = initialPlan();
let current = resolveVisual(sample.dataset, plan);
let comparing = false;
let selection: string[] = [];
let dark = themeState().dark;

const { question, cancel, suggestions } = mountPlanPrompt<VisualPlan>({
  request: (text, signal) => (visual ? requestVisual : requestBinding)(sample.dataset.schema, text, signal),
  apply,
  pending: visual ? '正在选择图形和重点…' : '正在选择字段…',
  success: visual ? '已更新图形和重点。' : '已根据字段绑定更新图表。',
});

if (visual) {
  document.title = '视觉表达 · Rendx Playground';
  document.querySelector('h1')!.textContent = '视觉表达';
  const link = get('switch-mode') as HTMLAnchorElement;
  link.href = './binding.html';
  link.textContent = '字段绑定';
  get('intro').textContent = '突出一个指标，标出首尾或高低点。可随时对照原图。';
  get('focus-controls').hidden = false;
  for (const [key, name] of Object.entries(POINT_NAMES)) focusPoint.add(new Option(name, key));
  get('question-label').textContent = '让模型选择图形和重点';
  question.placeholder = '描述要比较的指标和希望读者注意的地方';
}

mountThemeToggle(document.querySelector('.topbar-end'));
const chart = mountAgentChart(get('plot'), current.view.chart, dark, caption);
get('save-chart').onclick = () => saveSvg(chart.svg(), current.view.chart.title);

function caption(selected: string[]) {
  selection = selected;
  const text = comparing ? '原图保留相同的指标、行序和图形。' : current.caption;
  get('caption').textContent = text + (selected.length ? ' 已选 ' + selected.join('、') + '。' : '');
}

function legend() {
  const focus = comparing ? undefined : current.focus;
  const palette = chartColors(dark, focus);
  const { series, unit } = current.view.chart;
  const names = series.map(({ name }, i) => {
    const item = document.createElement('span');
    item.style.setProperty('--series', palette[i]);
    item.textContent = name;
    item.toggleAttribute('data-focus', focus?.series === i);
    return item;
  });
  get('legend').replaceChildren(...names, unit ? '单位（' + unit + '）' : '');
}

function refresh() {
  chart.update(current.view.chart, dark, selection, comparing ? undefined : current.focus);
  legend();
  caption(selection);
  compare.hidden = !current.focus;
  compare.setAttribute('aria-pressed', String(comparing));
  compare.textContent = comparing ? '返回重点图' : '对照原图';
}

function sync() {
  if (visual) {
    focusSeries.replaceChildren(new Option('不突出', ''), ...current.view.chart.series.map(({ name }, i) => new Option(name, plan.series[i])));
    focusSeries.value = plan.focus?.series ?? '';
    focusPoint.value = plan.focus?.point ?? 'none';
    focusPoint.disabled = !plan.focus;
  }
  label.value = plan.label;
  for (const checkbox of series.querySelectorAll('input')) {
    checkbox.checked = plan.series.includes(checkbox.value);
    checkbox.disabled = checkbox.checked && plan.series.length === 1;
  }
  for (const button of marks) button.setAttribute('aria-pressed', String(plan.mark === button.dataset.mark));
  get('chart-title').textContent = current.view.chart.title;
  get('plan').textContent = JSON.stringify(plan, null, 2);
  refresh();
}

function apply(next: VisualPlan) {
  // 模型只交付字段 ID，所有数值均取自本地快照。校验失败时不移动选择或替换图表。
  current = resolveVisual(sample.dataset, next);
  comparing = false;
  selection = [];
  plan = next;
  sync();
}

// 每个标签列都能单独作横轴。逐列绑定保留所有列的原顺序，并允许核对不同单位的值。
function showRows() {
  const { dataset } = sample;
  const { fields, datasetId, version } = dataset.schema;
  const columns = fields.map(({ id, type }) => {
    const numeric = type === 'number';
    const column = dataset.bind({ datasetId, version, label: numeric ? sample.initial.label : id, series: [numeric ? id : sample.initial.series[0]] });
    return numeric ? column.series[0].values : column.labels;
  });
  const table = get('rows') as HTMLTableElement;
  table.replaceChildren();
  const head = table.createTHead().insertRow();
  for (const { name, unit } of fields) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = name + (unit ? '（' + unit + '）' : '');
    head.append(cell);
  }
  const body = table.createTBody();
  for (let i = 0; i < columns[0].length; i++) {
    const row = body.insertRow();
    for (const column of columns) row.insertCell().textContent = String(column[i]);
  }
  get('dimensions').textContent = body.rows.length + ' 行 · ' + fields.length + ' 列 · 仅在本地';
}

function fields() {
  const { schema } = sample.dataset;
  source.value = schema.datasetId;
  get('schema').textContent = JSON.stringify(schema, null, 2);
  series.replaceChildren();
  label.replaceChildren();
  for (const field of schema.fields) {
    if (field.type !== 'number') {
      label.add(new Option(field.name, field.id));
      continue;
    }
    const item = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = field.id;
    const unit = document.createElement('span');
    unit.textContent = field.unit ?? '';
    item.append(box, field.name, unit);
    series.append(item);
    box.onchange = () => {
      cancel();
      const ids = plan.series.filter((id) => id !== field.id);
      if (box.checked) {
        if ((field.unit ?? '') !== current.view.chart.unit) ids.length = 0;
        ids.push(field.id);
      }
      const next = { ...plan, series: ids };
      if (next.focus && !ids.includes(next.focus.series)) delete next.focus;
      apply(next);
    };
  }
  const prompts = visual ? sample.visualPrompts : sample.prompts;
  suggestions(prompts);
}

for (const { title, dataset } of BINDING_SAMPLES) source.add(new Option(title, dataset.schema.datasetId));
fields();
sync();
showRows();
source.onchange = () => {
  cancel();
  question.value = '';
  sample = BINDING_SAMPLES[source.selectedIndex];
  fields();
  apply(initialPlan());
  showRows();
};
compare.onclick = () => {
  cancel();
  comparing = !comparing;
  refresh();
};
focusSeries.onchange = focusPoint.onchange = () => {
  cancel();
  const next = { ...plan };
  if (focusSeries.value) next.focus = { series: focusSeries.value, point: focusPoint.value as keyof typeof POINT_NAMES };
  else delete next.focus;
  apply(next);
};
label.onchange = () => {
  cancel();
  apply({ ...plan, label: label.value });
};
for (const button of marks)
  button.onclick = () => {
    cancel();
    apply({ ...plan, mark: button.dataset.mark as VisualPlan['mark'] });
  };

const off = onThemeChange((theme) => {
  dark = theme.dark;
  refresh();
});
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  off();
  chart.dispose();
});
