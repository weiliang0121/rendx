import { expect, it } from 'vitest';

import { BRIEF_SAMPLES } from '../playground/agent/src/brief-samples';
import { chartColors } from '../playground/agent/src/chart';
import { resolvePresentation } from '../playground/agent/src/presentation';
import { presentationSvg } from '../playground/agent/src/presentation-figure';

import type { Presentation } from '../playground/agent/src/presentation';

const [weekly, cash] = BRIEF_SAMPLES;
const scope = '订单 <概览> & 收支';

function read(result: Presentation, dark = false, selection: string[] = []) {
  const svg = presentationSvg(result, scope, dark, selection);
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('parsererror, script, foreignObject')).toBeNull();
  expect(doc.documentElement.getAttribute('role')).toBe('img');
  expect(doc.querySelector('title')!.textContent).toContain(result.headline);
  expect(doc.documentElement.textContent).toContain(scope);
  return doc;
}

it('数字回答只展示指标、带单位的读数与依据，不导出上一张图或选区', () => {
  const result = resolvePresentation(weekly.dataset, { ...weekly.initial, format: 'number', mark: 'none', reading: 'swing' });
  const doc = read(result, true, ['W01']);
  expect(doc.querySelectorAll('svg')).toHaveLength(1);
  expect(doc.querySelector('path, circle, line, [data-chart-focus]')).toBeNull();
  expect(doc.querySelector('desc')!.textContent).toBe(result.detail);
  expect(doc.documentElement.textContent).not.toContain('已选');
  expect(Array.from(doc.querySelectorAll('text'), (el) => el.textContent)).toEqual([scope, result.headline, '−81 单', result.detail]);
  const zero = read({ format: 'number', headline: '<script>', detail: '甲 & 乙', amount: { value: 0, signed: true, unit: '', indices: [0] } });
  expect(zero.querySelectorAll('text')[2].textContent).toBe('0');
  expect(zero.querySelector('rect')!.getAttribute('fill')).not.toBe(doc.querySelector('rect')!.getAttribute('fill'));
});

it('单图按当前重点绘制，隐藏标注时仍保留图例、选区和无障碍说明', () => {
  const plain = read(resolvePresentation(cash.dataset, { ...cash.initial, format: 'chart', reading: 'plain' }), false, ['3 月', '过期']);
  expect(plain.querySelectorAll('svg')).toHaveLength(2);
  expect(plain.querySelector('[data-chart-focus], [data-brief-index]')).toBeNull();
  expect(plain.querySelector('desc')!.textContent).toContain('已选 3 月');
  expect(plain.documentElement.textContent).not.toContain('过期');
  expect(plain.querySelector('svg svg rect[fill-opacity="0.1"]')).not.toBeNull();
  expect(plain.documentElement.textContent).toContain('支出（万元）');

  const latest = read(resolvePresentation(weekly.dataset, { ...weekly.initial, format: 'chart', reading: 'latest' }), true);
  expect(latest.querySelectorAll('[data-chart-focus]')).toHaveLength(1);
  expect(latest.querySelector('[data-chart-focus] text')!.textContent).toBe('428单');
  expect(latest.querySelector('[data-chart-focus] rect')!.getAttribute('fill')).toBe(chartColors(true, { series: 0 })[0]);
  const turn = read(resolvePresentation(weekly.dataset, { ...weekly.initial, format: 'chart', reading: 'turn' }));
  expect(turn.querySelector('[data-chart-span]')!.getAttribute('data-chart-span')).toBe('2:4');
  expect(turn.querySelectorAll('[data-chart-focus]')).toHaveLength(2);
});

it('双图沿用对齐的差额柱和选中项的计算依据', () => {
  const doc = read(resolvePresentation(cash.dataset, { ...cash.initial, format: 'pair' }, cash.countUnit), false, ['7 月']);
  expect(doc.querySelectorAll('[data-brief-index]')).toHaveLength(8);
  expect(doc.querySelector('desc')!.textContent).toContain('104 − 78 = +26 万元');
});
