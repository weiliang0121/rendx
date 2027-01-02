import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { analysisEvidence, analysisSample, parseAnalysisTable } from './analysis';
import layout from './analysis.html?raw';
import { analysisSvg, drawAnalysis, rangeStrip } from './analysis-figure';
import { createAnalysisSession } from './analysis-session';
import { ANALYSIS_READINGS, isCompositionReading, isRankingReading, isRelationReading, requestAnalysis } from './analysis-transport';
import { MIX_READINGS } from './composition';
import { COMPOSITION_SAMPLES } from './composition-samples';
import { READINGS } from './insight';
import { MAX_PROMPT } from './protocol';
import { saveSvg } from './save-svg';
import { getModel } from './transport';
import './analysis-page.css';

import type { AnalysisAnswer, AnalysisTable } from './analysis';
import type { AnalysisPlan, AnalysisReading } from './analysis-transport';

const get = (id: string) => document.getElementById(id)!;
const select = (id: string) => get(id) as HTMLSelectElement;
const kindName = { trend: '趋势', distribution: '分布', relation: '关系', composition: '构成' };
const names = { ...READINGS, ...MIX_READINGS, box: '箱线与离群点', overall: '整体相关', deviation: '拟合偏差' };
document.title = '读表分析 · Rendx Agent';
document.body.classList.add('analysis');
get('history').remove();
document.querySelector('.new-chat')!.remove();
document.querySelector('footer')!.remove();
get('thread').outerHTML = layout;
const dataset = select('dataset'),
  field = select('field'),
  start = select('start'),
  end = select('end');
const chart = get('chart'),
  strip = get('strip'),
  turns = get('turns');
const readingSelect = select('reading'),
  vertical = select('other');
const editor = get('import') as HTMLDialogElement,
  raw = get('raw') as HTMLDialogElement;
const question = get('question') as HTMLTextAreaElement;
const form = get('model-form') as HTMLFormElement;
const feedback = get('feedback');
const samples = COMPOSITION_SAMPLES.map((s) => ({ ...s, table: analysisSample(s.table) }));
let sample = samples[0];
let session: ReturnType<typeof createAnalysisSession>;
let currentStrip: SVGSVGElement;
let dark = themeState().dark;
let pending: AbortController | undefined;
let drag: { id: number; first: number; last: number } | undefined;
mountThemeToggle(document.querySelector('.topbar-end'));
const rangeName = (a: number, b: number) => session.table.labels[a] + ' – ' + session.table.labels[b];
const scope = () => {
  const { start: a, end: b } = session.current.context;
  return [sample.title, sample.unit, rangeName(a, b), names[session.current.plan.reading]].filter(Boolean).join(' · ');
};

function prepare(answer: AnalysisAnswer, table: AnalysisTable) {
  const { start: a, end: b, focus } = answer.context;
  const width = Math.max(260, chart.clientWidth);
  const figure = drawAnalysis(answer, width, dark);
  const overview = rangeStrip(table, focus, a, b, strip.clientWidth);
  return () => {
    chart.replaceChildren(figure);
    chart.dataset.kind = answer.kind;
    currentStrip = overview;
    strip.replaceChildren(overview);
  };
}

function draw() {
  try {
    prepare(session.current, session.table)();
  } catch (error) {
    feedback.textContent = (error as Error).message;
  }
}

function history() {
  const { size, active } = session;
  for (let i = turns.childElementCount; i < size; i++) {
    const turn = session.turn(i)!;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.turn = String(i);
    const label = document.createElement('small');
    const q = document.createElement('strong');
    const summary = document.createElement('span');
    label.textContent = String(i + 1).padStart(2, '0') + '　' + kindName[turn.kind] + ' · ' + (turn.end - turn.start + 1) + ' 期' + (turn.parent === i - 1 ? '' : ' · 接第 ' + (turn.parent + 1) + ' 轮');
    q.textContent = turn.question;
    summary.textContent = turn.headline;
    button.append(label, q, summary);
    button.title = rangeName(turn.start, turn.end) + '，点击回到这一轮';
    button.onclick = () => update(() => session.focus(i));
    turns.append(button);
  }
  for (const [i, item] of Array.from(turns.children).entries()) item.setAttribute('aria-pressed', String(i === active));
  const current = turns.children[active] as HTMLElement;
  const top = current.getBoundingClientRect().top - turns.getBoundingClientRect().top;
  if (top < 0) turns.scrollTop += top;
  else if (top + current.offsetHeight > turns.clientHeight) turns.scrollTop += top + current.offsetHeight - turns.clientHeight;
}

function quick() {
  const { focus, other, reading } = session.current.context;
  const { fields, composition } = session.table.schema;
  const second = other ?? (focus === 0 ? 1 : 0);
  const menu = get('quick');
  menu.replaceChildren();
  function add(label: string, plan: AnalysisPlan) {
    if (plan.reading === reading) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.reading = plan.reading;
    button.textContent = label;
    button.onclick = () => apply(label, plan);
    menu.append(button);
  }
  add('哪段变化最大？', { reading: 'swing', field: focus });
  if (fields.length > 1) add('和' + fields[second] + '有什么关系？', { reading: 'overall', field: focus, other: second });
  if (reading === 'overall') add('哪个点偏离拟合线最远？', { reading: 'deviation', field: focus, other: second });
  add('分布里有离群点吗？', { reading: 'box', field: focus });
  if (composition) {
    add('谁的占比变化最大？', { reading: 'shift' });
    if (session.current.kind === 'composition') {
      add('它的原值也增长了吗？', { reading: 'part', field: focus });
      if (session.table.labels.every((l) => /^\d{4}-\d{2}-\d{2}$/.test(l))) add('每周哪天占比最高？', { reading: 'repeat', field: focus });
    }
  }
  if (reading === 'swing' || fields.length === 1) add('连续变化最长的是哪段？', { reading: 'streak', field: focus });
  if (reading !== 'change') add('首尾变化如何？', { reading: 'change', field: focus });
}

function render() {
  const { context, plan, headline, detail, kind } = session.current;
  const { start: a, end: b, focus, other } = context;
  const { fields, count } = session.table.schema;
  start.value = String(a);
  end.value = String(b);
  field.value = String(focus);
  for (const option of start.options) option.disabled = option.index > b - 2;
  for (const option of end.options) option.disabled = option.index < a + 2;
  (get('reset-range') as HTMLButtonElement).disabled = a === 0 && b === count - 1;
  get('angle').textContent = kindName[kind];
  readingSelect.value = plan.reading;
  get('field-label').textContent = kind === 'relation' ? '横轴' : '关注';
  get('y-label').hidden = other === undefined;
  if (other !== undefined) {
    vertical.value = String(other);
    for (const option of vertical.options) option.disabled = option.index === focus;
  }
  get('headline').textContent = headline;
  get('detail').textContent = detail;
  const metrics = other === undefined ? fields[focus] : fields[focus] + ' × ' + fields[other];
  get('caption').textContent = metrics + '　·　' + rangeName(a, b) + '　·　' + (b - a + 1) + ' 期' + (sample.unit ? '　·　' + sample.unit : '');
  question.placeholder = '接着问「' + fields[focus] + '」，或直接写出其他列名';
  quick();
  history();
}

function cancel(message = '') {
  pending?.abort();
  pending = undefined;
  get('cancel').hidden = true;
  get('send').hidden = false;
  feedback.textContent = message;
}
function update(change: () => void) {
  cancel();
  try {
    change();
  } catch (error) {
    // 下拉框或拖动预览已由浏览器改变，按最后成功的解读还原。
    dataset.value = sample.id;
    strip.replaceChildren(currentStrip);
    feedback.textContent = (error as Error).message;
  }
  render();
}
function apply(label: string, plan: AnalysisPlan, a = session.current.context.start, b = session.current.context.end) {
  update(() => session.append(label, plan, a, b));
}
function range(a: number, b: number) {
  const { context, plan } = session.current;
  strip.replaceChildren(currentStrip);
  if (a === context.start && b === context.end) return;
  if (b - a < 2 || a < 0 || b >= session.table.schema.count) {
    render();
    feedback.textContent = '请至少选择连续 3 期。';
    return;
  }
  apply('改看 ' + rangeName(a, b), plan, a, b);
}

function load(next: { id: string; title: string; unit: string; table: AnalysisTable }) {
  const fresh = createAnalysisSession(next.table, prepare);
  cancel();
  if (next.id === 'local') {
    const i = samples.findIndex((s) => s.id === next.id);
    if (i < 0) {
      samples.push(next);
      dataset.add(new Option(next.title, next.id));
    } else samples[i] = next;
  }
  sample = next;
  session = fresh;
  dataset.value = sample.id;
  turns.replaceChildren();
  question.value = '';
  get('source-note').textContent = [sample.id === 'local' ? '本地' : '模拟', sample.table.schema.count + ' 期', sample.table.schema.fields.length + ' 列', sample.unit].filter(Boolean).join(' · ');
  for (const control of [start, end]) control.replaceChildren(...sample.table.labels.map((l, i) => new Option(l, String(i))));
  const { fields, composition } = sample.table.schema;
  for (const control of [field, vertical]) control.replaceChildren(...fields.map((l, i) => new Option(l, String(i))));
  const readings = ANALYSIS_READINGS.filter((key) => (composition || !isCompositionReading(key)) && (fields.length > 1 || !isRelationReading(key)));
  readingSelect.replaceChildren(...readings.map((key) => new Option(names[key], key)));
}

function pick(i: number) {
  const { plan, kind, context } = session.current;
  if (i === context.focus && !isRankingReading(plan.reading)) return;
  const reading = kind === 'composition' && plan.reading !== 'repeat' ? 'part' : plan.reading;
  const other = context.other === i ? context.focus : context.other;
  apply('改看' + session.table.schema.fields[i], { reading, field: i, ...(other !== undefined && { other }) });
}
field.onchange = () => pick(Number(field.value));
vertical.onchange = () => {
  const { focus, reading } = session.current.context;
  const other = Number(vertical.value);
  apply('纵轴改看' + session.table.schema.fields[other], { reading, field: focus, other });
};
readingSelect.onchange = () => {
  const reading = readingSelect.value as AnalysisReading;
  const { focus, other } = session.current.context;
  const plan: AnalysisPlan = { reading };
  if (!isRankingReading(reading)) plan.field = focus;
  if (isRelationReading(reading)) plan.other = other ?? (focus === 0 ? 1 : 0);
  apply(names[reading], plan);
};
start.onchange = end.onchange = () => range(Number(start.value), Number(end.value));
get('reset-range').onclick = () => range(0, session.table.schema.count - 1);
get('restart').onclick = () => update(() => load(sample));
chart.onclick = (event) => {
  const part = (event.target as Element).closest('[data-part]');
  if (part && session.current.kind === 'composition') pick(Number(part.getAttribute('data-part')));
};

function pointerIndex(e: PointerEvent) {
  const rect = strip.getBoundingClientRect();
  const n = session.table.rows.length;
  return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - rect.left) / rect.width) * n)));
}
strip.onpointerdown = (e) => {
  if (e.button !== 0 || !e.isPrimary || drag) return;
  cancel();
  const first = pointerIndex(e);
  strip.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, first, last: first };
};
strip.onpointermove = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  drag.last = pointerIndex(e);
  strip.replaceChildren(rangeStrip(session.table, session.current.context.focus, Math.min(drag.first, drag.last), Math.max(drag.first, drag.last), strip.clientWidth));
};
strip.onpointerup = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const { first } = drag,
    last = pointerIndex(e);
  drag = undefined;
  range(Math.min(first, last), Math.max(first, last));
};
strip.onlostpointercapture = () => {
  if (drag) {
    drag = undefined;
    strip.replaceChildren(currentStrip);
  }
};

get('paste').onclick = () => {
  cancel();
  get('error').textContent = '';
  editor.showModal();
};
get('discard').onclick = () => editor.close();
const importForm = get('import-table') as HTMLFormElement;
editor.onclose = () => importForm.reset();
importForm.onsubmit = (e) => {
  e.preventDefault();
  try {
    const table = parseAnalysisTable((get('source') as HTMLTextAreaElement).value, (get('additive') as HTMLInputElement).checked);
    load({ id: 'local', title: '粘贴的表格', unit: '', table });
    render();
    editor.close();
  } catch (error) {
    get('error').textContent = (error as Error).message;
  }
};
get('inspect').onclick = () => {
  const { labels, rows, schema } = session.table;
  const { start: a, end: b, focus, other } = session.current.context;
  const marked = analysisEvidence(session.current);
  const table = get('rows') as HTMLTableElement;
  table.replaceChildren();
  const heading = table.createTHead().insertRow();
  for (const name of ['期间', ...schema.fields]) {
    const th = document.createElement('th');
    th.textContent = name;
    heading.append(th);
  }
  const body = table.createTBody();
  rows.forEach((row, i) => {
    const tr = body.insertRow();
    tr.dataset.row = String(i);
    if (i < a || i > b) tr.dataset.excluded = 'true';
    if (marked.includes(i)) tr.dataset.evidence = 'true';
    tr.insertCell().textContent = labels[i];
    row.forEach((v, j) => {
      const cell = tr.insertCell();
      cell.textContent = String(v);
      if (j === focus || j === other) cell.dataset.focus = 'true';
    });
  });
  get('raw-caption').textContent = rangeName(a, b) + '，共 ' + (b - a + 1) + ' 期。淡色行为区间外的记录。' + (marked.length ? '底色标出结论对应的行。' : '');
  raw.showModal();
  body.rows[marked[0] ?? a].scrollIntoView({ block: 'center' });
};
get('close-raw').onclick = () => raw.close();
get('save-chart').onclick = () => saveSvg(analysisSvg(session.current, scope(), dark), sample.title + '-' + names[session.current.plan.reading]);
question.maxLength = MAX_PROMPT;
question.oninput = () => cancel();
question.onkeydown = (e) => {
  if (!e.isComposing && e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    form.requestSubmit();
  }
};
get('cancel').onclick = () => cancel('已停止，当前分析保留。');
form.onsubmit = async (event) => {
  event.preventDefault();
  const prompt = question.value.trim();
  if (!prompt || pending) return;
  const controller = (pending = new AbortController());
  get('send').hidden = true;
  get('cancel').hidden = false;
  feedback.textContent = '正在解读…';
  try {
    const reply = await requestAnalysis(session.table.schema, session.current.context, prompt, controller.signal);
    if (controller !== pending) return;
    if ('question' in reply) return cancel(reply.question);
    question.value = '';
    apply(prompt, reply.plan);
  } catch (error) {
    if (controller === pending) cancel((error as Error).message);
  }
};
for (const item of samples) dataset.add(new Option(item.title, item.id));
dataset.onchange = () => update(() => load(samples[dataset.selectedIndex]));
load(sample);
render();
void getModel().then((model) => {
  form.hidden = !model;
  get('model').textContent = model ?? '本地模式';
  get('model').dataset.ready = String(!!model);
  get('privacy-note').textContent = (model ? '快捷问题直接在本地计算。输入问题并发送时，模型仅收到列名、行数、能否相加、区间序号、当前读法与字段、本次问题。' : '当前为本地模式，可点快捷问题分析。在开发服务配置模型后可自由追问。') + '换表或刷新会清空记录。';
});
const observer = new ResizeObserver(draw);
observer.observe(chart);
const off = onThemeChange((theme) => {
  dark = theme.dark;
  draw();
});
window.addEventListener('pagehide', (event) => {
  cancel();
  if (!event.persisted) {
    off();
    observer.disconnect();
  }
});
