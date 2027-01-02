import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { mountBindingPrompt } from './binding-prompt';
import { answerHourly, degrees, hourLabel } from './hourly-answer';
import { hourlyBoxes, TEMPERATURE_DAYS, TEMPERATURE_READINGS } from './hourly-data';
import { hourlyFigure } from './hourly-figure';
import { highlightRows, mountReview } from './hourly-review';
import { hourlySvg } from './hourly-svg';
import { isPatternIntent, requestHourly } from './hourly-transport';
import { saveSvg } from './save-svg';

import type { HourBox } from './hourly-data';
import type { HourlyTurn } from './hourly-review';
import type { HourlyPlan } from './hourly-transport';

const get = (id: string) => document.getElementById(id)!;
const day = get('day') as HTMLSelectElement;
const other = get('other') as HTMLSelectElement;
const records = get('records') as HTMLDetailsElement;
const plot = get('plot');
const sheet = get('sheet');
const presets = document.querySelectorAll<HTMLButtonElement>('[data-intent]');
const back = get('back') as HTMLButtonElement;
let dark = themeState().dark;
let boxes = hourlyBoxes(TEMPERATURE_READINGS);
let width = 0;
let cursor = 0;
mountThemeToggle(document.querySelector('.topbar-end'));
for (const date of TEMPERATURE_DAYS) day.add(new Option(date, date));

const stack: HourlyTurn[] = [];
const params = new URL(document.baseURI).searchParams;
const view = params.get('view');
const h = params.get('hour');
const initial: HourlyPlan = { intent: view === 'median' || view === 'outliers' || view === 'spread' || view === 'guide' || view === 'patterns' || view === 'isolated' || view === 'sustained' || view === 'recurring' ? view : 'overview' };
if (isPatternIntent(initial.intent) && h && /^(?:[01]?\d|2[0-3])$/.test(h)) initial.hour = Number(h);
let current: HourlyTurn = { request: initial, answer: answerHourly(boxes, initial), question: '', trace: 0 };
const review = mountReview(
  () => current,
  local,
  (index) => {
    prompt.cancel();
    current = { ...current, trace: index };
    highlightRows(current);
    paint();
  },
);

const prompt = mountBindingPrompt<HourlyPlan>(
  (question, signal) => requestHourly(question, { day: day.value, ...current.answer.plan }, signal),
  (plan) => apply(plan, prompt.question.value.trim()),
  '正在识别要看的小时和指标…',
  '',
);

// 由旧冷库页明确切换样例时，只带入草稿。链接和刷新均不会自动请求模型。
if (location.hash === '#draft') {
  history.replaceState(history.state, '', location.pathname + location.search);
  try {
    prompt.question.value = sessionStorage.getItem('rendx.hourly.draft') ?? '';
    sessionStorage.removeItem('rendx.hourly.draft');
  } catch {
    // 禁用存储时仍可在本页提问。
  }
}

function apply(plan: HourlyPlan, question = '') {
  // 只换画法时沿用同一份证据，保留正在核对的日期和原来的全局查找范围。
  const last = current.answer;
  const redraw = last.pattern && plan.intent === last.plan.intent && plan.hour === last.plan.hour && plan.side === last.plan.side && plan.mark !== undefined && plan.mark !== last.plan.mark;
  const answer = redraw ? { ...last, plan: { ...last.plan, mark: plan.mark }, evidence: false } : answerHourly(boxes, plan, last);
  const request = redraw ? { ...current.request, mark: plan.mark } : answer.evidence ? current.request : plan;
  stack.push(current);
  if (stack.length > 30) stack.shift();
  current = { request, answer, question, trace: redraw || answer.evidence ? current.trace : 0 };
  prompt.question.value = '';
  draw();
  if (answer.evidence) get('basis').scrollIntoView({ block: 'start' });
  else if (question) get('asked').scrollIntoView({ block: 'nearest' });
}

function local(plan: HourlyPlan) {
  prompt.cancel();
  apply(plan);
}

day.onchange = () => {
  prompt.cancel();
  // 日期变化后重做原请求。「波动最大」需要重新排名，显式选中的小时则保持不变。
  boxes = hourlyBoxes(TEMPERATURE_READINGS.filter((r) => day.value === 'all' || r.date === day.value));
  stack.length = 0;
  const request = current.request.intent === 'guide' ? current.answer.plan : current.request;
  current = { request, answer: answerHourly(boxes, request), question: '', trace: 0 };
  draw();
};
back.onclick = () => {
  prompt.cancel();
  current = stack.pop()!;
  draw();
};
for (const button of presets) button.onclick = () => local({ intent: button.dataset.intent as HourlyPlan['intent'] });
get('compare').onclick = () => local({ intent: 'compare', hour: current.answer.plan.hour, other: current.answer.plan.hour! - 1 });
other.onchange = () => {
  if (other.value) local({ intent: 'compare', hour: current.answer.plan.hour, other: Number(other.value) });
};
get('unusual').onclick = () => local({ intent: 'outliers', hour: current.answer.plan.hour });
get('evidence').onclick = () => local({ intent: 'evidence' });

function table(box: HourBox) {
  // 每个单元格保留实测时刻。日期间没有插值或连续折线。
  const rows = get('rows') as HTMLTableElement;
  rows.replaceChildren();
  const header = rows.createTHead().insertRow();
  for (const label of ['日期', ...box.rows.slice(0, 12).map((r) => r.time)]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    header.append(th);
  }
  const body = rows.createTBody();
  let tr: HTMLTableRowElement | undefined;
  let date = '';
  for (const row of box.rows) {
    if (!tr || date !== row.date) {
      tr = body.insertRow();
      const th = document.createElement('th');
      th.scope = 'row';
      date = row.date;
      th.textContent = date;
      tr.append(th);
    }
    const cell = tr.insertCell();
    const unusual = box.unusual.includes(row);
    if (unusual) cell.dataset.outlier = 'true';
    cell.textContent = degrees(row.value) + (unusual ? ' *' : '');
    cell.title = row.date + ' ' + row.time + ' · ' + degrees(row.value) + ' ℃' + (unusual ? ' · 离群' : '');
  }
}

function showBasis(box: HourBox) {
  for (const button of get('tabs').querySelectorAll('button')) button.setAttribute('aria-pressed', String(+button.value === box.hour));
  const stats = { 下须: box.min, 下四分位数: box.q1, 中位数: box.q2, 上四分位数: box.q3, 上须: box.max, 四分位距: box.iqr };
  get('stats').replaceChildren(
    ...Object.entries(stats).map(([label, value]) => {
      const wrap = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = label;
      dd.textContent = degrees(value) + ' ℃';
      wrap.append(dt, dd);
      return wrap;
    }),
  );
  get('bounds').textContent = '箱体上下沿相差 ' + degrees(box.iqr) + ' ℃。从两端各向外延伸 1.5 倍四分位距，得到下界 ' + degrees(box.lowerFence) + ' ℃ 和上界 ' + degrees(box.upperFence) + ' ℃。箱须止于界内最远的实测值。';
  const times = get('timestamps');
  times.textContent = box.unusual.length ? '离群读数' : '该小时没有离群读数。';
  for (const r of box.unusual) {
    const label = document.createElement('span');
    label.textContent = r.date.slice(5) + ' ' + r.time + ' · ' + degrees(r.value) + ' ℃';
    times.append(label);
  }
  records.querySelector('summary')!.textContent = hourLabel(box.hour) + '原始读数 · ' + box.count + ' 条（℃）' + (box.unusual.length ? '　* 离群' : '');
  table(box);
  highlightRows(current);
}

function inspect(hour: number, move = false) {
  cursor = hour;
  const box = boxes[hour];
  const target = plot.querySelector<SVGRectElement>('[data-hour="' + hour + '"]')!;
  plot.querySelector('[data-cursor]')?.removeAttribute('data-cursor');
  target.dataset.cursor = '';
  get('readout').textContent = hourLabel(hour) + '　中位数 ' + degrees(box.q2) + ' ℃　·　中间 50% 在 ' + degrees(box.q1) + ' 至 ' + degrees(box.q3) + ' ℃　·　离群 ' + box.unusual.length + ' 次';
  if (move && sheet.scrollWidth > sheet.clientWidth) sheet.scrollLeft = target.x.baseVal.value + target.width.baseVal.value / 2 - sheet.clientWidth / 2;
}

function paint() {
  width = Math.max(sheet.clientWidth, 720);
  review(dark);
  plot.innerHTML = hourlyFigure(boxes, current.answer.plan, width, dark, current.answer.pattern?.traces[current.trace]);
  inspect(current.answer.plan.hour ?? 0, true);
}

function draw() {
  const { plan, headline, detail, evidence } = current.answer;
  const { hour } = plan;
  const selected = hour !== undefined;
  const all = day.value === 'all';
  const dates = all ? TEMPERATURE_DAYS[0] + ' 至 ' + TEMPERATURE_DAYS[TEMPERATURE_DAYS.length - 1] : day.value;
  const total = boxes.reduce((s, b) => s + b.count, 0);
  get('scope').textContent = '模拟数据 · ' + dates + ' · 每 5 分钟一次 · ' + total.toLocaleString('en-US') + ' 条';
  get('grouping').textContent = (all ? '跨日同小时汇总' : '单日分布') + ' · 每箱 ' + boxes[0].count + ' 次测温';
  get('asked').textContent = current.question;
  get('asked').hidden = !current.question;
  get('headline').textContent = headline;
  get('detail').textContent = detail;
  back.disabled = !stack.length;
  for (const button of presets) button.setAttribute('aria-pressed', String(plan.intent === button.dataset.intent && (current.request.hour === undefined || plan.intent === 'guide')));
  get('basis').hidden = get('actions').hidden = !selected;
  if (selected) {
    get('focus').textContent = '已选 ' + hourLabel(hour);
    (get('compare') as HTMLButtonElement).disabled = hour === 0;
    other.replaceChildren(new Option('与其他小时比较…', ''), ...boxes.filter((b) => b.hour !== hour).map((b) => new Option(hourLabel(b.hour), String(b.hour))));
    if (plan.intent === 'compare') other.value = String(plan.other);
    const tabs = get('tabs');
    tabs.replaceChildren();
    for (const h of [hour, plan.other]) {
      if (h === undefined) continue;
      const button = document.createElement('button');
      button.textContent = hourLabel(h);
      button.value = String(h);
      button.onclick = () => showBasis(boxes[h]);
      tabs.append(button);
    }
    records.open = evidence;
    showBasis(boxes[hour]);
  }
  prompt.suggestions(current.answer.pattern ? ['换成柱状图。', '这个小时有跨日重复的时段吗？', '给我看刚才那段的原始记录。'] : selected ? [hour === 0 ? '这个小时和 1 点比呢？' : '这个小时和前一个小时比呢？', '给我看原始测温记录。', '这里的箱须怎么看？'] : ['哪个小时的中位数最高？', '哪一小时波动最大？']);
  paint();
}
function selectHour(hour: number) {
  const { intent, mark, side } = current.request;
  local(isPatternIntent(intent) ? { intent, hour, mark, side } : { intent: 'explain', hour });
}
plot.onkeydown = (event) => {
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    inspect(Math.max(0, Math.min(23, cursor + (event.key === 'ArrowRight' ? 1 : -1))), true);
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    selectHour(cursor);
  }
};
function hit(event: MouseEvent) {
  return (event.target as Element).closest('[data-hour]')?.getAttribute('data-hour');
}
plot.onclick = (event) => {
  const hour = hit(event);
  if (hour) selectHour(Number(hour));
};
plot.onpointerover = (event) => {
  const hour = hit(event);
  if (hour) inspect(+hour);
};
plot.onpointerleave = () => inspect(current.answer.plan.hour ?? 0);

get('export').onclick = () => saveSvg(hourlySvg(boxes, current, get('scope').textContent!, dark), '冷库温度-小时分布-' + day.value);
draw();
const resize = new ResizeObserver(() => {
  if (width !== Math.max(sheet.clientWidth, 720)) paint();
});
resize.observe(sheet);
const unwatch = onThemeChange((state) => {
  dark = state.dark;
  paint();
});
window.addEventListener('pagehide', (event) => {
  prompt.cancel();
  if (!event.persisted) {
    resize.disconnect();
    unwatch();
  }
});
