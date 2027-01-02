// @vitest-environment node
import { expect, it } from 'vitest';

import { ANNOTATION_SAMPLES, localWindow } from '../../agent/src/annotation-samples';
import { presentationFocus } from '../../agent/src/presentation';
import { READING_TASKS, taskPresentation } from '../../agent/src/reading-tasks';

function sample(id: string) {
  const { result } = ANNOTATION_SAMPLES.find((item) => item.id === id)!;
  return { chart: result.chart, focus: presentationFocus(result)!, reading: result.reading };
}

it('三个密集案例之后按原顺序复用九道正式题的标注图，不带入作答信息', () => {
  expect(ANNOTATION_SAMPLES.map((item) => item.id)).toEqual(['dense', 'crossing', 'signed', ...READING_TASKS.map((task) => task.id)]);
  for (const [i, task] of READING_TASKS.entries()) {
    expect(ANNOTATION_SAMPLES[i + 3]).toEqual({ id: task.id, title: expect.any(String), question: task.question, result: taskPresentation(task, 'annotated') });
  }
});

it('密集折线保留小幅转折的前后读数，双线多次交叉，分组柱最大差距跨过零线', () => {
  const dense = sample('dense');
  expect(dense.reading).toBe('turn');
  expect(dense.chart.mark).toBe('line');
  const peak = dense.focus.index!;
  expect(dense.chart.labels[peak]).toBe('11:00');
  expect(dense.chart.series[0].values.slice(peak - 1, peak + 2)).toEqual([4.1, 4.4, 4]);
  for (const id of ['crossing', 'signed']) {
    const { chart, focus, reading } = sample(id);
    expect(reading).toBe('gap');
    expect(chart.mark).toBe(id === 'crossing' ? 'line' : 'bar');
    const [a, b] = chart.series;
    const gaps = a.values.map((v, i) => v - b.values[i]);
    const index = focus.index!;
    expect(focus.reference).toEqual({ series: 1, index });
    expect(Math.abs(gaps[index])).toBe(Math.max(...gaps.map(Math.abs)));
    if (chart.mark === 'line') expect(gaps.filter((v, i) => v * gaps[i - 1] < 0).length).toBeGreaterThan(5);
    else expect(a.values[index] * b.values[index]).toBeLessThan(0);
  }
});

it.each(ANNOTATION_SAMPLES)('$id 默认窗口保留原表顺序、原值及可见锚点', ({ result }) => {
  const focus = presentationFocus(result)!;
  const { chart } = result;
  const view = localWindow(chart, focus);
  expect(view.end - view.start + 1).toBeGreaterThanOrEqual(5);
  expect(view.end - view.start + 1).toBeLessThanOrEqual(7);
  expect(view.chart.labels).toEqual(chart.labels.slice(view.start, view.end + 1));
  expect(view.chart.series).toEqual(chart.series.map(({ name, values }) => ({ name, values: values.slice(view.start, view.end + 1) })));
  expect(view.focus.series).toBe(focus.series);
  expect(view.focus.comparison).toBe(focus.comparison);
  if (focus.index !== undefined) expect(view.focus.index).toBe(focus.index - view.start);
  if (focus.reference) expect(view.focus.reference).toEqual({ series: focus.reference.series, index: focus.reference.index - view.start });
  if (focus.span) expect(view.focus.span).toEqual({ from: focus.span.from - view.start, to: focus.span.to - view.start });
});

it('手动移出转折区间时只保留窗口内的原始点，不重选转折或标出残缺区间', () => {
  const { chart, focus } = sample('dense');
  const peak = focus.index!;
  const move = (center: number) => localWindow(chart, focus, center);
  expect(move(-1)).toMatchObject({ start: 0, end: 4 });
  expect(move(peak - 3).focus).toEqual({ series: 0, index: 4 });
  expect(move(peak - 2).focus).toEqual({ series: 0, index: 4, reference: { series: 0, index: 3 } });
  expect(move(peak + 3).focus).toEqual({ series: 0, index: 0 });
  expect(move(peak + 4).focus).toEqual({ series: 0 });
  expect(move(chart.labels.length).end).toBe(chart.labels.length - 1);
  expect(focus.span).toEqual({ from: peak - 1, to: peak + 1 });
});

it('长区间默认包含主点，截断时去掉全程变化，目标值随主点移出窗口', () => {
  const { chart } = sample('dense');
  const last = chart.labels.length - 1;
  const pair = { series: 0, index: last, reference: { series: 0, index: 0 } };
  const streak = localWindow(chart, { ...pair, span: { from: 0, to: last } });
  expect(streak.end).toBe(last);
  expect(streak.focus).toEqual({ series: 0, index: 6 });
  const change = { ...pair, comparison: 'change' as const };
  expect(localWindow(chart, change, 0).focus).toEqual({ series: 0, index: 0 });
  expect(localWindow(chart, change, 10).focus).toEqual({ series: 0 });
  const goal = { series: 0, index: last, goal: 4 };
  expect(localWindow(chart, goal).focus).toEqual({ series: 0, index: 4, goal: 4 });
  expect(localWindow(chart, goal, 0).focus).toEqual({ series: 0 });
});

it('短表不补行，逐行比较保留两列原始数据，移动窗口不改动原图', () => {
  const { chart, focus } = sample('postcards');
  const short = { ...chart, labels: chart.labels.slice(0, 3), series: chart.series.map(({ name, values }) => ({ name, values: values.slice(0, 3) })) };
  const view = localWindow(short, focus, 9);
  expect(view).toEqual({ start: 0, end: 2, chart: short, focus: { series: 0, comparison: 'higher' } });
  expect(view.chart.labels).not.toBe(short.labels);
  expect(view.chart.series[1].values).not.toBe(short.series[1].values);
});
