// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { fitChartSpec, parseChartRequest, parseChartSpec, renderChartSVG } from '../src/main';

import type { ChartGuideSpec, ChartSpec } from '../src/main';

const data = Array.from({ length: 8 }, (_, i) => ({ name: `华东区域销售组${i}`, value: i + 1 }));
const names = data.map((row) => row.name);
const base = { data, channels: { x: 'name', y: 'value' } };
const axis = { type: 'axis' } as const;
const size = { width: 280, height: 240 };

function layout(input: Omit<ChartSpec, 'plot'>, canvas = size) {
  const { spec, diagnostics = [] } = parseChartRequest(input, { size: canvas });
  const svg = renderChartSVG(parseChartSpec(JSON.stringify(spec)), canvas);
  const labels = Array.from(svg.matchAll(/>([^<]*)<\/text>/g), (match) => match[1]);
  return { spec, diagnostics, labels };
}

describe('类别轴排版和最终诊断', () => {
  it.each(['top', 'bottom'] as const)('%s 轴将长类别向外斜排，标签样式和首尾都保留', (side) => {
    const input = { ...base, guides: [{ type: 'grid' } as const, { ...axis, side, label: { fill: 'red' } }] };
    const { spec, diagnostics, labels } = layout(input);
    expect(labels).toEqual(names);
    expect(spec.guides![1]).toMatchObject({ label: { anchor: side === 'top' ? 'start' : 'end', rotate: expect.any(Number), fill: 'red' } });
    expect(diagnostics).toEqual([{ code: 'axis-labels-rotated', path: 'guides[1].label.rotate', message: expect.any(String) }]);
    expect(fitChartSpec(input, size)).toEqual(spec);
    expect(input.guides[1]).not.toHaveProperty('label.rotate');
    expect(layout(input, { ...size, width: 900 })).toMatchObject({ diagnostics: [], labels: names });
  });

  it('窄画布斜排后仍可抽稀，低画布不挤占绘图区，多轮求解只报告最终选择', () => {
    const input = { ...base, guides: [axis] };
    const narrow = layout(input, { ...size, width: 120 });
    expect(narrow.labels.length).toBeLessThan(names.length);
    expect(narrow.labels).toEqual(expect.arrayContaining([names[0], names.at(-1)]));
    expect(narrow.diagnostics.map((d) => d.code)).toEqual(['axis-labels-rotated', 'axis-labels-thinned']);
    const low = layout(input, { ...size, height: 92 });
    expect(low.spec.plot.height).toBeGreaterThan(46);
    expect(low.spec.guides![0]).not.toHaveProperty('label.rotate');
    expect(low.diagnostics).toMatchObject([{ code: 'axis-labels-thinned', path: 'guides[0].tick.maxLabels' }]);
    expect(low.labels.length).toBeLessThan(names.length);
    const stacked = layout({ ...input, guides: [axis, { ...axis, side: 'top', size: 190, label: { hidden: true } }] }, { width: 300, height: 260 });
    expect(stacked.spec.plot.height).toBeGreaterThan(0);
    expect(stacked.spec.guides![0]).not.toHaveProperty('label.rotate');
  });

  it('显式轴带、角度、锚点及固定 plot 保持原样，指定密度的重叠只给出提示', () => {
    const manual: ChartGuideSpec[] = [
      { ...axis, size: 42 },
      { ...axis, label: { rotate: 0 } },
      { ...axis, label: { anchor: 'start' } },
      { ...axis, label: { offset: 8 } },
    ];
    for (const guide of manual) {
      const { spec, diagnostics } = layout({ ...base, guides: [guide] });
      expect(spec.guides![0]).toMatchObject(guide);
      expect(diagnostics.map((d) => d.code)).toEqual(['axis-labels-thinned']);
    }
    const guide = { ...axis, tick: { values: names, maxLabels: names.length } };
    const crowded = layout({ ...base, guides: [guide] });
    expect(crowded.spec.guides![0]).toMatchObject(guide);
    expect(crowded.labels).toEqual(names);
    expect(crowded.diagnostics).toMatchObject([{ code: 'axis-labels-overlap', path: 'guides[0].label' }]);
    expect(layout({ ...base, guides: [{ ...guide, label: { rotate: -45 } }] }).diagnostics).toEqual([]);
    const fixed = { ...base, plot: { x: 4, y: 5, width: 120, height: 80 }, guides: [axis] };
    expect(parseChartRequest(fixed, { size })).toEqual({ spec: fixed, size });
  });

  it('无可见标签、隐藏标签或只显示域内刻度时不误报告抽稀', () => {
    expect(layout({ ...base, guides: [{ ...axis, label: { hidden: true } }] }).diagnostics).toEqual([]);
    const offscreen = { field: 'name', scale: { type: 'band', range: [400, 800] } } as const;
    expect(layout({ ...base, channels: { ...base.channels, x: offscreen }, guides: [axis] }, { width: 100, height: 180 })).toMatchObject({ labels: [], diagnostics: [] });
  });
});

describe('窄画布图例', () => {
  const legend = { type: 'legend', x: 6, y: 6, items: data.map((_, i) => ({ label: `项${i}` })) } as const;
  const themed = { ...base, theme: 'light' } as const;
  const small = { width: 140, height: 120 };

  it('能压缩默认列间空白时保留指定列数，未指定列数时按可用高度换列', () => {
    const compact = layout({ ...themed, guides: [{ ...legend, columns: 3 }] }, small);
    expect(compact.spec.guides![0]).toMatchObject({ columns: 3, x: 6, y: 6 });
    expect(compact.diagnostics).toEqual([]);
    const auto = layout({ ...themed, guides: [legend] }, small);
    expect(auto.spec.guides![0]).toMatchObject({ columns: 2 });
    expect(auto.labels).toEqual(legend.items.map((item) => item.label));
    expect(auto.diagnostics).toMatchObject([{ code: 'legend-columns-changed', path: 'guides[0].columns' }]);
  });

  it('保留手动单元格大小，换列移位各报告一次，过小画布仍拒绝', () => {
    const guide = { ...legend, columns: 4, itemWidth: 60, itemHeight: 18, x: 80, y: 90 };
    const { spec, diagnostics } = layout({ ...themed, guides: [guide] }, small);
    expect(spec.guides![0]).toMatchObject({ columns: 2, itemWidth: 60, itemHeight: 18 });
    expect(diagnostics).toMatchObject([
      { code: 'legend-columns-changed', path: 'guides[0].columns' },
      { code: 'legend-moved', path: 'guides[0]' },
    ]);
    expect(() => layout({ ...themed, guides: [guide] }, { ...small, width: 30 })).toThrow('size.width');
    expect(() => layout({ ...themed, guides: [guide] }, { ...small, height: 40 })).toThrow('size.height');
  });
});
