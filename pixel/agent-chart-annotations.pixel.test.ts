import { expect, it } from 'vitest';

import { resolveBinding } from '../playground/agent/src/binding';
import { BINDING_SAMPLES } from '../playground/agent/src/binding-samples';
import { mountAgentChart, renderAgentChartSVG } from '../playground/agent/src/chart';

it.for(['line', 'area', 'bar'] as const)('%s 区间、目标线和点值标签在窄屏上分开，刷选不改变标注内容', (mark, { onTestFinished }) => {
  const { dataset, initial } = BINDING_SAMPLES[0];
  const { chart } = resolveBinding(dataset, { ...initial, series: ['web'], mark }).view;
  const host = document.createElement('div');
  document.body.append(host);
  const plot = mountAgentChart(host, chart, false, () => {});
  onTestFinished(() => {
    plot.dispose();
    host.remove();
  });
  const root = host.querySelector<HTMLElement>('[role=listbox]')!;
  const point = { series: 0, index: 4 };
  const selected = chart.labels.slice(1, 4);
  const rect = (el: Element) => el.getBoundingClientRect();
  const separated = (a: DOMRect, b: DOMRect) => a.right < b.left || b.right < a.left || a.bottom < b.top || b.bottom < a.top;
  for (const [width, height, dark] of [
    [160, 100, false],
    [195, 165, true],
    [313, 210, false],
    [731, 313, true],
  ] as const) {
    host.style.cssText = 'width:' + width + 'px;height:' + height + 'px';
    for (const focus of [
      { ...point, reference: { series: 0, index: 3 }, span: { from: 3, to: 5 } },
      { ...point, goal: 200 },
      { ...point, goal: 188 },
      { ...point, goal: -50 },
    ]) {
      plot.update(chart, dark, selected, focus);
      const [a, b] = [...root.querySelectorAll('[data-chart-focus] rect,[data-chart-goal] rect')].map(rect);
      expect(separated(a, b)).toBe(true);
      const dots = [...root.querySelectorAll('[data-chart-focus] circle,[data-chart-context]')].map(rect);
      for (const box of [a, b]) {
        expect(dots.every((dot) => separated(dot, box))).toBe(true);
        expect(box.left).toBeGreaterThan(rect(root).left);
        expect(box.right).toBeLessThan(rect(root).right);
      }
      expect(root.getAttribute('aria-label')).toContain('span' in focus ? '区间 W04 至 W06' : '目标 ' + focus.goal + '单');
      expect(plot.svg()).toBe(renderAgentChartSVG(chart, selected, dark, { width, height }, focus));
    }
  }
  plot.update(chart, false);
  expect(root.querySelector('[data-chart-goal],[data-chart-span],[data-chart-context]')).toBeNull();
  expect(root.getAttribute('aria-label')).toBe(chart.title);
});
