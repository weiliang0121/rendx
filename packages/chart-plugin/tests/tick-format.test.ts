import { describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, chartFromSpec, chartPlugin, compileChartSpec, formatNumber, guideTicks, linearScale, parseChartSpec, renderChartSVG, safeParseChartSpec, timeScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Node, TextShape } from '@weiliang0121/rendx-engine';
import type { ChartSpec } from '../src/main';

const plot = { x: 80, y: 20, width: 320, height: 160 };
const data = [
  { t: 3_600_000, month: 'Jan', sales: '1234.5', rate: 0.125 },
  { t: 7_200_000, month: 'Feb', sales: '2000', rate: 0.25 },
];
const base = { plot, data, channels: { x: 'month', y: 'sales' } };
const money = { type: 'number', prefix: '¥', precision: 2, thousands: true } as const;
const percent = { type: 'number', percent: true, precision: 1, suffix: ' YoY' } as const;
const tooltip = { width: 140, lineHeight: 16 };

function labels(nodes: Iterable<Node>) {
  return [...nodes].filter((node) => node.shape.command === 'text').map((node) => (node.shape as TextShape).text);
}

describe('声明式刻度格式', () => {
  it('沿用 formatNumber 的精度、分组、单位和 SI 规则，保留原值和位置', () => {
    const scale = linearScale({ domain: [-2500, 2500], range: [0, 400] });
    const format = { ...money, suffix: ' 元', group: '.', decimal: ',', trim: true };
    expect(guideTicks(scale, 400, { values: [-2500, '1234.5'], format })).toEqual([
      { index: 0, value: -2500, position: 0, label: '¥-2.500 元' },
      { index: 1, value: '1234.5', position: scale.map(1234.5), label: '¥1.234,5 元' },
    ]);
    expect(guideTicks(scale, 400, { values: [2500], format: { ...money, si: true, suffix: ' 件' } })[0].label).toBe('¥2.50k 件');
    expect(formatNumber(1234, { thousands: true, group: '$&' })).toBe('1$&234');
    expect(formatNumber(1.25e30, { ...money, trim: true })).toBe('¥1.25e+30');
    expect(formatNumber(0.125, percent)).toBe('12.5% YoY');
  });

  it.each([
    [{}, 'type'],
    [{ type: 'currency' }, 'type'],
    [{ ...money, precision: -1 }, 'precision'],
    [{ ...money, precision: 21 }, 'precision'],
    [{ ...money, precision: 1.5 }, 'precision'],
    [{ ...money, percent: 'yes' }, 'percent'],
    [{ ...money, prefix: 4 }, 'prefix'],
    [{ ...money, decimal: false }, 'decimal'],
    [{ ...money, typo: true }, 'typo'],
  ] as const)('无效格式 %j 指向具体属性', (format, key) => {
    const input = { ...base, guides: [{ type: 'grid' }, { type: 'axis', axis: 'y', tick: { format } }] };
    const path = `guides[1].tick.format.${key}`;
    expect(safeParseChartSpec(input)).toMatchObject({ success: false, error: { path } });
    expect(() => compileChartSpec(input as ChartSpec)).toThrow(path);
  });

  it('按第一子层、指定子层或自动推断的有效标度判断数值格式是否可用', () => {
    const x = { type: 'axis', tick: { format: money } } as const;
    const child = { type: 'point', channels: { x: 'sales' } } as const;
    const chart = { ...base, children: [child, { type: 'point', channels: { x: { field: 't', scale: 'time' } } }], guides: [x] };
    expect(parseChartSpec(chart)).toEqual(chart);
    const invalid = [
      { ...base, guides: [x] },
      { ...base, mark: 'line', guides: [x] },
      { ...chart, guides: [{ ...x, child: 'point#2' }] },
      { ...chart, guides: [{ ...x, type: 'grid', axis: 'x', child: 'point#2' }] },
    ];
    for (const input of invalid) expect(safeParseChartSpec(input)).toMatchObject({ success: false, error: { path: 'guides[0].tick.format' } });
    const range = [0, 300] as const;
    for (const scale of [bandScale({ domain: [1, 2], range }), timeScale({ domain: [1, 2], range })]) {
      expect(() => guideTicks(scale, 300, { format: money })).toThrow('tick.format requires a numeric scale');
    }
  });

  it('静态与交互标签共用格式，双轴提示跟随当前子层及共享通道', () => {
    const spec = parseChartSpec(
      JSON.stringify({
        ...base,
        channels: { ...base.channels, x: { field: 't', scale: 'time' } },
        children: [{ type: 'point' }, { type: 'point' }, { type: 'point', id: 'rate', channels: { y: 'rate' } }],
        guides: [
          { type: 'axis', tick: { values: [3_600_000], format: 'HH:mm' } },
          { type: 'axis', axis: 'y', tick: { values: [1234.5], format: money } },
          { type: 'axis', axis: 'y', side: 'right', child: 'rate', tick: { values: [0.125], format: percent } },
        ],
        tooltip: { ...tooltip, hit: { by: 'rate' } },
      }),
    );
    const svg = renderChartSVG(spec);
    installMockCanvas();
    const app = new App({ width: 480, height: 220 });
    try {
      const chart = chartFromSpec(spec);
      app.use(chart);
      const texts = labels(chart.guideNodes.values());
      expect(texts).toEqual(['01:00', '¥1,234.50', '12.5% YoY']);
      for (const text of texts) expect(svg).toContain(`>${text}</text>`);
      expect(chart.hoverAt(plot.x, 100)?.values.rate.y).toBe(0.125);
      expect(labels(chart.tooltipNodes)).toEqual(['01:00', 'point ¥1,234.50', 'point#2 ¥1,234.50', 'rate 12.5% YoY']);
      chart.setGuides([{ type: 'axis', axis: 'y', tick: { format: { type: 'number', si: true, precision: 1 } } }]).render();
      expect(labels(chart.tooltipNodes)).toEqual(['3600000', 'point 1.2k', 'point#2 1.2k', 'rate 0.125']);
      chart
        .setGuides([
          { type: 'grid', tick: { format: money } },
          { type: 'axis', axis: 'y', tick: { format: (_, index) => String(index) } },
        ])
        .render();
      expect(labels(chart.tooltipNodes)).toEqual(['3600000', 'point 1234.5', 'point#2 1234.5', 'rate 0.125']);
    } finally {
      app.dispose();
    }
  });

  it('按 y 命中时标题用驱动子层的格式，宿主的自定义提示优先', () => {
    const options = compileChartSpec({
      ...base,
      channels: { x: 'sales', y: 'sales' },
      children: [{ type: 'point' }, { type: 'point', id: 'rate', channels: { y: 'rate' } }],
      guides: [
        { type: 'axis', tick: { format: money } },
        { type: 'axis', axis: 'y', child: 'rate', tick: { format: percent } },
      ],
      tooltip: { ...tooltip, hit: { axis: 'y', by: 'rate' } },
    });
    installMockCanvas();
    const app = new App({ width: 480, height: 220 });
    try {
      const chart = chartPlugin(options);
      app.use(chart);
      chart.hoverAt(160, plot.y + plot.height);
      expect(labels(chart.tooltipNodes)).toEqual(['12.5% YoY', 'point ¥1,234.50', 'rate ¥1,234.50']);
      app.unuse(chart);
      const custom = chartPlugin({ ...options, tooltip: { ...tooltip, format: () => ['自定义'] } });
      app.use(custom);
      custom.hoverAt(160, 100);
      expect(labels(custom.tooltipNodes)).toEqual(['自定义']);
    } finally {
      app.dispose();
    }
  });
});
