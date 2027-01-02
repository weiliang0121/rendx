import { expect, it } from 'vitest';

import { briefBars } from '../playground/agent/src/brief-bars';
import { renderAgentChartSVG } from '../playground/agent/src/chart';

import type { ChartColumns } from '../playground/agent/src/chart';
import type { ChartData } from '../playground/agent/src/protocol';

function chart(values: number[], labels = values.map((_, i) => 'W' + (i + 1))): ChartData {
  return { title: '差额', labels, unit: '单', mark: 'bar', series: [{ name: '差额', values }] };
}

it.for([true, false])('差额跨零时柱端共用线性标度，零值和选区独立于正负方向，深色模式 %s', (dark, { onTestFinished }) => {
  const centers = [112, 212, 312];
  const svg = briefBars(chart([40, -20, 0]), { width: 365, centers }, dark, [1], ['W1']);
  document.body.append(svg);
  onTestFinished(() => svg.remove());
  const groups = Array.from(svg.querySelectorAll<SVGGElement>('g[data-brief-index]'));
  const baseline = Number(svg.querySelector('line')!.getAttribute('y1'));
  const bars = groups.map((g) => g.querySelector<SVGRectElement>('rect[rx]')!);
  expect(bars.map((bar) => bar.getAttribute('fill'))).toEqual(dark ? ['#58e0c8', '#ffc36e', '#adadad'] : ['#007e6e', '#b35b06', '#61686d']);
  const [positive, negative, zero] = bars.map((b) => b.getBBox());
  expect(positive.y + positive.height).toBeCloseTo(baseline);
  expect(negative.y).toBeCloseTo(baseline);
  expect(positive.height).toBeCloseTo(negative.height * 2);
  expect(zero.y + zero.height / 2).toBeCloseTo(baseline);
  expect(zero.height).toBeGreaterThan(0);
  expect(groups[0].querySelectorAll('rect').length).toBe(groups[2].querySelectorAll('rect').length + 1);
  expect(groups[1].querySelector('title')?.textContent).toBe('W2　−20单');
  expect(svg.querySelector('text[font-weight="650"]')?.textContent).toBe('−20');
  const detached = briefBars(chart([0, 0]), { width: 320, centers: [118, 235] }, dark, [], []);
  expect(Number(detached.querySelector('line')!.getAttribute('y1'))).toBeCloseTo(61.5);
});

it('按主图列中心绘制，首项缺值时留空。嵌入导出图后保留完整标签并转义文本', () => {
  const data = chart([9, 5, 6, 7], ['起点', 'A<text>&', 'B', 'C']);
  for (const mark of ['line', 'area', 'bar'] as const) {
    let layout!: ChartColumns;
    renderAgentChartSVG({ ...data, mark }, [], false, { width: 676, height: 250 }, undefined, (columns) => {
      layout = columns;
    });
    const centers = layout.centers.slice(1);
    const svg = briefBars(chart([-4, 1, 1], data.labels.slice(1)), { ...layout, centers }, false, [0], []);
    const xml = new DOMParser().parseFromString(new XMLSerializer().serializeToString(svg), 'image/svg+xml');
    expect(xml.querySelector('parsererror')).toBeNull();
    expect(xml.querySelector('title')?.textContent).toBe('A<text>&　−4单');
    expect(xml.querySelectorAll('[data-brief-index]')).toHaveLength(3);
    svg.querySelectorAll<SVGGElement>('[data-brief-index]').forEach((group, i) => {
      expect(group.dataset.briefIndex).toBe(String(i));
      for (const rect of group.querySelectorAll('rect')) {
        expect(Number(rect.getAttribute('x')) + Number(rect.getAttribute('width')) / 2).toBeCloseTo(centers[i]);
      }
    });
  }
});

it('保留密集和长标签下的重点读数，文字不越界、不覆盖相邻读数和柱体', ({ onTestFinished }) => {
  const host = document.createElement('div');
  document.body.append(host);
  onTestFinished(() => host.remove());
  const samples = [
    chart([30]),
    chart(
      [42, -9, 54, -81, 49, 47, 58, -31, 10, 75, 32],
      Array.from({ length: 11 }, (_, i) => '2025-' + String(i + 1).padStart(2, '0') + '-02'),
    ),
    chart(
      Array.from({ length: 48 }, (_, i) => (i % 2 ? i + 0.3 : -i)),
      Array.from({ length: 48 }, (_, i) => '华东较长的门店分类名称' + (i + 1)),
    ),
    chart([0, 0, 0, 0, 0]),
    chart([1, -5.990000000000001e-11, 3], ['WWWWWWWWW0', 'WWWWWWWWW1', 'WWWWWWWWW2']),
  ];
  for (const width of [160, 240, 375, 710, 1110]) {
    for (const data of samples) {
      const values = data.series[0].values;
      const step = (width - 55) / values.length;
      const centers = values.map((_, i) => 45 + (i + 0.5) * step);
      const svg = briefBars(data, { width, centers }, false, [Math.floor(values.length / 2)], []);
      host.replaceChildren(svg);
      const texts = Array.from(svg.querySelectorAll('text'), (n) => n.getBBox());
      const bars = Array.from(svg.querySelectorAll<SVGRectElement>('rect[rx]'), (n) => n.getBBox());
      const separate = (a: DOMRect, b: DOMRect) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
      expect(svg.querySelector('text[font-weight="650"]')).not.toBeNull();
      expect(texts.every((t) => t.x >= 0 && t.x + t.width <= width && t.y >= 0 && t.y + t.height <= 144)).toBe(true);
      expect(texts.every((t, i) => texts.slice(i + 1).every((b) => separate(t, b)))).toBe(true);
      expect(texts.every((t) => bars.every((b) => separate(t, b)))).toBe(true);
    }
  }
});
