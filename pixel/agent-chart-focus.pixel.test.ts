import { expect, it, vi } from 'vitest';

import { resolveBinding } from '../playground/agent/src/binding';
import { BINDING_SAMPLES } from '../playground/agent/src/binding-samples';
import { chartColors, mountAgentChart, renderAgentChartSVG } from '../playground/agent/src/chart';
import { orderChart, orders } from '../playground/agent/src/protocol';

it.each([
  { sample: 0, index: 11, width: 313, height: 210 },
  { sample: 1, index: 0, width: 750, height: 330 },
  { sample: 1, index: 0, width: 313, height: 210 },
])('原始样例 $sample 在 $width 像素宽时标注不遮住其他点和柱端', ({ sample, index, width, height }) => {
  const { dataset, initial } = BINDING_SAMPLES[sample];
  const { chart } = resolveBinding(dataset, initial).view;
  const svg = renderAgentChartSVG(chart, [], false, { width, height }, { series: 1, index });
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const note = doc.querySelector('[data-chart-focus]')!;
  const box = note.querySelector('rect')!;
  const x = box.x.baseVal.value;
  const y = box.y.baseVal.value;
  const right = x + box.width.baseVal.value;
  const bottom = y + box.height.baseVal.value;
  note.remove();
  const marks = chart.mark === 'bar' ? doc.querySelectorAll<SVGRectElement>('rect[stroke="none"]') : doc.querySelectorAll('circle');
  expect(marks).toHaveLength(chart.labels.length * chart.series.length);
  for (const mark of marks) {
    const edge = mark instanceof SVGCircleElement ? mark.cx.baseVal.value - 5 : mark.x.baseVal.value;
    const end = mark instanceof SVGCircleElement ? mark.cy.baseVal.value : mark.y.baseVal.value;
    const span = mark instanceof SVGCircleElement ? 10 : mark.width.baseVal.value;
    expect(edge > right || edge + span < x || end < y - 5 || end > bottom + 5).toBe(true);
  }
});

it('标注随画布重排和主题更新，拖选经过锚点，恢复原图后无残留', async ({ onTestFinished }) => {
  const host = document.createElement('div');
  host.style.cssText = 'width:360px;height:226px';
  document.body.append(host);
  const selected = vi.fn();
  const labels = orders.map((row) => row.day);
  const chart = orderChart('channel', labels, 'bar');
  const plot = mountAgentChart(host, chart, false, selected);
  onTestFinished(() => {
    plot.dispose();
    host.remove();
  });
  const root = host.querySelector<HTMLElement>('[role=listbox]')!;
  const focus = { series: 1, index: 6 };
  const value = chart.series[1].values[6] + chart.unit;
  plot.update(chart, false, [], focus);
  const note = () => root.querySelector<SVGGElement>('[data-chart-focus]')!;
  expect(note().querySelector('text')!.textContent).toBe(value);
  expect(note().querySelector('[data-chart-dimension]')!.textContent).toBe('周日 · ' + chart.series[1].name);
  expect(root.getAttribute('aria-label')).toContain('周日 ' + value);
  const dot = note().querySelector('circle')!.getBoundingClientRect();
  const x = dot.left + dot.width / 2;
  const y = dot.top + dot.height / 2;
  const el = document.elementFromPoint(x, y)!;
  expect(el.tagName).toBe('CANVAS');
  for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
    el.dispatchEvent(new PointerEvent(type, { clientX: type === 'pointerdown' ? x - 64 : x, clientY: y, pointerId: 1, bubbles: true, isPrimary: true }));
  }
  const selection = labels.slice(-2);
  expect(selected).toHaveBeenCalledWith(selection);
  expect(plot.svg()).toBe(renderAgentChartSVG(chart, selection, false, { width: 360, height: 226 }, focus));
  host.style.width = '195px';
  await expect.poll(() => root.clientWidth).toBe(195);
  expect(note().querySelector('circle')!.getBoundingClientRect().left).toBeLessThan(dot.left);
  const area = { ...chart, mark: 'area' as const, unit: '每万笔订单平均配送时长' };
  plot.update(area, true, undefined, focus);
  expect(note().querySelector('rect')!.getAttribute('fill')).toBe(chartColors(true, focus)[1]);
  const label = note().querySelector('text')!.getBoundingClientRect();
  const bounds = root.getBoundingClientRect();
  expect(label.left).toBeGreaterThan(bounds.left);
  expect(label.right).toBeLessThan(bounds.right);
  expect(plot.svg()).toBe(renderAgentChartSVG(area, selection, true, { width: 195, height: 226 }, focus));
  plot.update(area, true);
  expect(note()).toBeNull();
  expect(root.getAttribute('aria-label')).toBe(chart.title);
  expect(plot.svg()).toBe(renderAgentChartSVG(area, selection, true, { width: 195, height: 226 }));
});

it.for([
  { sample: 0, mark: 'line', index: 4, series: 0, from: 3 },
  { sample: 0, mark: 'area', index: 11, series: 0, from: 0 },
  { sample: 0, mark: 'line', index: 6, series: 1, from: 6 },
  { sample: 0, mark: 'line', index: 10, series: 1, from: 10 },
  { sample: 1, mark: 'bar', index: 1, series: 1, from: 1 },
  { sample: 0, mark: 'line', index: 0, series: 1, from: 0, tied: true },
] as const)('$mark 的目标 $index 与基准 $series/$from 在窄屏和切换主题时分开标注', ({ sample, mark, index, series, from, ...options }, { onTestFinished }) => {
  const { dataset, initial } = BINDING_SAMPLES[sample];
  const { chart } = resolveBinding(dataset, { ...initial, series: initial.series.slice(0, series + 1), mark }).view;
  const tied = 'tied' in options;
  if (tied) chart.series.forEach((s) => s.values.fill(0));
  const focus = { series: 0, index, reference: { series, index: from } };
  const host = document.createElement('div');
  document.body.append(host);
  const plot = mountAgentChart(host, chart, false, vi.fn());
  onTestFinished(() => {
    plot.dispose();
    host.remove();
  });
  const root = host.querySelector<HTMLElement>('[role=listbox]')!;
  for (const [width, height, dark] of [
    [313, 210, false],
    [195, 210, true],
    [160, 100, false],
    [707, 292, true],
    [750, 330, false],
  ] as const) {
    host.style.width = width + 'px';
    host.style.height = height + 'px';
    plot.update(chart, dark, [], focus);
    const notes = [...root.querySelectorAll<SVGGElement>('[data-chart-focus]')];
    expect(notes).toHaveLength(2);
    const [a, b] = notes.map((note) => note.querySelector('rect')!.getBoundingClientRect());
    expect(a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top).toBe(true);
    for (const [i, note] of notes.entries()) {
      const point = i ? focus.reference : focus;
      const value = note.querySelector('text')!;
      expect(value.textContent).toBe(chart.series[point.series].values[point.index] + chart.unit);
      if (width < 195) continue;
      const heading = note.querySelector<SVGTextElement>('[data-chart-dimension]')!;
      expect(heading.textContent).toBe(chart.labels[point.index] + (series ? ' · ' + chart.series[point.series].name : ''));
      const text = heading.getBoundingClientRect();
      const box = i ? b : a;
      expect(text.left).toBeGreaterThanOrEqual(box.left);
      expect(text.right).toBeLessThanOrEqual(box.right);
      expect(text.top).toBeGreaterThanOrEqual(box.top);
      // Firefox 的 SVG 文字框包含额外行距，用两行的中心距核对字号和留白。
      const amount = value.getBoundingClientRect();
      expect(amount.top + amount.height / 2 - (text.top + text.height / 2)).toBeGreaterThanOrEqual(15);
    }
    const [target, reference] = notes.map((note) => note.querySelector('circle')!);
    if (mark === 'line' && series === 0 && width >= 313) {
      expect(a.top).toBeGreaterThan(target.getBoundingClientRect().bottom);
      expect(b.bottom).toBeLessThan(reference.getBoundingClientRect().top);
    }
    if (tied) {
      expect(target.cx.baseVal.value).toBe(reference.cx.baseVal.value);
      expect(target.cy.baseVal.value).toBe(reference.cy.baseVal.value);
      expect(reference.r.baseVal.value).toBeGreaterThan(target.r.baseVal.value);
    }
    for (const box of [a, b]) {
      const bounds = root.getBoundingClientRect();
      expect(box.left).toBeGreaterThan(bounds.left);
      expect(box.right).toBeLessThan(bounds.right);
      expect(box.top).toBeGreaterThan(bounds.top);
      expect(box.bottom).toBeLessThan(bounds.bottom);
      for (const point of [target, reference]) {
        const dot = point.getBoundingClientRect();
        expect(box.right < dot.left || dot.right < box.left || box.bottom < dot.top || dot.bottom < box.top).toBe(true);
      }
    }
    expect(root.getAttribute('aria-label')).toContain('基准 ' + chart.series[series].name + ' · ' + chart.labels[from]);
    expect(plot.svg()).toBe(renderAgentChartSVG(chart, [], dark, { width, height }, focus));
  }
  plot.update(chart, false, [], { series: 0, index });
  expect(root.querySelectorAll('[data-chart-focus]')).toHaveLength(1);
  expect(root.getAttribute('aria-label')).not.toContain('基准');
});
