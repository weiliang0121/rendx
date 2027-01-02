import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { mountBindingPrompt } from './binding-prompt';
import { BINDING_SAMPLES } from './binding-samples';
import { chartColors, mountAgentChart } from './chart';
import { READINGS, requestInsight, resolveInsight, withGoal } from './insight';
import { evidenceFigure, insightSvg } from './insight-figure';
import { saveSvg } from './save-svg';

import type { InsightFigure, InsightPlan } from './insight';

const get = (id: string) => document.getElementById(id)!;
const select = (id: string) => get(id) as HTMLSelectElement;
const source = select('dataset');
const axis = select('axis');
const metrics = select('metrics');
const reading = select('reading');
const mark = select('mark-type');
const compare = get('compare');
const rows = get('rows') as HTMLTableElement;
const goalEditor = get('goal-editor') as HTMLFormElement;
const goalInput = get('goal-input') as HTMLInputElement;
const goalToggle = get('goal-toggle');
const steps = get('steps');
let goal: number | undefined;
let sample = BINDING_SAMPLES[0];
let plan = initialPlan();
let figure: InsightFigure = resolveInsight(sample.dataset, plan);
let dark = themeState().dark;
let original = false;
let selection: string[] = [];

function initialPlan(): InsightPlan {
  const { initial } = sample;
  return { ...initial, series: initial.mark === 'line' ? [initial.series[0]] : initial.series, reading: 'auto' };
}

mountThemeToggle(document.querySelector('.topbar-end'));
const plot = mountAgentChart(get('plot'), figure.view.chart, dark, caption);
const { question, cancel, suggestions } = mountBindingPrompt<InsightPlan>((text, signal) => requestInsight(sample.dataset.schema, text, signal), apply, '正在选择对比方式…', '已根据当前结果表更新解读。');

function caption(selected: string[]) {
  selection = selected;
  const scope = figure.view.chart.labels.length + ' 项';
  get('caption').textContent = selected.length ? '已选 ' + selected.join('、') + '。' + (original ? '' : '解读仍基于完整结果表。') : '共 ' + scope + '，沿用原表顺序。';
}

function table(palette: string[]) {
  const { focus, view } = figure;
  const { labels, series, unit } = view.chart;
  rows.replaceChildren();
  const head = rows.createTHead().insertRow();
  for (const name of [axis.selectedOptions[0].text, ...series.map((s) => s.name + (unit ? '（' + unit + '）' : ''))]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = name;
    head.append(th);
  }
  const body = rows.createTBody();
  labels.forEach((label, index) => {
    const row = body.insertRow();
    row.insertCell().textContent = label;
    series.forEach((s, j) => {
      const cell = row.insertCell();
      cell.textContent = String(s.values[index]);
      const inSpan = focus.span && j === focus.series && index >= focus.span.from && index <= focus.span.to;
      const reached = goal !== undefined && s.values[index] >= goal;
      if (!original && (inSpan || reached || [focus, focus.reference].some((point) => point?.index === index && point.series === j))) {
        cell.dataset.evidence = j === focus.series && index === focus.index ? 'target' : focus.reference?.index === index ? 'base' : 'context';
        cell.style.setProperty('--tone', palette[j]);
      }
    });
  });
  get('dimensions').textContent = labels.length + (goal === undefined || original ? ' 行 · 当前指标' : ' 行 · 标出达标期与末期');
}

function renderSteps() {
  steps.hidden = original || figure.steps.length < 2;
  if (steps.hidden) return;
  const active = steps.contains(document.activeElement);
  steps.replaceChildren(
    ...figure.steps.map(({ reading, title, period }, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.reading = reading;
      if (figure.insight.kind === reading) button.setAttribute('aria-current', 'step');
      const order = document.createElement('span');
      order.textContent = '0' + (index + 1);
      const range = document.createElement('small');
      range.textContent = period;
      button.append(order, title, range);
      button.onclick = () => {
        cancel();
        apply({ ...plan, reading });
      };
      return button;
    }),
  );
  if (active) steps.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true });
}

function editGoal(open: boolean) {
  goalEditor.hidden = !open;
  goalToggle.setAttribute('aria-expanded', String(open));
  if (!open) {
    goalInput.value = '';
    return;
  }
  cancel();
  goalInput.value = goal === undefined ? '' : String(goal);
  get('goal-unit').textContent = figure.view.chart.unit;
  get('goal-remove').textContent = goal === undefined ? '取消' : '移除目标线';
  goalInput.focus();
}
goalToggle.onclick = () => editGoal(!!goalEditor.hidden);
goalEditor.onsubmit = (event) => {
  event.preventDefault();
  cancel();
  apply(plan, goalInput.valueAsNumber);
  goalToggle.focus({ preventScroll: true });
};
get('goal-remove').onclick = () => {
  cancel();
  if (goal === undefined) editGoal(false);
  else apply(plan);
  goalToggle.focus({ preventScroll: true });
};
goalEditor.onkeydown = (event) => {
  if (event.key === 'Escape') {
    editGoal(false);
    goalToggle.focus({ preventScroll: true });
  }
};

function paint() {
  const { view, focus, insight } = figure;
  const selected = original ? undefined : insight.kind === 'change' ? { ...focus, comparison: 'change' as const } : focus;
  const palette = chartColors(dark, selected);
  const { chart } = view;
  plot.update(chart, dark, selection, selected);
  const angle = insight.kind === 'goal' ? '目标对照' : (plan.reading === 'auto' ? '自动解读 · ' : '') + READINGS[insight.kind];
  get('scope').textContent = sample.title + '  /  ' + (original ? '原图' : angle);
  goalToggle.hidden = original || !figure.steps.length;
  goalToggle.textContent = goal === undefined ? '设置目标线' : '调整目标线';
  renderSteps();
  get('headline').textContent = original ? chart.title : insight.headline;
  get('detail').textContent = original ? '' : insight.detail;
  compare.setAttribute('aria-pressed', String(original));
  compare.textContent = original ? '返回解读' : '对照原图';
  const evidence = get('evidence');
  evidence.hidden = original;
  evidence.replaceChildren(...(original ? [] : [evidenceFigure(figure, dark)]));
  const names = chart.series.map(({ name }, i) => {
    const el = document.createElement('span');
    el.textContent = name;
    el.style.setProperty('--series', palette[i]);
    return el;
  });
  get('legend').replaceChildren(...names, chart.unit ? '单位（' + chart.unit + '）' : '');
  caption(selection);
  table(palette);
}

function pairs() {
  const numbers = sample.dataset.schema.fields.filter((f) => f.type === 'number');
  return numbers.flatMap((a, i) =>
    numbers
      .slice(i + 1)
      .filter((b) => a.unit === b.unit)
      .map((b) => [a.id, b.id]),
  );
}

function sync() {
  const { fields } = sample.dataset.schema;
  axis.value = plan.label;
  const choices = [...fields.filter((f) => f.type === 'number').map((f) => [f.id]), ...pairs()];
  if (plan.series.length === 2) {
    const i = choices.findIndex((ids) => ids.length === 2 && ids.every((id) => plan.series.includes(id)));
    if (i >= 0) choices[i] = [...plan.series];
  }
  metrics.replaceChildren(...choices.map((ids) => new Option(ids.map((id) => fields.find((f) => f.id === id)!.name).join(' 与 '), JSON.stringify(ids))));
  metrics.value = JSON.stringify(plan.series);
  const time = fields.find((f) => f.id === plan.label)?.type === 'time';
  reading.replaceChildren(
    ...Object.entries(READINGS)
      .filter(([key]) => (key === 'gap' ? pairs().length > 0 : time || ['auto', 'range'].includes(key)))
      .map(([id, text]) => new Option(text, id)),
  );
  if (goal !== undefined) reading.add(new Option('目标对照（本地）', 'goal'));
  reading.value = goal === undefined ? plan.reading : 'goal';
  mark.value = plan.mark;
  get('plan').textContent = JSON.stringify(goal === undefined ? plan : { localGoal: goal, returnTo: plan }, null, 2);
}

function apply(next: InsightPlan, threshold?: number) {
  const result = resolveInsight(sample.dataset, next);
  const preserve = plan.datasetId === next.datasetId && plan.label === next.label;
  figure = threshold === undefined ? result : withGoal(result, threshold);
  goal = threshold;
  editGoal(false);
  plan = next;
  original = false;
  if (!preserve) selection = [];
  sync();
  paint();
}

function load() {
  cancel();
  question.value = '';
  sample = BINDING_SAMPLES[source.selectedIndex];
  const { schema } = sample.dataset;
  document.querySelectorAll<HTMLAnchorElement>('.reading-tabs a')[1].href = './insight.html?view=relation&dataset=' + schema.datasetId;
  get('schema').textContent = JSON.stringify(schema, null, 2);
  axis.replaceChildren(...schema.fields.filter((f) => f.type !== 'number').map((f) => new Option(f.name, f.id)));
  suggestions(schema.datasetId === 'orders-weekly' ? ['标出线上订单最明显的局部转折', '线上订单连续同向变化最长的是哪段？', '线上订单和门店订单哪周相差最多？'] : ['平均配送时长最高和最低相差多少？', '各地区的发货量与签收量哪里差距最大？']);
  const initial = initialPlan();
  const requested = new URLSearchParams(location.search).get('reading');
  if (initial.mark === 'line' && (requested === 'turn' || requested === 'streak')) initial.reading = requested;
  apply(initial);
}

for (const item of BINDING_SAMPLES) source.add(new Option(item.title, item.dataset.schema.datasetId));
const requestedTable = new URL(document.baseURI).searchParams.get('dataset');
if (BINDING_SAMPLES.some(({ dataset }) => dataset.schema.datasetId === requestedTable)) source.value = requestedTable!;
source.onchange = load;
load();
for (const control of [axis, metrics, reading, mark])
  control.onchange = () => {
    cancel();
    let series = JSON.parse(metrics.value) as string[];
    let kind = reading.value === 'goal' ? plan.reading : (reading.value as InsightPlan['reading']);
    if (control === reading && kind !== 'auto') {
      if (kind === 'gap' && series.length === 1) {
        const options = pairs().find((pair) => pair.includes(series[0]));
        if (!options) {
          get('feedback').textContent = '当前指标没有同单位的对照项，请先选择一组可比较的指标。';
          sync();
          return;
        }
        series = [series[0], options.find((id) => id !== series[0])!];
      } else if (kind !== 'gap') series = series.slice(0, 1);
    } else if (control === metrics && kind !== 'auto' && (kind === 'gap') !== (series.length === 2)) kind = 'auto';
    apply({ ...plan, label: axis.value, series, reading: kind, mark: mark.value as InsightPlan['mark'] }, control === mark ? goal : undefined);
  };
compare.onclick = () => {
  cancel();
  editGoal(false);
  original = !original;
  paint();
};
get('verify').onclick = () => {
  const detail = get('rows-detail') as HTMLDetailsElement;
  detail.open = true;
  const cell = rows.querySelector('[data-evidence]') ?? rows;
  cell.scrollIntoView({ block: 'center' });
  detail.querySelector('summary')!.focus({ preventScroll: true });
};
get('save-chart').onclick = () => saveSvg(original ? plot.svg() : insightSvg(figure, dark, selection), figure.view.chart.title + (original ? '' : '解读'));
const off = onThemeChange((theme) => {
  dark = theme.dark;
  paint();
});
window.addEventListener('pagehide', (event) => {
  cancel();
  if (event.persisted) return;
  off();
  plot.dispose();
});
