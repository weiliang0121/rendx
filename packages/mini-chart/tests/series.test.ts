import { describe, expect, it } from 'vitest';

import { createMiniChart } from '../src/main';

describe('mini-chart series', () => {
  it('draws line runs and isolated points in one path, retaining gaps on resize and update', () => {
    const chart = createMiniChart({ width: 62, height: 22 }, { type: 'line', values: [0, 10, null, 20], strokeWidth: 2 });
    const path = chart.el.querySelector('path')!;
    expect(path.getAttribute('d')).toBe('M1 21 l0 0 L21 11 M61 1 l0 0 ');
    expect(path.getAttribute('stroke-linecap')).toBe('round');

    chart.resize({ width: 32, height: 22 });
    expect(chart.el.querySelector('path')).toBe(path);
    expect(path.getAttribute('d')).toBe('M1 21 l0 0 L11 11 M31 1 l0 0 ');

    chart.update({ type: 'line', values: [7], strokeWidth: 2 });
    expect(chart.el.querySelector('path')).toBe(path);
    expect(path.getAttribute('d')).toBe('M16 11 l0 0 ');

    chart.update({ type: 'line', values: [null, NaN, undefined, Infinity] });
    expect(chart.el.querySelector('path')).toBeNull();
  });

  it('uses a shared domain, clamps extreme samples and preserves the last valid line on invalid update', () => {
    const values = [-Number.MAX_VALUE, 0, Number.MAX_VALUE];
    const chart = createMiniChart({ width: 42, height: 22 }, { type: 'line', values, domain: [-Number.MAX_VALUE, Number.MAX_VALUE], strokeWidth: 2 });
    const path = chart.el.querySelector('path')!;
    expect(path.getAttribute('d')).toBe('M1 21 l0 0 L21 11 L41 1 ');

    chart.update({ type: 'line', values, domain: [-10, 10], strokeWidth: 2 });
    values[1] = 5;
    chart.resize({ width: 22, height: 22 });
    expect(path.getAttribute('d')).toBe('M1 21 l0 0 L11 11 L21 1 ');

    expect(() => chart.update({ type: 'line', values, domain: [5, 5] })).toThrow(RangeError);
    expect(() => chart.update({ type: 'line', values, domain: [5, 0] })).toThrow(RangeError);
    expect(path.getAttribute('d')).toBe('M1 21 l0 0 L11 11 L21 1 ');
  });

  it('draws each area run to the baseline and styles its outline independently', () => {
    const chart = createMiniChart({ width: 82, height: 22 }, { type: 'area', values: [10, -10, undefined, 0, 10], domain: [-10, 10], fill: 'teal', fillOpacity: 0.5, stroke: 'navy', strokeWidth: 2 });
    const [area, outline] = chart.el.querySelectorAll('path');
    expect(area.getAttribute('d')).toBe('M1 1 L21 21 L21 11 H1 Z M61 11 L81 1 L81 11 H61 Z ');
    expect(area.getAttribute('fill-opacity')).toBe('0.5');
    expect(area.getAttribute('fill')).toBe('teal');
    expect(outline.getAttribute('stroke')).toBe('navy');

    chart.update({ type: 'area', values: [8, 12], baseline: 10, domain: [8, 12], strokeWidth: 0 });
    expect(chart.el.querySelectorAll('path')).toHaveLength(1);
    expect(chart.el.querySelector('path')).toBe(area);
    expect(area.getAttribute('d')).toBe('M0 22 L82 0 L82 11 H0 Z ');
    expect(() => chart.update({ type: 'area', values: [2], fillOpacity: 2 })).toThrow(RangeError);
  });

  it('preserves bar slots and batches bars by color on either side of zero', () => {
    const chart = createMiniChart({ width: 40, height: 20 }, { type: 'bar', values: [4, null, -2, 1], domain: [-4, 4], fill: 'teal', negativeFill: 'tomato' });
    const [above, below] = chart.el.querySelectorAll('path');
    expect(above.getAttribute('fill')).toBe('teal');
    expect(above.getAttribute('d')).toBe('M1 10 h8 V0 H1 Z M31 10 h8 V7.5 H31 Z ');
    expect(below.getAttribute('fill')).toBe('tomato');
    expect(below.getAttribute('d')).toBe('M21 10 h8 V15 H21 Z ');

    chart.update({ type: 'bar', values: [2, -2], gap: 100 });
    expect(chart.el.querySelectorAll('path')).toHaveLength(1);
    expect(chart.el.querySelector('path')).toBe(above);
    expect(above.getAttribute('d')).toBe('M5 10 h10 V0 H5 Z M25 10 h10 V20 H25 Z ');

    chart.update({ type: 'bar', values: [0, 0] });
    expect(chart.el.querySelectorAll('path')).toHaveLength(0);
    expect(() => chart.update({ type: 'bar', values: [1, 2], baseline: Infinity })).toThrow(RangeError);
  });
});
