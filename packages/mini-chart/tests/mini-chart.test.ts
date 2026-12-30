import { describe, expect, it } from 'vitest';

import { createMiniChart } from '../src/main';

describe('createMiniChart', () => {
  it('updates progress in the same SVG and reuses its active rects', () => {
    const chart = createMiniChart({ width: 120, height: 10 }, { type: 'progress', value: 25, max: 100, label: '已完成 25%' });
    const { el } = chart;
    const [track, fill] = el.querySelectorAll('rect');
    expect(el.getAttribute('viewBox')).toBe('0 0 120 10');
    expect(el.getAttribute('role')).toBe('img');
    expect(el.getAttribute('aria-label')).toBe('已完成 25%');
    expect(track.getAttribute('width')).toBe('120');
    expect(fill.getAttribute('width')).toBe('30');

    chart.update({ type: 'progress', value: 150, max: 100 });
    expect(chart.el).toBe(el);
    expect([...el.querySelectorAll('rect')]).toEqual([track, fill]);
    expect(el.querySelectorAll('rect')[1]).toBe(fill);
    expect(fill.getAttribute('width')).toBe('120');
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.hasAttribute('aria-label')).toBe(false);

    chart.update({ type: 'progress', value: -1 });
    expect(el.querySelectorAll('rect')).toHaveLength(1);
    expect(el.querySelector('rect')).toBe(track);
    chart.dispose();
  });

  it('allocates widths from segment weights and removes empty segments', () => {
    const chart = createMiniChart({ width: 100, height: 10 }, { type: 'segments', gap: 4, segments: [{ value: 3, fill: '#600' }, { value: 0 }, { value: 1, fill: '#006' }] });
    const [, a, b] = chart.el.querySelectorAll('rect');
    expect([a.getAttribute('x'), a.getAttribute('width'), a.getAttribute('fill')]).toEqual(['0', '72', '#600']);
    expect([b.getAttribute('x'), b.getAttribute('width'), b.getAttribute('fill')]).toEqual(['76', '24', '#006']);
    chart.resize({ width: 64, height: 8 });
    expect(chart.el.querySelectorAll('rect')[2]).toBe(b);
    expect(b.getAttribute('x')).toBe('49');
    expect(b.getAttribute('width')).toBe('15');

    chart.update({ type: 'segments', segments: [{ value: 0 }] });
    expect(chart.el.querySelectorAll('rect')).toHaveLength(1);
    chart.dispose();
  });

  it('draws a horizontal box and outliers in one path on a supplied domain', () => {
    const chart = createMiniChart({ width: 100, height: 20 }, { type: 'box', summary: { min: 1, q1: 2, q2: 5, q3: 6, max: 8, outliers: [9, 11] }, domain: [0, 10] });
    const path = chart.el.querySelector('path')!;
    const data = path.getAttribute('d')!;
    expect(chart.el.querySelectorAll('path')).toHaveLength(1);
    expect(data).toContain('M50 ');
    expect(data.match(/h2\.6/g)).toHaveLength(1);
    expect(data).not.toMatch(/NaN|Infinity/);

    chart.update({ type: 'box', summary: { min: 4, q1: 4, q2: 4, q3: 4, max: 4 } });
    expect(chart.el.querySelector('path')).toBe(path);
    expect(path.getAttribute('d')).toContain('M50 ');
    expect(path.getAttribute('d')).not.toMatch(/NaN|Infinity/);
    chart.dispose();
  });

  it('merges QR modules into a single path with a centered quiet zone', () => {
    const chart = createMiniChart(
      { width: 55, height: 33 },
      {
        type: 'qr',
        label: '扫描二维码',
        modules: [
          [true, true, false],
          [0, 1, 0],
          [1, 0, 1],
        ],
      },
    );
    const path = chart.el.querySelector('path')!;
    const data = path.getAttribute('d');
    expect(chart.el.querySelectorAll('path')).toHaveLength(1);
    expect(chart.el.querySelectorAll('rect')).toHaveLength(1);
    expect(data).toMatch(/^M0 0 h2 v1 h-2 Z /);
    expect(path.getAttribute('transform')).toBe('translate(23 12) scale(3)');
    chart.resize({ width: 66, height: 44 });
    expect(chart.el.getAttribute('viewBox')).toBe('0 0 66 44');
    expect(chart.el.querySelector('path')).toBe(path);
    expect(path.getAttribute('d')).toBe(data);
    expect(path.getAttribute('transform')).toBe('translate(27 16) scale(4)');
    chart.dispose();
  });

  it('replaces the previous chart type and preserves the frame when validation fails', () => {
    const chart = createMiniChart({ width: 30, height: 30 }, { type: 'progress', value: 0.5, label: '一半' });
    const root = chart.el;
    const previous = root.innerHTML;
    expect(() => chart.update({ type: 'qr', modules: [[true], [false]] })).toThrow(RangeError);
    expect(() => chart.resize({ width: 0, height: 16 })).toThrow(RangeError);
    expect(root.getAttribute('aria-label')).toBe('一半');
    expect(root.innerHTML).toBe(previous);

    chart.update({ type: 'qr', modules: [[1]], quietZone: 0 });
    const path = root.querySelector('path')!;
    expect(root.querySelectorAll('rect')).toHaveLength(1);
    expect(root.querySelector('rect')?.hasAttribute('rx')).toBe(false);
    expect(path.hasAttribute('transform')).toBe(true);

    chart.update({ type: 'box', summary: { min: 0, q1: 1, q2: 2, q3: 3, max: 4 } });
    expect(root.querySelectorAll('rect')).toHaveLength(0);
    expect(root.querySelector('path')?.hasAttribute('transform')).toBe(false);
    chart.dispose();
  });

  it('detaches the SVG and makes disposal repeatable', () => {
    const chart = createMiniChart({ width: 40, height: 6 }, { type: 'progress', value: 0.5 });
    document.body.append(chart.el);
    chart.dispose();
    chart.dispose();
    expect(chart.el.isConnected).toBe(false);
    expect(() => chart.resize({ width: 50, height: 6 })).toThrow(/disposed/);
  });
});
