// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { chartFromSpec, compileChartSpec, estimateTextWidth, fitChartSpec, parseChartRequest, parseChartSpec, renderChartSVG, safeParseChartRequest } from '../src/main';

import type { ChartGuideSpec, ChartSpec } from '../src/main';

const size = { width: 360, height: 220 };
const data = Array.from({ length: 8 }, (_, i) => ({ month: `2026年${i + 1}月`, sales: (i + 1) * 3, rate: (i + 1) / 8 }));
const base = { data, channels: { x: 'month', y: 'sales' } };
const axis = { type: 'axis' } as const;
const vertical = { ...axis, axis: 'y' } as const;
type Axis = Extract<ChartGuideSpec, { type: 'axis' }>;

function labels(spec: ChartSpec, canvas = size) {
  return [...renderChartSVG(spec, canvas).matchAll(/>([^<]*)<\/text>/g)].map((match) => match[1]);
}

describe('从宿主画布推导显式 plot', () => {
  it('同一声明在窄屏保留首尾、宽屏恢复全部类别，输出能独立解析和绘制', () => {
    const spec = { ...base, guides: [axis, vertical] };
    const original = JSON.stringify(spec);
    const narrow = fitChartSpec(spec, size);
    const wideSize = { ...size, width: 810 };
    const wide = fitChartSpec(spec, wideSize);
    expect(JSON.stringify(spec)).toBe(original);
    expect(fitChartSpec(spec, size)).toEqual(narrow);
    expect(narrow.data).toBe(data);
    expect(narrow.plot.width).toBeLessThan(wide.plot.width);
    expect(narrow.plot.x).toBeGreaterThan(0);
    expect(narrow.plot.y).toBeGreaterThan(0);
    expect(compileChartSpec(narrow).coord?.plot).toEqual(narrow.plot);
    expect(chartFromSpec(wide).scales.x.range).toEqual([0, wide.plot.width]);
    const months = data.map((row) => row.month);
    const small = labels(parseChartSpec(JSON.stringify(narrow))).filter((text) => text.endsWith('月'));
    expect(small.length).toBeLessThan(months.length);
    expect([small[0], small.at(-1)]).toEqual([months[0], months.at(-1)]);
    expect(labels(wide, wideSize).filter((text) => text.endsWith('月'))).toEqual(months);
  });

  it('左右轴读取各自子层的有效域，按数字格式化后的标签和标题留白', () => {
    const format = { type: 'number', precision: 1, percent: true, prefix: '同比' } as const;
    const right = { ...vertical, side: 'right', child: 'rate', tick: { format }, title: { text: '增长率', fontSize: 14 } } as const;
    const spec = fitChartSpec(
      {
        ...base,
        children: [
          { type: 'bar', channels: { y: { field: 'sales', scale: { type: 'linear', domain: [0, 9000000] } } } },
          { type: 'line', id: 'rate', channels: { y: 'rate' } },
        ],
        guides: [vertical, right],
      },
      size,
    );
    expect(spec.plot.x).toBeGreaterThan(estimateTextWidth('5000000', 11) + 10);
    const space = size.width - spec.plot.width - spec.plot.x!;
    expect(space).toBeGreaterThan(estimateTextWidth('同比100.0%', 11) + 10 + 14);
    expect((spec.guides![1] as Axis).size).toBeGreaterThan(estimateTextWidth('同比100.0%', 11) + 10);
    expect(labels(spec)).toEqual(expect.arrayContaining(['同比100.0%', '增长率']));
  });

  it('同侧双轴分开留位，导出时保留两组刻度和标题', () => {
    const { spec } = parseChartRequest(
      {
        ...base,
        children: [{ type: 'bar' }, { type: 'line', id: 'rate', channels: { y: 'rate' } }],
        guides: [
          { ...vertical, tick: { values: [12] }, title: { text: '销量' } },
          { ...vertical, child: 'rate', tick: { values: [0.5], format: { type: 'number', percent: true } }, title: { text: '转化率' } },
        ],
      },
      { size },
    );
    const [first, second] = spec.guides as Axis[];
    expect(second.offset).toBeGreaterThan(first.size!);
    expect(labels(spec)).toEqual(expect.arrayContaining(['12', '销量', '50%', '转化率']));
  });

  it('顶部轴旋转时按锚点增大留白，底部显式轴带、标签和刻度设置原样保留', () => {
    const top = { ...axis, side: 'top', label: { fontSize: 15, rotate: -60, anchor: 'start' }, title: { text: '日期', offset: 5 } } as const;
    const bottom = { ...axis, size: 44, offset: 8, label: { offset: 5 }, tick: { values: [data[0].month, data[7].month], maxLabels: 2, minGap: 80 } };
    const spec = fitChartSpec({ ...base, guides: [top, bottom] }, size);
    expect(spec.plot.y).toBeGreaterThan(70);
    expect(size.height - spec.plot.height - spec.plot.y!).toBeGreaterThanOrEqual(52);
    expect(spec.guides![1]).toEqual(bottom);
    expect(labels(spec)).toContain('日期');
    expect(renderChartSVG(spec, size)).toContain('transform="matrix(');
  });

  it('空数据按显式时间域和 UTC 格式给端点留白，隐藏标签后释放空间', () => {
    const start = Date.UTC(2026, 0, 1);
    const end = start + 6 * 3_600_000;
    const spec = { data: [], mark: 'line', channels: { x: { field: 't', scale: { type: 'time', domain: [start, end] } }, y: 'v' } } as const;
    const dateAxis = { ...axis, tick: { interval: 3_600_000 * 6, format: 'YYYY-MM-DD HH:mm' } } as const;
    const fit = fitChartSpec({ ...spec, guides: [dateAxis] }, size);
    expect(labels(fit)).toEqual(['2026-01-01 00:00', '2026-01-01 06:00']);
    expect(fit.plot.x).toBeGreaterThan(estimateTextWidth('2026-01-01 00:00', 11) / 2);
    const hidden = fitChartSpec({ ...spec, guides: [{ ...dateAxis, label: { hidden: true } }] }, size);
    expect(hidden.plot.width).toBeGreaterThan(fit.plot.width);
    expect(hidden.plot.height).toBeGreaterThan(fit.plot.height);
    expect(labels(hidden)).toEqual([]);
  });

  it('窗口按固定横轴域筛行，纵轴域仍由全表决定，折线补点不改变布局', () => {
    const rows = [
      { t: 0, v: 8000000 },
      { t: 1, v: 2 },
      { t: 2, v: 3 },
      { t: 3, v: 4 },
    ];
    const spec = {
      data: rows,
      mark: 'line',
      channels: { x: { field: 't', scale: { type: 'linear', domain: [1, 2] } }, y: 'v' },
      guides: [
        { ...axis, tick: { values: [0, 1, 2, 3] } },
        { ...vertical, tick: { values: [8000000] } },
      ],
    } as const;
    const { spec: windowed } = parseChartRequest({ ...spec, window: { pad: 1 } }, { size });
    expect(windowed.plot).toEqual(fitChartSpec(spec, size).plot);
    expect(windowed.window).toEqual({ pad: 1 });
    expect(windowed.plot.x).toBeGreaterThan(estimateTextWidth('8000000', 11));
    expect(labels(windowed)).toEqual(['1', '2', '8000000']);
  });

  it('自由分面按单格轴长和各面板有效域计算刻度，格间预留轴带', () => {
    const rows = ['南', '北', '东', '西'].flatMap((region, i) => data.map((row) => ({ ...row, region, sales: row.sales * (i ? 100000 : 1) })));
    const facet = { field: 'region', columns: 2, scales: 'free', titleHeight: 22, gap: { x: 2, y: 3 } } as const;
    const canvas = { width: 580, height: 400 };
    const spec = { ...base, data: rows, facet, guides: [axis, vertical] };
    const each = fitChartSpec(spec, canvas);
    const edge = fitChartSpec({ ...spec, facet: { ...facet, guides: 'edge' } }, canvas);
    expect(each.plot.x).toBeGreaterThan(estimateTextWidth('2000000', 11));
    expect(each.facet!.gap!.x).toBeGreaterThan(estimateTextWidth('2000000', 11));
    expect(each.facet!.gap!.y).toBeGreaterThan(facet.gap.y);
    expect(edge.facet!.gap!.x).toBeLessThan(each.facet!.gap!.x);
    const all = labels(each, canvas);
    expect(all).toEqual(expect.arrayContaining(['南', '北', '东', '西', '2000000']));
    expect(all.filter((text) => text.endsWith('月')).length).toBeLessThan(rows.length);
    expect(facet.gap).toEqual({ x: 2, y: 3 });
  });

  it('仅在边缘绘制的自由分面轴忽略内部面板的长标签', () => {
    const spec = {
      data: [
        { region: '西', type: '甲', value: 4 },
        { region: '东', type: '仅内部面板出现的很长的类别名称', value: 2 },
      ],
      mark: { type: 'bar', options: { valueAxis: 'x' } },
      channels: { x: 'value', y: 'type' },
      guides: [vertical],
      facet: { field: 'region', columns: 2, scales: 'free', guides: 'edge' },
    } as const;
    const fit = fitChartSpec(spec, size);
    expect(labels(fit)).toEqual(['甲']);
    expect(fit.plot.x).toBeLessThan(40);
    const titled = fitChartSpec({ ...base, facet: { field: 'month', columns: 4, titleHeight: 5 } }, size);
    expect(titled.plot.y! + 5).toBeGreaterThanOrEqual(18);
    expect(labels(parseChartSpec(titled))).toEqual(data.map((row) => row.month));
  });

  it('空分面回退到图级显式域，无标题带可抵扣上侧轴的空间', () => {
    const spec = fitChartSpec(
      {
        data: [],
        channels: { x: { field: 't', scale: { type: 'linear', domain: [1, 2] } }, y: { field: 'v', scale: { type: 'linear', domain: [0, 8000000] } } },
        children: [{ type: 'line', channels: { y: { field: 'other', scale: { type: 'linear', domain: [0, 1] } } } }],
        facet: { field: 'region', columns: 2, titleHeight: 32 },
        guides: [
          { ...axis, side: 'top' },
          { ...vertical, tick: { values: [8000000] } },
        ],
      },
      size,
    );
    expect(spec.plot.x).toBeGreaterThan(estimateTextWidth('8000000', 11));
    expect(spec.plot.y).toBeGreaterThan(20);
    expect(labels(spec)).toContain('8000000');
  });

  it('无轴图使用整张画布，图例在窄屏换列，极坐标半径按剩余空间检查', () => {
    expect(fitChartSpec(base, size).plot).toEqual({ x: 0, y: 0, ...size });
    const legend = { type: 'legend', x: 35, y: 10, columns: 3, items: [{ label: '订单' }, { label: '搜索' }, { label: '站外推荐' }] } as const;
    const input = { data: [1, 2, 3].map((end) => ({ start: end - 1, end })), channels: { x0: 'start', x: 'end' }, theme: 'light', mark: 'arc', coord: { type: 'polar', innerRadius: 42 }, guides: [legend] } as const;
    const canvas = { width: 200, height: 220 };
    const fitted = fitChartSpec(input, canvas);
    expect(fitted.guides![0]).toMatchObject({ columns: 2, y: 10 });
    expect(fitted.plot.y).toBeGreaterThanOrEqual(50);
    expect(fitted.plot.y! + fitted.plot.height).toBeLessThan(canvas.height);
    expect(labels(parseChartSpec(fitted), canvas)).toEqual(['订单', '搜索', '站外推荐']);
    expect(() => fitChartSpec({ ...input, coord: { type: 'polar', innerRadius: 90 } }, canvas)).toThrow('coord.innerRadius');
    const lower = fitChartSpec({ ...base, guides: [{ ...legend, y: 200 }] }, size);
    expect(lower.plot.height + lower.plot.y!).toBeLessThan(200);
  });

  it('无效尺寸、轴引用、组合图声明和过小画布保留可定位的字段', () => {
    expect(() => fitChartSpec(base, { width: NaN, height: 200 })).toThrow('size.width');
    expect(() => fitChartSpec(base, { width: 200, height: 0 })).toThrow('size.height');
    expect(() => fitChartSpec({ ...base, guides: [{ ...axis, child: 'missing' }] }, size)).toThrow('guides[0].child');
    expect(() => fitChartSpec({ ...base, mark: 'bar', children: [{ type: 'line' }] }, size)).toThrow('children');
    expect(() => fitChartSpec({ ...base, guides: [vertical] }, { ...size, width: 20 })).toThrow('size.width');
    expect(() => fitChartSpec({ ...base, guides: [{ ...axis, size: 200 }] }, { ...size, height: 100 })).toThrow('size.height');
    expect(safeParseChartRequest({ ...base, guides: [axis] }, { size: { width: 240, height: 20 } })).toMatchObject({ success: false, error: { path: 'size.height' } });
    const facet = { field: 'month', columns: 4 };
    expect(safeParseChartRequest({ ...base, facet, guides: [vertical] }, { size: { width: 80, height: 240 } })).toMatchObject({ success: false, error: { path: 'size.width' } });
    expect(parseChartRequest(base, { size: { width: 1, height: 1 } }).spec.plot).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});
