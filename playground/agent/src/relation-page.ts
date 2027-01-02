import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { mountPlanPrompt } from './plan-prompt';
import { coefficient, inspectRelation, resolveRelation } from './relation';
import controls from './relation-controls.html?raw';
import { relationColors, relationFigure } from './relation-figure';
import { RELATION_SAMPLES } from './relation-samples';
import summary from './relation-summary.html?raw';
import { relationSvg } from './relation-svg';
import { initialRelation, parseRelationTable } from './relation-table';
import { requestRelation } from './relation-transport';
import { saveSvg } from './save-svg';
import './relation-page.css';

import type { RelationPlan } from './relation-transport';

const get = (id: string) => document.getElementById(id)!;
const field = (id: string) => get(id) as HTMLSelectElement;
const tabs = document.querySelectorAll('.reading-tabs a');
tabs[0].removeAttribute('aria-current');
tabs[1].setAttribute('aria-current', 'page');
document.body.classList.add('relations');
document.querySelector('.controls')!.outerHTML = controls;
for (const id of ['goal-editor', 'goal-toggle', 'compare', 'legend', 'steps']) get(id).remove();
get('evidence').innerHTML = summary;
get('evidence').setAttribute('aria-label', '线性相关系数');
get('question-label').textContent = '想比较哪两个指标？';
get('model-form').querySelector('p')!.textContent = '只发送可选列名和类型、当前字段选择、解读角度和本轮问题。记录留在本地。';
get('plan-detail').querySelector('span')!.textContent = '坐标、分组与读法';
const dataset = field('dataset');
const horizontal = field('axis-x');
const vertical = field('axis-y');
const group = field('group');
const reading = field('reading');
const plot = get('plot');
const rows = get('rows') as HTMLTableElement;
const editor = get('import-table') as HTMLFormElement;
const input = get('source') as HTMLTextAreaElement;
const samples = [...RELATION_SAMPLES];
const params = new URL(document.baseURI).searchParams;
let sample = samples.find((s) => s.id === params.get('dataset')) ?? samples[0];
let answer = resolveRelation(sample.table, initialRelation(sample.table));
let inspected: number | undefined;
let dark = themeState().dark;
mountThemeToggle(document.querySelector('.topbar-end'));
const prompt = mountPlanPrompt<RelationPlan>({
  request: (text, signal) => requestRelation(sample.table.schema, answer.plan, text, signal),
  apply,
  pending: '正在选择指标与解读方式…',
  success: '已用当前表格重新计算。',
});
prompt.question.placeholder = '例如，比较整体和各组的相关方向';
function scope() {
  return sample.title + (sample.id === 'local' ? ' · 本地' : ' · 模拟') + '　' + answer.scope;
}

function draw() {
  const view = answer.plot;
  const id = inspected ?? view.focus?.id;
  const check = id === undefined ? undefined : inspectRelation(answer, id);
  const focus = inspected === undefined ? view.focus : check?.focus;
  const width = Math.max(plot.clientWidth, 256);
  plot.innerHTML = relationFigure({ ...view, focus }, width, dark);
  get('caption').textContent = check ? '核对 ' + check.point.label + '　' + check.caption : '点击散点可核对原始读数，并比较暂不计该点时的相关系数。';
  get('reset-point').hidden = inspected === undefined;
  for (const tr of rows.querySelectorAll('tr[data-row]')) tr.setAttribute('aria-selected', String(Number((tr as HTMLElement).dataset.row) === id));
  if (focus && plot.scrollWidth > plot.clientWidth) {
    const anchor = plot.querySelector('[data-row="' + focus.id + '"]');
    plot.scrollLeft = Number(anchor?.getAttribute('cx')) - plot.clientWidth / 2;
  }
}

function renderStats() {
  const colors = relationColors(dark);
  const { overall, groups } = answer.stats;
  const list = [{ name: '整体', stats: overall }, ...groups];
  get('coefficients').replaceChildren(
    ...list.map(({ name, stats }, i) => {
      const item = document.createElement('div');
      const label = document.createElement('span');
      const count = document.createElement('small');
      const value = document.createElement('strong');
      label.textContent = name;
      count.textContent = stats.n + ' 条';
      item.style.setProperty('--tone', i ? colors[i - 1] : 'var(--fg-muted)');
      value.textContent = stats.r === null ? (stats.n < 3 ? '不足 3 条' : '数值恒定') : coefficient(stats.r);
      item.append(label, count, value);
      return item;
    }),
  );
  const overlay = groups.length ? '彩色实线对应各组。' : '';
  get('evidence').querySelector('p')!.textContent = (overall.fit ? '虚线表示整体拟合。' + overlay : '') + 'Pearson 系数 r 越接近 ±1，线性关系越明显。相关不代表因果。';
}

function inspect(id: number | undefined) {
  prompt.cancel();
  inspected = inspected === id ? undefined : id;
  draw();
}

function rawTable() {
  const { headers, rows: data, labels } = sample.table;
  const valid = new Set(answer.plot.points.map((p) => p.id));
  rows.replaceChildren();
  const head = rows.createTHead().insertRow();
  for (const name of ['核对', ...headers]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = name;
    head.append(th);
  }
  const body = rows.createTBody();
  data.forEach((record, i) => {
    const tr = body.insertRow();
    tr.dataset.row = String(i + 1);
    const cell = tr.insertCell();
    if (valid.has(i + 1)) {
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.textContent = '第 ' + (i + 1) + ' 条';
      jump.setAttribute('aria-label', '核对 ' + labels[i]);
      jump.onclick = () => {
        inspect(i + 1);
        plot.scrollIntoView({ block: 'nearest' });
      };
      cell.append(jump);
    } else cell.textContent = '缺测';
    for (const v of record) tr.insertCell().textContent = String(v ?? '—');
  });
  get('dimensions').textContent = data.length + ' 行 · 按原顺序';
}

function sync() {
  const plan = answer.plan;
  dataset.value = sample.id;
  horizontal.value = plan.x;
  vertical.value = plan.y;
  group.value = plan.group ?? '';
  reading.value = plan.reading;
  get('plan').textContent = JSON.stringify(plan, null, 2);
}

function render() {
  inspected = undefined;
  sync();
  get('headline').textContent = answer.headline;
  get('detail').textContent = answer.detail;
  get('scope').textContent = scope();
  renderStats();
  rawTable();
  draw();
  const category = sample.table.schema.fields.find((f) => f.type === 'category');
  prompt.suggestions([...(category ? ['按' + category.name + '分组，和整体方向一致吗？'] : []), '哪个点偏离拟合线最远？', '横纵轴交换一下', '只看整体相关性']);
}

function apply(plan: RelationPlan) {
  answer = resolveRelation(sample.table, plan);
  render();
}

function load(next: typeof sample) {
  const result = resolveRelation(next.table, initialRelation(next.table));
  prompt.cancel();
  prompt.question.value = '';
  sample = next;
  answer = result;
  const schema = sample.table.schema;
  const numbers = schema.fields.filter((f) => f.type === 'number');
  const categories = schema.fields.filter((f) => f.type === 'category');
  get('schema').textContent = JSON.stringify(schema, null, 2);
  for (const axis of [horizontal, vertical]) axis.replaceChildren(...numbers.map((f) => new Option(f.name, f.id)));
  group.replaceChildren(new Option('不分组', ''), ...categories.map((f) => new Option(f.name, f.id)));
  group.disabled = !categories.length;
  reading.querySelector<HTMLOptionElement>('[value="groups"]')!.disabled = !categories.length;
  (tabs[0] as HTMLAnchorElement).href = './insight.html' + (RELATION_SAMPLES.slice(1).includes(next) ? '?dataset=' + sample.id : '');
  render();
}

function edit(open: boolean) {
  editor.hidden = !open;
  get('paste').setAttribute('aria-expanded', String(open));
  get('error').textContent = '';
  if (open) {
    prompt.cancel();
    input.focus();
  } else input.value = '';
}

get('paste').onclick = () => edit(Boolean(editor.hidden));
get('discard').onclick = () => edit(false);
editor.onsubmit = (event) => {
  event.preventDefault();
  try {
    const local = { id: 'local', title: '粘贴的表格', table: parseRelationTable(input.value) };
    load(local);
    const i = samples.findIndex((s) => s.id === 'local');
    if (i === -1) {
      samples.push(local);
      dataset.add(new Option(local.title, local.id));
    } else samples[i] = local;
    dataset.value = local.id;
    edit(false);
  } catch (error) {
    get('error').textContent = (error as Error).message;
  }
};

for (const item of samples) dataset.add(new Option(item.title, item.id));
dataset.onchange = () => {
  edit(false);
  load(samples[dataset.selectedIndex]);
};
function change(control: HTMLElement) {
  prompt.cancel();
  let x = horizontal.value,
    y = vertical.value;
  if (control === get('swap') || x === y) [x, y] = [answer.plan.y, answer.plan.x];
  let mode = reading.value as RelationPlan['reading'];
  let key = group.value;
  if (control === group && mode !== 'deviation') mode = key ? 'groups' : 'overall';
  if (mode === 'groups' && !key) key = group.options[1].value;
  if (mode === 'overall') key = '';
  try {
    apply({ x, y, reading: mode, ...(key && { group: key }) });
  } catch (error) {
    sync();
    get('feedback').textContent = (error as Error).message;
  }
}
for (const select of [horizontal, vertical, group, reading]) select.onchange = () => change(select);
get('swap').onclick = () => change(get('swap'));

plot.onclick = (event) => {
  const row = (event.target as Element).closest('[data-row]');
  if (row) inspect(Number(row.getAttribute('data-row')));
};
plot.tabIndex = 0;
plot.setAttribute('aria-label', '散点图。左右键逐条核对，Escape 返回解读。');
plot.onkeydown = (event) => {
  const points = answer.plot.points;
  if (event.key === 'Escape') inspect(undefined);
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
  event.preventDefault();
  const i = points.findIndex((p) => p.id === (inspected ?? answer.plot.focus?.id));
  const step = event.key === 'ArrowRight' ? 1 : -1;
  const next = i < 0 ? (step === 1 ? 0 : points.length - 1) : (i + step + points.length) % points.length;
  inspect(points[next].id);
};
const reset = document.createElement('button');
reset.type = 'button';
reset.id = 'reset-point';
reset.textContent = '回到解读';
reset.onclick = () => inspect(undefined);
get('verify').before(reset);
get('verify').onclick = () => {
  (get('rows-detail') as HTMLDetailsElement).open = true;
  (rows.querySelector('[aria-selected="true"]') ?? rows).scrollIntoView({ block: 'center' });
};
get('save-chart').onclick = () => saveSvg(relationSvg(answer, scope(), dark, inspected), '指标关系');
load(sample);
const observer = new ResizeObserver(draw);
observer.observe(plot);
const off = onThemeChange((theme) => {
  dark = theme.dark;
  renderStats();
  draw();
});
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    observer.disconnect();
    off();
  }
});
