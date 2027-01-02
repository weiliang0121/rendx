import { mountThemeToggle, onThemeChange, themeState } from '../../shared/src/theme';
import { annotationDrawing } from './annotation-render';
import { ANNOTATION_SAMPLES, localWindow } from './annotation-samples';
import { chartColors, mountAgentChart } from './chart';
import { presentationFocus } from './presentation';
import { readingStats } from './reading-stats';
import { saveSvg } from './save-svg';

import type { AnnotationMode, AnnotationReport } from './annotation-render';
import type { ChartDrawing } from './chart';

const get = (id: string) => document.getElementById(id)!;
const picker = get('sample') as HTMLSelectElement;
const width = get('width') as HTMLSelectElement;
const modes = document.querySelectorAll<HTMLButtonElement>('[data-mode]');
const url = new URL(document.baseURI);
const initial = url.searchParams.get('mode');
let mode: AnnotationMode = initial === 'legacy' || initial === 'plain' ? initial : 'auto';
let dark = themeState().dark;
let sample = ANNOTATION_SAMPLES.find((s) => s.id === url.searchParams.get('sample')) ?? ANNOTATION_SAMPLES[0];
let focus = presentationFocus(sample.result)!;
let selected: string[] = [];
let region = localWindow(sample.result.chart, focus);

mountThemeToggle(document.querySelector('.topbar-end'));
for (const item of ANNOTATION_SAMPLES) picker.add(new Option(item.title, item.id));
picker.value = sample.id;
width.value = url.searchParams.get('width') ?? '';
if (width.selectedIndex < 0) width.selectedIndex = 0;

function describe(report: AnnotationReport, pixels: number) {
  const { points, segments, bars, overlaps } = report.obstruction;
  const count = points + segments + bars;
  const labels = report.boxes.length;
  const height = report.extraTop ? '外置增高 ' + report.extraTop + ' px' : labels ? '图内标注' : '无标签框';
  get('metrics').textContent = [pixels + ' px', height, labels + ' 个标签', '遮挡 ' + count + ' 处'].join(' · ');
  get('metrics').parentElement!.dataset.blocked = String(count + overlaps > 0);
  get('diagnostics').textContent = '数据点 ' + points + ' · 折线段 ' + segments + ' · 柱形 ' + bars + ' · 标签重叠 ' + overlaps + ' 对';
}

function drawing(localScale: boolean): ChartDrawing {
  return {
    localScale,
    annotate(session, data, theme, active) {
      const report = annotationDrawing(session, data, theme, active, mode);
      if (!localScale) describe(report, session.current.size.width);
      return report;
    },
  };
}
const plot = mountAgentChart(
  get('plot'),
  sample.result.chart,
  dark,
  (labels) => {
    selected = labels;
    const { chart } = sample.result;
    const middle = labels.length ? (chart.labels.indexOf(labels[0]) + chart.labels.indexOf(labels[labels.length - 1])) / 2 : undefined;
    move(middle);
  },
  undefined,
  drawing(false),
);
let detail: ReturnType<typeof mountAgentChart> | undefined;

function move(center?: number) {
  region = localWindow(sample.result.chart, focus, center);
  if (get('lens').hidden) return;
  const { start, end, chart } = region;
  get('range').textContent = chart.labels[0] + ' — ' + chart.labels[chart.labels.length - 1];
  (get('prev') as HTMLButtonElement).disabled = start === 0;
  (get('next') as HTMLButtonElement).disabled = end === sample.result.chart.labels.length - 1;
  const values = chart.series.flatMap((s) => s.values);
  get('scale').textContent = chart.mark === 'line' && Math.min(...values) !== Math.max(...values) ? '纵轴按窗口内的数值缩放。' : '纵轴保留零基线。';
  detail ??= mountAgentChart(
    get('detail'),
    chart,
    dark,
    (labels) => {
      selected = labels;
      plot.select(labels);
    },
    undefined,
    drawing(true),
  );
  detail.update(chart, dark, selected, mode === 'plain' ? undefined : region.focus);
}

function refresh() {
  const { result, question } = sample;
  const { chart } = result;
  const active = mode === 'plain' ? undefined : focus;
  const colors = chartColors(dark, active);
  for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  get('question').textContent = question;
  get('legend').replaceChildren(
    ...chart.series.map((series, i) => {
      const span = document.createElement('span');
      span.style.setProperty('--color', colors[i]);
      span.textContent = series.name + (chart.unit ? '（' + chart.unit + '）' : '');
      return span;
    }),
  );
  const stats = readingStats(result);
  const answer = active ? (stats.length ? stats : [result.headline]) : [];
  get('answer').replaceChildren(
    ...answer.map((text) => {
      const span = document.createElement('span');
      span.textContent = text;
      return span;
    }),
  );
  get('sheet').style.maxWidth = (width.value || 920) + 'px';
  plot.update(chart, dark, selected, active);
  move((region.start + region.end) / 2);
  url.searchParams.set('sample', sample.id);
  if (width.value) url.searchParams.set('width', width.value);
  else url.searchParams.delete('width');
  url.searchParams.set('mode', mode);
  if (location.protocol !== 'about:') history.replaceState(history.state, '', url);
}

picker.onchange = () => {
  sample = ANNOTATION_SAMPLES[picker.selectedIndex];
  focus = presentationFocus(sample.result)!;
  region = localWindow(sample.result.chart, focus);
  selected = [];
  refresh();
};
width.onchange = refresh;
for (const button of modes)
  button.onclick = () => {
    mode = button.dataset.mode as AnnotationMode;
    refresh();
  };
get('zoom').onclick = () => {
  const hidden = (get('lens').hidden = !get('lens').hidden);
  get('zoom').setAttribute('aria-expanded', String(!hidden));
  get('zoom').textContent = hidden ? '局部放大' : '收起局部图';
  if (hidden) {
    detail?.dispose();
    detail = undefined;
  } else move((region.start + region.end) / 2);
};
get('prev').onclick = () => move((region.start + region.end) / 2 - 1);
get('next').onclick = () => move((region.start + region.end) / 2 + 1);
get('reset').onclick = () => {
  selected = [];
  plot.select([]);
  move();
};
get('export').onclick = () => saveSvg(plot.svg(), sample.title + '-' + mode);
const unwatch = onThemeChange((state) => {
  dark = state.dark;
  refresh();
});
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  unwatch();
  detail?.dispose();
  plot.dispose();
});
refresh();
