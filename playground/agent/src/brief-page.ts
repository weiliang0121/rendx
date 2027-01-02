import { mountBindingPrompt } from './binding-prompt';
import { BRIEF_SAMPLES } from './brief-samples';
import { BRIEF_READINGS, requestBrief } from './brief-transport';
import { READINGS } from './insight';
import { resolvePresentation } from './presentation';
import { examplesFor } from './presentation-examples';
import { requestPresentation } from './presentation-transport';
import { enableDensity, showPresentation } from './presentation-view';

import type { BriefPlan } from './brief-transport';
import type { PresentationPlan } from './presentation-transport';

const get = (id: string) => document.getElementById(id)!;
const select = (id: string) => get(id) as HTMLSelectElement;
const source = select('dataset');
const axis = select('axis');
const metrics = select('metrics');
const reading = select('reading');
const mark = select('mark-type');
const params = new URL(document.baseURI).searchParams;
const density = params.get('mode') === 'density' ? await import('./density-page') : undefined;
const auto = !!density || params.get('mode') === 'auto';
const samples = density ? [density.DENSITY_SAMPLE, ...BRIEF_SAMPLES] : BRIEF_SAMPLES;
const examples = get('examples');
let sample = samples.find((item) => item.dataset.schema.datasetId === params.get('dataset')) ?? samples[0];
let plan = sample.initial;
const { question, cancel, suggestions } = mountBindingPrompt<BriefPlan | PresentationPlan>(
  (text, signal) => (auto ? requestPresentation : requestBrief)(sample.dataset.schema, text, signal),
  (next) => ('format' in next ? present(next) : apply(next)),
  auto ? '正在选择回答方式…' : '正在选择要对照的指标…',
  auto ? '已按问题生成回答。' : '已按当前结果表生成两张图。',
);

function draw(next: PresentationPlan) {
  const { dataset } = sample;
  const result = resolvePresentation(dataset, next, sample.countUnit);
  const label = dataset.schema.fields.find((f) => f.id === next.label)!.name;
  const { datasetId, version, series } = next;
  const raw = result.format === 'number' ? dataset.bind({ datasetId, version, label: next.label, series }) : result.chart;
  const scope = sample.title + '  /  ' + { number: '读数', chart: '单图', pair: '双图' }[result.format];
  showPresentation(result, scope, label, raw, true);
  get('plan').textContent = JSON.stringify(next, null, 2);
}

// 展开只改变表现方式。保留原问题和字段，关闭时还原原来的读数。
function present(next: PresentationPlan, example?: HTMLButtonElement) {
  draw(next);
  const expand = get('expand');
  expand.hidden = next.format !== 'number';
  expand.setAttribute('aria-expanded', 'false');
  expand.textContent = '查看图表';
  expand.onclick = () => {
    cancel();
    const opened = expand.getAttribute('aria-expanded') === 'true';
    const axis = sample.dataset.schema.fields.find((f) => f.id === next.label)!;
    draw(opened ? next : { ...next, format: 'chart', mark: axis.type === 'time' ? 'line' : 'bar' });
    expand.setAttribute('aria-expanded', String(!opened));
    expand.textContent = opened ? '查看图表' : '只看读数';
  };
  for (const button of examples.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button === example));
  get('asked').textContent = question.value.trim();
  get('asked').removeAttribute('data-previous');
  density?.linkExample(next.datasetId, example?.textContent ?? undefined);
}

function loadExamples() {
  const { datasetId, version } = sample.dataset.schema;
  const items = (density?.densityExamples ?? examplesFor)(datasetId, version);
  examples.replaceChildren(
    ...items.map(({ title, question: text, plan }) => {
      const button = document.createElement('button');
      button.textContent = title;
      button.title = text;
      button.onclick = () => {
        cancel();
        question.value = text;
        present(plan, button);
      };
      return button;
    }),
  );
  const buttons = examples.querySelectorAll('button');
  // 固定示例只做本地演示，点击生成按钮才将问题发送给模型。
  const start = params.get('example');
  // 从其他页带着数据集进来时，优先展示能切换标注的例子。明确指定的问法优先。
  const firstChart = density ? items.findIndex(({ plan }) => plan.format === 'chart' && plan.reading !== 'plain') : 0;
  const active = buttons[items.findIndex((item) => item.title === start)] ?? buttons[firstChart] ?? buttons[0];
  active.click();
  question.placeholder = buttons[0].title;
}

function choices(label: string) {
  const fields = sample.dataset.schema.fields;
  const time = fields.some((field) => field.id === label && field.type === 'time');
  const numbers = fields.filter((f) => f.type === 'number');
  const pairs = numbers.flatMap((a) => numbers.filter((b) => a !== b && a.unit === b.unit).map((b) => [a, b]));
  return time ? [...numbers.map((f) => [f]), ...pairs] : pairs;
}

function apply(next: BriefPlan) {
  const result = resolvePresentation(sample.dataset, { ...next, format: 'pair' }, sample.countUnit);
  if (result.format !== 'pair') throw new Error('请提供多图回答计划。');
  const reset = plan.datasetId !== next.datasetId || plan.version !== next.version || plan.label !== next.label;
  plan = next;
  axis.value = plan.label;
  mark.value = plan.mark;
  metrics.replaceChildren(...choices(plan.label).map((fields) => new Option(fields.map((f) => f.name).join(' 与 '), JSON.stringify(fields.map((f) => f.id)))));
  metrics.value = JSON.stringify(plan.series);
  const pair = plan.series.length === 2;
  reading.replaceChildren(
    ...Object.entries(BRIEF_READINGS)
      .filter(([key]) => (key === 'gap') === pair)
      .map(([id, title]) => new Option(title, id)),
  );
  reading.value = plan.reading;
  reading.disabled = pair;
  get('plan').textContent = JSON.stringify(plan, null, 2);
  showPresentation(result, sample.title + '  /  ' + (result.brief.primary.insight.kind === 'higher' ? '逐项对比' : READINGS[result.brief.primary.insight.kind]), axis.selectedOptions[0].text, result.chart, reset);
}

function load() {
  cancel();
  question.value = '';
  sample = samples[source.selectedIndex];
  get('hourly-link').hidden = sample !== density?.DENSITY_SAMPLE;
  const { schema } = sample.dataset;
  get('schema').textContent = JSON.stringify(schema, null, 2);
  const link = get('switch-mode') as HTMLAnchorElement;
  link.href = './brief.html?' + new URLSearchParams({ ...(!auto && { mode: 'auto' }), dataset: schema.datasetId });
  if (auto) {
    (get('density-link') as HTMLAnchorElement).href = './brief.html?' + new URLSearchParams({ mode: density ? 'auto' : 'density', dataset: schema.datasetId });
    return loadExamples();
  }
  axis.replaceChildren(...schema.fields.filter((f) => f.type !== 'number' && choices(f.id).length > 0).map((f) => new Option(f.name, f.id)));
  suggestions(sample.questions);
  question.placeholder = sample.questions[0];
  apply(sample.initial);
}

if (auto) {
  document.body.classList.add('adaptive');
  const title = density ? '按需标注' : '按需回答';
  document.title = title + ' · Rendx Playground';
  document.querySelector('h1')!.textContent = title;
  if (density) {
    get('density-link').textContent = '按需回答';
    enableDensity(density.mountDensity);
    density.offerHourlySample(question);
  }
  get('switch-mode').textContent = '多图回答';
  get('presets').hidden = false;
  get('asked').hidden = false;
  question.addEventListener('input', () => get('asked').toggleAttribute('data-previous', question.value.trim() !== get('asked').textContent));
  get('answer').before(get('model-form'), get('feedback'));
}
for (const item of samples) source.add(new Option(item.title, item.dataset.schema.datasetId));
source.value = sample.dataset.schema.datasetId;
source.onchange = load;
load();
for (const field of [metrics, axis, mark, reading]) {
  field.onchange = () => {
    cancel();
    const ids = choices(axis.value).map((fields) => fields.map((f) => f.id));
    const series = ids.find((group) => JSON.stringify(group) === metrics.value) ?? ids[0];
    const kind = series.length === 2 ? 'gap' : reading.value === 'gap' ? 'change' : (reading.value as BriefPlan['reading']);
    apply({ ...plan, label: axis.value, series, reading: kind, mark: mark.value as BriefPlan['mark'] });
  };
}
window.addEventListener('pagehide', () => cancel());
