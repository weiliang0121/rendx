import { expect, it } from 'vitest';
import { svgPaintAttributes } from '../src/main';

it('单笔绘制、原生 CSS 值和全不透明绘制复用原属性', () => {
  const pair = { fill: 'red', stroke: 'blue' };
  for (const style of [
    { fill: 'red', opacity: 0.5 },
    { ...pair, fill: 'none', opacity: 0.5 },
    { ...pair, opacity: 1 },
    { ...pair, opacity: 'var(--alpha)' },
  ]) {
    expect(svgPaintAttributes(style)).toBe(style);
  }
});

it('换算透明度保留零值和调用方样式', () => {
  const style = Object.freeze({ fill: 'red', stroke: 'blue', opacity: 0.5, fillOpacity: 0, strokeOpacity: 0.5 });
  const svg = svgPaintAttributes(style);
  expect(svg).toEqual({ fill: 'red', stroke: 'blue', opacity: undefined, fillOpacity: 0, strokeOpacity: 0.25 });
  expect(svgPaintAttributes(svg)).toBe(svg);
});
