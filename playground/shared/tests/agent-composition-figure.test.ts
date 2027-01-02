import { expect, it } from 'vitest';

import { compositionColors, compositionHeatmap, compositionRings } from '../../agent/src/composition-figure';
import { compositionFrames } from '../../agent/src/composition-stats';

import type { CompositionPlot } from '../../agent/src/composition-figure';

const fields = ['制冷', '除霜', '照明'];
const frames = compositionFrames({
  fields,
  periods: [
    { label: '一月', values: [20, 0, 80] },
    { label: '二月', values: [8, 2, 0] },
    { label: '三月', values: [0, 0, 4] },
    { label: '四月', values: [1, null, 3] },
    { label: '五月', values: [0, 0, 0] },
  ],
});
const plot: CompositionPlot = { fields, frames, from: 0, to: 2, focus: 2 };

function parse(svg: string) {
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement;
  expect(root.querySelector('parsererror')).toBeNull();
  expect(root.getAttribute('viewBox')).toBe('0 0 ' + root.getAttribute('width') + ' ' + root.getAttribute('height'));
  return root;
}

it.each([false, true])('圆环保留原始列号，共用图例色和选中分项，零值跳过、整圈闭合（深色 %s）', (dark) => {
  const root = parse(compositionRings(plot, 264, dark));
  expect(root.getAttribute('width')).toBe('264');
  const colors = compositionColors(dark);
  expect(new Set(colors).size).toBe(10);
  const first = root.querySelector('[data-ring="from"]')!;
  const last = root.querySelector('[data-ring="to"]')!;
  expect(first.querySelectorAll('path')).toHaveLength(2);
  expect(first.querySelector('[data-part="1"]')).toBeNull();
  expect(first.querySelector('[data-part="0"]')?.getAttribute('opacity')).toBe('0.56');
  expect(last.querySelectorAll('path')).toHaveLength(1);
  for (const [period, group] of [
    [0, first],
    [2, last],
  ] as const) {
    const sector = group.querySelector('path[data-focus]')!;
    expect(sector.getAttribute('data-period')).toBe(String(period));
    expect(sector.getAttribute('data-part')).toBe('2');
    expect(sector.getAttribute('fill')).toBe(colors[2]);
    const frame = frames[period];
    const title = sector.querySelector('title')?.textContent;
    expect(title).toContain(frame.label + ' · 照明');
    expect(title).toContain(frame.values[2] + '　占 ' + frame.shares![2] + '%');
    expect([...group.querySelectorAll('text')].map((el) => el.textContent)).toContain(String(frame.total));
  }
  expect(last.querySelector('path')?.getAttribute('d')?.match(/Z/g)).toHaveLength(2);
});

it('缺测与合计为零都不画扇区，提示原因并保留有效的原值', () => {
  const unavailable = { ...plot, from: 3, to: 4 };
  const root = parse(compositionRings(unavailable, 580, false));
  expect(root.querySelector('path')).toBeNull();
  expect(root.querySelectorAll('circle[stroke-dasharray]')).toHaveLength(2);
  expect(root.querySelector('[data-ring="from"]')?.textContent).toContain('合计缺测');
  expect(root.querySelector('[data-ring="to"]')?.textContent).toContain('合计0');
  const heat = parse(compositionHeatmap(unavailable, 580, false));
  expect(heat.querySelectorAll('rect[data-unavailable]')).toHaveLength(6);
  expect(heat.querySelector('[data-period="3"][data-part="2"] title')?.textContent).toContain('3　缺测');
  expect(heat.querySelector('[data-period="4"][data-part="2"] title')?.textContent).toContain('合计为零');
});

it.each([false, true])('热力图整表统一色阶，参照与本期独立于时间排序，有效零占比有读数（深色 %s）', (dark) => {
  const root = parse(compositionHeatmap({ ...plot, from: 2, to: 0 }, 580, dark));
  const cell = (period: number, part: number) => root.querySelector(`rect[data-period="${period}"][data-part="${part}"]`)!;
  expect(root.querySelectorAll('rect[data-part]')).toHaveLength(fields.length * frames.length);
  expect(root.querySelectorAll('rect[data-focus]')).toHaveLength(frames.length);
  expect(cell(0, 0).getAttribute('fill')).toBe(cell(1, 1).getAttribute('fill'));
  expect(cell(0, 0).getAttribute('fill')).not.toBe(cell(0, 2).getAttribute('fill'));
  expect(cell(0, 1).getAttribute('fill')).not.toBe(cell(3, 1).getAttribute('fill'));
  expect(cell(0, 1).textContent).toContain('占 0%');
  expect(Number(root.querySelector('[data-column="from"]')?.getAttribute('x'))).toBeGreaterThan(Number(root.querySelector('[data-column="to"]')?.getAttribute('x')));
});

it('窄屏长日表可滚动，按自然周分隔，仅标指定分项的峰值', () => {
  const periods = Array.from({ length: 60 }, (_, i) => ({ label: new Date(Date.UTC(2026, 5, i + 1)).toISOString().slice(0, 10), values: [1, 2, 3] }));
  const hits = [6, 13, 20];
  const root = parse(compositionHeatmap({ ...plot, frames: compositionFrames({ fields, periods }), hits }, 264, true));
  expect(Number(root.getAttribute('width'))).toBeGreaterThan(264);
  expect(root.querySelectorAll('path[data-week]')).toHaveLength(8);
  expect(Number(root.querySelector('[data-part]')?.getAttribute('width'))).toBeGreaterThanOrEqual(16);
  expect(Array.from(root.querySelectorAll('[data-hit]'), (el) => [Number(el.getAttribute('data-period')), Number(el.getAttribute('data-part'))])).toEqual(hits.map((i) => [i, 2]));
});

it('保留极窄扇区，长标签限宽且在标题、读数和提示中按纯文本显示', () => {
  const name = '</text><script>很长的名称 & 任意字符</script>';
  const fields = ['一', name];
  const periods = [
    { label: '第一期', values: [99999, 1] },
    { label: '<script>第二期</script>', values: [1, 4] },
  ];
  const small = { fields, frames: compositionFrames({ fields, periods }), from: 0, to: 1, focus: 1 };
  for (const render of [compositionHeatmap, compositionRings]) {
    const root = parse(render(small, 264, false));
    expect(root.querySelector('script')).toBeNull();
    expect(root.querySelector('text[lengthAdjust]')).not.toBeNull();
    const title = root.querySelector('[data-part="1"][data-period="0"] title')?.textContent;
    expect(title).toContain(name);
    expect(title).toContain('<0.01%');
  }
});
