// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { parseChartSpec, renderChartCanvas, renderChartPNG, renderChartSVG } from '../src/main';

import type { ChartGuideSpec, ChartSpec } from '../src/main';

const data = [
  { name: '一月', sales: 12 },
  { name: '二月', sales: 24 },
];
const spec = { data, key: 'name', plot: { width: 160, height: 80 }, channels: { x: 'name', y: 'sales' } };

describe('无 DOM 的静态图表', () => {
  it('气泡按数值标度映射数字和数字字符串，缺值仍用固定半径', () => {
    const bubbles = (sizes: readonly unknown[]) => {
      const data = sizes.map((s, i) => ({ x: i, y: i, s }));
      const size = { field: 's', scale: { type: 'sqrt', range: [2, 10] } };
      const chart = parseChartSpec(JSON.stringify({ plot: spec.plot, data, channels: { x: 'x', y: 'y', size }, mark: 'point' }));
      return [...renderChartSVG(chart).matchAll(/ r="([^"]+)"/g)].map((match) => Number(match[1]));
    };
    expect(bubbles([1, 4, 9])).toEqual([2, 6, 10]);
    expect(bubbles(['1', '4', '9', '', null, undefined])).toEqual([2, 6, 10, 3, 3, 3]);
    expect(() => bubbles(['1', 'oops'])).toThrow('data[1].s');
  });

  it('日内时间轴在自动刻度、毫秒步长和 JSON 格式下都能辨认时刻', () => {
    const data = Array.from({ length: 7 }, (_, h) => ({ t: Date.UTC(2026, 2, 8, h), v: h + 1 }));
    const time = { data, plot: { width: 480, height: 180 }, mark: 'line', channels: { x: { field: 't', scale: 'time' }, y: 'v' } } as const;
    const labels = (tick: Extract<ChartGuideSpec, { type: 'axis' }>['tick']) => {
      const chart = { ...time, guides: [{ type: 'axis', tick }] } satisfies ChartSpec;
      const svg = renderChartSVG(parseChartSpec(JSON.stringify(chart)));
      return [...svg.matchAll(/>([^<]*)<\/text>/g)].map((match) => match[1]);
    };
    const hours = ['00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00'];
    expect(labels({})).toEqual(hours);
    expect(labels({ interval: 3_600_000 })).toEqual(hours);
    expect(labels({ format: 'HH:mm' })).toEqual(hours);
    expect(labels({ format: 'YYYY-MM-DD HH:mm', values: [data[1].t] })).toEqual(['2026-03-08 01:00']);
  });

  it('在 Node.js 合并图层，输出独立 SVG 和最终帧', () => {
    expect(typeof document).toBe('undefined');
    const input = parseChartSpec(JSON.stringify({ ...spec, theme: { base: 'dark', palette: ['#4488aa', '#ffcc55'] }, id: 'sales', children: [{ type: 'bar' }, { type: 'line' }], transition: { enter: { duration: 400 } }, tooltip: { width: 80, lineHeight: 20 }, brush: {}, guides: [{ type: 'grid', dash: [3, 2] }, { type: 'axis' }, { type: 'axis', axis: 'y' }] }));
    const before = JSON.stringify(input);
    const svg = renderChartSVG(input);
    expect(JSON.stringify(input)).toBe(before);
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    expect(svg).toContain('viewBox="0 0 228 118"');
    expect(svg).toContain('fill="#171717"');
    expect(svg).toContain('stroke-dasharray="3,2"');
    expect(svg).toContain('fill="#4488aa"');
    expect(svg).toContain('stroke="#ffcc55"');
    expect(svg).toContain('>一月</text>');
    expect(svg).not.toContain('opacity="0"');
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    expect(svg.indexOf('stroke-dasharray')).toBeLessThan(svg.indexOf('fill="#4488aa"'));
    expect(svg.indexOf('fill="#4488aa"')).toBeLessThan(svg.indexOf('stroke="#ffcc55"'));
    expect(svg.indexOf('stroke="#ffcc55"')).toBeLessThan(svg.indexOf('>一月</text>'));
    expect(typeof window).toBe('undefined');
  });

  it('相同声明多次导出不会复用文档 id，每份裁剪定义在当前图内共享', () => {
    const first = renderChartSVG(spec);
    const id = /<clipPath id="([^"]+)"/.exec(first)![1];
    expect(first.match(/<clipPath /g)).toHaveLength(1);
    expect(first.split(`clip-path="url(#${id})"`)).toHaveLength(3);
    expect(renderChartSVG(spec)).not.toContain(id);
    expect(renderChartSVG({ ...spec, clip: false })).not.toContain('clip-path');
  });

  it('标题、描述、轴标签和字体中的 XML 特殊字符不会改变元素结构', () => {
    const label = 'Q1 <text> "M" & 📊';
    const svg = renderChartSVG({ ...spec, data: [{ name: label, sales: 7 }], guides: [{ type: 'axis', label: { fontFamily: 'A" B & C', rotate: 35 } }] }, { title: label, description: '<b>A & B</b>\0' });
    expect(svg).toContain('<title>Q1 &lt;text&gt; &quot;M&quot; &amp; 📊</title>');
    expect(svg).toContain('<desc>&lt;b&gt;A &amp; B&lt;/b&gt;�</desc>');
    expect(svg).toContain('font-family="A&quot; B &amp; C"');
    expect(svg).toContain('transform="matrix(');
    expect(svg).toContain('>Q1 &lt;text&gt; &quot;M&quot; &amp; 📊</text>');
  });

  it('画布尺寸只控制画布，主题底色可覆盖或设为透明', () => {
    const chart = { ...spec, theme: 'dark', plot: { ...spec.plot, x: 10, y: 5 } } satisfies ChartSpec;
    const svg = renderChartSVG(chart, { width: 240, height: 100, background: 'white' });
    expect(svg).toContain('viewBox="0 0 240 100"');
    expect(svg).toContain('fill="white"');
    expect(svg).toContain('M10 5 L170 5 L170 85 L10 85 Z');
    expect(svg).not.toContain('fill="#171717"');
    const clear = renderChartSVG(chart, { background: null });
    expect(clear).toContain('viewBox="0 0 180 90"');
    expect(clear.match(/<rect /g)).toHaveLength(2);
    expect(() => renderChartSVG(chart, { width: 0 })).toThrow('width');
    expect(() => renderChartSVG(chart, { height: NaN })).toThrow('height');
  });

  it('按分面绘制不同形状，区分面板标题与图例', () => {
    const svg = renderChartSVG({ ...spec, theme: 'light', children: [{ type: 'bar' }, { type: 'point' }], facet: { field: 'name', columns: 2, titleHeight: 14, gap: { x: 8, y: 0 } }, guides: [{ type: 'legend', x: 5, y: 90, items: [{ label: '销量' }] }] }, { height: 125 });
    expect(svg).toContain('M0 14 L76 14 L76 80 L0 80 Z M84 14 L160 14 L160 80 L84 80 Z');
    expect(svg.match(/<circle /g)).toHaveLength(2);
    expect(svg).toContain('>一月</text>');
    expect(svg).toContain('>销量</text>');
  });

  it('圆环和面积沿用引擎几何，不需要 Path2D', () => {
    expect(typeof Path2D).toBe('undefined');
    const svg = renderChartSVG({
      ...spec,
      mark: { type: 'arc', options: { gap: 2 } },
      coord: { type: 'polar', innerRadius: 12 },
      channels: { x: 'sales', x0: 'start' },
      data: [
        { name: 'A', start: 0, sales: 1 },
        { name: 'B', start: 1, sales: 3 },
      ],
    });
    expect(svg.match(/<path d="M[^"]+A40 40/g)).toHaveLength(2);
    expect(renderChartSVG({ ...spec, mark: 'area', clip: false })).toMatch(/<path d="M[^"]+Z/);
  });

  it('位图入口在非浏览器环境给出可行的替代入口', async () => {
    expect(() => renderChartCanvas(spec)).toThrow('renderChartSVG');
    await expect(renderChartPNG(spec)).rejects.toThrow('renderChartSVG');
  });
});

it('复用图表的无障碍名称与描述，显式导出参数优先，键盘入口不进入静态图', () => {
  const chart = { ...spec, accessibility: { label: '月度<销量>', description: 'A&B', keyboard: true } };
  const svg = renderChartSVG(chart);
  expect(svg).toContain('<title>月度&lt;销量&gt;</title><desc>A&amp;B</desc>');
  expect(svg).not.toContain('listbox');
  expect(renderChartSVG(chart, { title: '对比', description: '两个点' })).toContain('<title>对比</title><desc>两个点</desc>');
});
