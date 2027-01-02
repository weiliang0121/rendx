import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { mountPlanPrompt } from './plan-prompt';
import { initialComposition, MIX_READINGS, percentValue, quantity, resolveComposition } from './composition';
import controls from './composition-controls.html?raw';
import { compositionColors, compositionHeatmap, compositionRings } from './composition-figure';
import { COMPOSITION_SAMPLES, parseCompositionTable } from './composition-samples';
import { COMPARISON_HEADERS, comparisonRows, compositionSvg } from './composition-svg';
import { requestComposition } from './composition-transport';
import { saveSvg } from './save-svg';
import './composition-page.css';

import type { CompositionPlan } from './composition-transport';

const get = (id: string) => document.getElementById(id)!;
const field = (id: string) => get(id) as HTMLSelectElement;
const tabs = document.querySelectorAll('.reading-tabs a');
tabs[0].removeAttribute('aria-current');
tabs[2].setAttribute('aria-current', 'page');
document.body.classList.add('compositions');
document.querySelector('.controls')!.outerHTML = controls;
for (const id of ['goal-editor', 'goal-toggle', 'compare', 'legend', 'steps']) get(id).remove();
get('evidence').setAttribute('aria-label', '分项原值和占比变化');
get('question-label').textContent = '想看哪一项的占比变化？';
get('model-form').querySelector('p')!.textContent = '只发送分项名、总期数、当前选择和本轮问题。可用「第 2 期」「上期」指代期间，表内日期和数值留在本地。';
get('plan-detail').querySelector('span')!.textContent = '期次、分项与读法';
document.querySelector('.charts')!.insertAdjacentHTML(
  'afterend',
  `
<section class="matrix" aria-label="各期分项占比">
 <div><h3>各期占比</h3><button type="button" id="weekly"></button></div>
 <p>点选色块切换本期，按住 Shift 点选参照期。也可用方向键切换期间和分项。</p>
 <div tabindex="0" aria-label="各期占比热力图" id="heatmap"></div>
 <div id="hits"></div>
</section>`,
);
const dataset = field('dataset');
const from = field('from');
const to = field('to');
const reading = field('reading');
const part = field('part');
const plot = get('plot');
const heat = get('heatmap');
const rows = get('rows') as HTMLTableElement;
const editor = get('import-table') as HTMLFormElement;
const input = get('source') as HTMLTextAreaElement;
const samples = [...COMPOSITION_SAMPLES];
let sample = samples.find((s) => s.id === new URL(document.baseURI).searchParams.get('dataset')) ?? samples[0];
let answer = resolveComposition(sample.table, initialComposition(sample.table));
let dark = themeState().dark;
mountThemeToggle(document.querySelector('.topbar-end'));
const schema = () => ({ fields: sample.table.fields, count: sample.table.periods.length });
const prompt = mountPlanPrompt<CompositionPlan>({
  request: (text, signal) => requestComposition(schema(), answer.context, text, signal),
  apply,
  pending: '正在选择对照期和分项…',
  success: () => answer.headline + '。' + answer.detail,
});
prompt.question.placeholder = '例如，哪一项原值变化最大？';

function scope() {
  return [sample.title, sample.id === 'local' ? '本地' : '模拟', sample.unit, MIX_READINGS[answer.plan.reading]].filter(Boolean).join('  ·  ');
}

let activePeriod: 'from' | 'to' = 'to';
function pinLabels() {
  heat.querySelector('[data-gutter]')?.setAttribute('transform', 'translate(' + Math.max(0, heat.scrollLeft) + ' 0)');
}
heat.onscroll = pinLabels;

function draw() {
  const { plot: view } = answer;
  plot.innerHTML = compositionRings(view, Math.min(560, plot.clientWidth), dark);
  heat.innerHTML = compositionHeatmap(view, heat.clientWidth, dark);
  const gutter = Number(heat.querySelector('[data-gutter]')!.getAttribute('data-gutter'));
  const cell = heat.querySelector('rect[data-period="' + view[activePeriod] + '"]')!;
  const box = cell.getBoundingClientRect();
  const clip = heat.getBoundingClientRect();
  if (box.right > clip.right || box.left < clip.left + gutter) heat.scrollLeft += box.left - clip.left - (clip.width + gutter) / 2;
  pinLabels();
}

function evidence() {
  const colors = compositionColors(dark);
  const panel = get('evidence');
  const restore = panel.contains(document.activeElement);
  const header = document.createElement('div');
  for (const name of COMPARISON_HEADERS) {
    const span = document.createElement('span');
    span.textContent = name;
    header.append(span);
  }
  panel.replaceChildren(header);
  comparisonRows(answer).forEach((row, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.style.setProperty('--tone', colors[i]);
    button.setAttribute('aria-pressed', String(i === answer.plot.focus));
    button.setAttribute('aria-label', '解读' + row[0] + '，参照值 ' + row[1] + '，本期值 ' + row[2] + '，原值差 ' + row[3] + '，占比变化（百分点）' + row[4]);
    if (answer.winners.length > 1 && answer.winners.includes(i)) button.dataset.tied = 'true';
    for (const item of row) {
      const span = document.createElement('span');
      span.textContent = item;
      button.append(span);
    }
    button.onclick = () => selectPart(i);
    panel.append(button);
    if (restore && i === answer.plot.focus) button.focus({ preventScroll: true });
  });
}

function rawTable() {
  const { fields, frames, focus, from: a, to: b, hits } = answer.plot;
  rows.replaceChildren();
  const head = rows.createTHead().insertRow();
  for (const name of ['期间', ...fields, '合计']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = name;
    head.append(th);
  }
  const body = rows.createTBody();
  frames.forEach((f, i) => {
    const tr = body.insertRow();
    tr.dataset.period = String(i);
    const period = tr.insertCell();
    const jump = document.createElement('button');
    jump.textContent = f.label;
    jump.onclick = () => {
      changePeriod(i, false, focus);
      plot.scrollIntoView({ block: 'nearest' });
    };
    period.append(jump, i === a ? ' · 参照' : i === b ? ' · 本期' : '', hits?.includes(i) ? ' · 周峰值' : '');
    f.values.forEach((v, j) => {
      const cell = tr.insertCell();
      cell.dataset.part = String(j);
      cell.textContent = quantity(v);
      if (j === focus && (i === a || i === b || hits?.includes(i))) {
        cell.dataset.evidence = 'selected';
        cell.style.setProperty('--tone', 'var(--accent)');
      }
    });
    tr.insertCell().textContent = quantity(f.total);
  });
  get('dimensions').textContent = frames.length + ' 期 · ' + fields.length + ' 个分项';
}

function render() {
  const { plot: view, plan } = answer;
  const { fields, frames, focus, hits } = view;
  const current = frames[plan.to];
  dataset.value = sample.id;
  from.value = String(plan.from);
  to.value = String(plan.to);
  part.value = String(focus);
  reading.value = plan.reading;
  get('plan').textContent = JSON.stringify(plan, null, 2);
  get('headline').textContent = answer.headline;
  get('detail').textContent = answer.detail;
  get('scope').textContent = scope();
  get('caption').textContent = current.label + '　' + fields[focus] + ' ' + quantity(current.values[focus]) + (current.shares ? ' / ' + quantity(current.total) + '，占比 ' + percentValue(current.shares[focus]) + '%' : '，占比不可用');
  get('weekly').textContent = plan.reading === 'repeat' ? '回到两期对照' : '查每周峰值';
  get('hits').replaceChildren(
    ...(hits ?? []).map((i) => {
      const button = document.createElement('button');
      button.textContent = frames[i].label;
      button.onclick = () => changePeriod(i, false, focus);
      return button;
    }),
  );
  evidence();
  rawTable();
  draw();
  prompt.suggestions(['哪一项原值变化最大？', '这一项是自身增长，还是其他项减少了？', '交换两期再看', '这一项每周哪天占比最高？']);
}

function apply(plan: CompositionPlan) {
  const next = resolveComposition(sample.table, plan, answer.plot.focus);
  activePeriod = plan.from !== answer.plan.from && plan.to === answer.plan.to ? 'from' : 'to';
  answer = next;
  render();
}

function choose(a: number, b: number, mode: CompositionPlan['reading'], index: number) {
  prompt.cancel();
  if (a === b) [a, b] = [answer.plan.to, answer.plan.from];
  apply({ from: a, to: b, reading: mode, ...((mode === 'part' || mode === 'repeat') && { part: index }) });
}
function selectPart(i: number) {
  choose(answer.plan.from, answer.plan.to, answer.plan.reading === 'repeat' ? 'repeat' : 'part', i);
}
function changePeriod(i: number, reference: boolean, index: number) {
  choose(reference ? i : answer.plan.from, reference ? answer.plan.to : i, answer.plan.reading === 'repeat' ? 'repeat' : 'part', index);
}
function load(next: typeof sample) {
  const result = resolveComposition(next.table, initialComposition(next.table));
  prompt.cancel();
  prompt.question.value = '';
  activePeriod = 'to';
  sample = next;
  answer = result;
  get('schema').textContent = JSON.stringify(schema(), null, 2);
  for (const control of [from, to]) control.replaceChildren(...sample.table.periods.map(({ label }, i) => new Option(label, String(i))));
  part.replaceChildren(...sample.table.fields.map((name, i) => new Option(name, String(i))));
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
    const local = { id: 'local', title: '粘贴的表格', unit: '', table: parseCompositionTable(input.value) };
    load(local);
    const i = samples.findIndex((s) => s.id === local.id);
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
for (const [key, name] of Object.entries(MIX_READINGS)) reading.add(new Option(name, key));
dataset.onchange = () => {
  edit(false);
  load(samples[dataset.selectedIndex]);
};
for (const select of [from, to, reading]) select.onchange = () => choose(Number(from.value), Number(to.value), reading.value as CompositionPlan['reading'], Number(part.value));
part.onchange = () => selectPart(Number(part.value));
get('swap').onclick = () => choose(answer.plan.to, answer.plan.from, answer.plan.reading, answer.plot.focus);
get('weekly').onclick = () => choose(answer.plan.from, answer.plan.to, answer.plan.reading === 'repeat' ? 'part' : 'repeat', answer.plot.focus);
plot.onclick = (event) => {
  const path = (event.target as Element).closest('path[data-part]');
  if (path) selectPart(Number(path.getAttribute('data-part')));
};
heat.onclick = (event) => {
  const cell = (event.target as Element).closest('rect[data-part]');
  if (cell) changePeriod(Number(cell.getAttribute('data-period')), event.shiftKey, Number(cell.getAttribute('data-part')));
};
heat.onkeydown = (event) => {
  const { fields, frames, focus, from: a, to: b } = answer.plot;
  if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
  event.preventDefault();
  const period = event.shiftKey ? a : b;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') changePeriod(Math.max(0, Math.min(frames.length - 1, period + (event.key === 'ArrowLeft' ? -1 : 1))), event.shiftKey, focus);
  else selectPart(Math.max(0, Math.min(fields.length - 1, focus + (event.key === 'ArrowUp' ? -1 : 1))));
};
get('verify').onclick = () => {
  (get('rows-detail') as HTMLDetailsElement).open = true;
  rows.querySelector('tr[data-period="' + answer.plan.to + '"] td[data-part="' + answer.plot.focus + '"]')!.scrollIntoView({ block: 'center' });
};
get('save-chart').onclick = () => saveSvg(compositionSvg(answer, scope(), dark), '分项构成');
load(sample);
const observer = new ResizeObserver(draw);
observer.observe(plot);
observer.observe(heat);
const off = onThemeChange((theme) => {
  dark = theme.dark;
  evidence();
  draw();
});
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) {
    observer.disconnect();
    off();
  }
});
