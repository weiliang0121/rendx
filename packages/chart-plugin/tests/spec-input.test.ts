import { describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { chartFromSpec, chartSpecSchema, compileChartSpec, parseChartSpec, safeParseChartSpec } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

const plot = { width: 240, height: 120 };
const data = [
  { id: 1, month: 'Jan', sales: 100, rate: 0.1 },
  { id: 2, month: 'Feb', sales: 200, rate: 0.2 },
];
const channels = { x: 'month', y: 'sales' };
const spec = { data, key: 'id', plot, channels };

function rejects(input: unknown, path: string) {
  expect(safeParseChartSpec(input)).toMatchObject({ success: false, error: { path, message: expect.stringContaining(path) } });
  expect(() => parseChartSpec(input)).toThrow(path);
}

describe('结构化图表输入', () => {
  it('Schema 能直接序列化，复用同一份图级和子层通道约束', () => {
    const schema = JSON.parse(JSON.stringify(chartSpecSchema));
    expect(schema).toEqual(chartSpecSchema);
    expect(schema).toMatchObject({ type: 'object', required: ['data', 'plot', 'channels'], additionalProperties: false });
    expect(schema.properties.channels).toEqual({ $ref: '#/$defs/channels' });
    expect(schema.properties.children.items.anyOf[0].properties.channels).toEqual(schema.properties.channels);
  });

  it('解析组合图、主题、guide 与交互，解析结果可直接交给 chartFromSpec', () => {
    const input = {
      ...spec,
      id: 'report',
      theme: { base: 'dark', palette: ['#0cc', 'rgba(20, 40, 60, 0.4)'] },
      children: [{ type: 'bar' }, { id: 'rate', type: 'line', options: { curve: 'monotone-x' }, channels: { y: { field: 'rate', scale: { type: 'linear', domain: [0, 1], clamp: true } } } }],
      guides: [
        { type: 'axis', axis: 'y', side: 'right', child: 'rate', tick: { count: 5 }, title: { text: '转化率' } },
        { type: 'grid', dash: [3, 3], axis: 'y' },
        { type: 'legend', x: 2, y: 3, items: [{ label: '销量' }] },
      ],
      tooltip: { width: 100, lineHeight: 16, hit: { by: 'rate' }, offset: [12, 6] },
      brush: { axes: 'x', threshold: 3 },
      transition: { update: { duration: 180, easing: 'outCubic' } },
      window: null,
    };
    const result = safeParseChartSpec(JSON.stringify(input));
    expect(result).toEqual({ success: true, data: input });
    const parsed = parseChartSpec(Object.freeze(input));
    expect(parsed).toEqual(input);
    expect(parsed.data[0]).not.toBe(input.data[0]);
    installMockCanvas();
    const app = new App(plot);
    const chart = chartFromSpec(parsed);
    app.use(chart);
    expect(chart.scalesOf('rate').y.domain).toEqual([0, 1]);
    app.dispose();
  });

  it('允许空表、缺值和显式统计域', () => {
    expect(parseChartSpec({ ...spec, data: [] }).data).toEqual([]);
    const sparse = [{ month: 'Jan' }, { month: 'Feb', sales: null }];
    expect(parseChartSpec({ plot, data: sparse, channels, mark: 'line' }).data).toEqual(sparse);
    const violin = {
      plot,
      data: [{ group: '', points: [{ value: 0, density: 1 }] }],
      mark: { type: 'violin', options: { normalize: 'own' } },
      facet: { field: 'group', columns: 1, titleStyle: { fill: 'blue' } },
      channels: { x: 'group', y: { field: 'value', scale: { type: 'linear', domain: [0, 1] } }, points: 'points' },
    };
    expect(parseChartSpec(violin)).toEqual(violin);
    const arc = { ...spec, mark: 'arc', channels: { x: 'sales', y: { field: 'radius', scale: { type: 'linear', domain: [0, 1] } } } };
    expect(parseChartSpec(arc)).toEqual(arc);
    rejects({ ...arc, mark: { type: 'arc', options: { radius: 'value' } } }, 'channels.y.field');
  });

  it('在编译阶段验证由行值或基线决定的对数域', () => {
    const chart = { ...spec, mark: 'line', channels: { x: 'month', y: { field: 'sales', scale: 'log' } } };
    expect(parseChartSpec(chart)).toEqual(chart);
    rejects({ ...chart, data: [data[0], { ...data[1], sales: -10 }] }, 'data[1].sales');
    rejects({ ...chart, data: [{ ...data[0], sales: 0 }] }, 'data[0].sales');
    rejects({ ...chart, channels: { ...channels, y: { field: 'sales', baseline: -1, scale: { type: 'log', domain: [10, 200] } } } }, 'channels.y.baseline');
  });

  it.each([[{ id: 'B' }], [['B']]])('系列和分面的每个分组值都要检查，拒绝 %j', (group) => {
    const input = {
      ...spec,
      data: [
        { ...data[0], group: 'A' },
        { ...data[1], group },
      ],
    };
    const line = { ...input, mark: 'line', channels: { ...channels, series: 'group' } } as const;
    rejects(line, 'data[1].group');
    rejects({ ...input, mark: 'area', series: 'team', channels: { ...channels, team: 'group' } }, 'data[1].group');
    rejects({ ...input, children: [{ type: 'area', series: 'team', channels: { team: { field: 'group' } } }] }, 'data[1].group');
    rejects({ ...input, series: 'team', children: [{ type: 'line', channels: { team: 'group' } }] }, 'data[1].group');
    const facet = { ...input, facet: { field: 'group', columns: 2 } };
    rejects(JSON.stringify(facet), 'data[1].group');
    expect(() => compileChartSpec(line)).toThrow('data[1].group');
    expect(() => compileChartSpec(facet)).toThrow('data[1].group');

    // 子层覆盖后，未用于分组的原字段仍可携带结构化数据。
    const overridden = { ...input, channels: line.channels, children: [{ type: 'line', channels: { series: 'month' } }] };
    expect(parseChartSpec(overridden)).toEqual(overridden);
  });

  it('只允许时间标度使用声明式时间格式，按 guide 引用的子层和轴校验', () => {
    const input = { ...spec, children: [{ type: 'line', id: 'trend', channels: { x: { field: 'id', scale: 'time' } } }] };
    const axis = { type: 'axis', child: 'trend', tick: { format: 'HH:mm' } };
    const chart = { ...input, guides: [axis] };
    expect(parseChartSpec(JSON.stringify(chart))).toEqual(chart);
    const implicit = { ...input, guides: [{ type: 'axis', tick: axis.tick }] };
    expect(parseChartSpec(implicit)).toEqual(implicit);
    for (const format of ['%H:%M', 'unknown', () => '12:00']) {
      rejects({ ...input, guides: [{ ...axis, tick: { format } }] }, 'guides[0].tick.format');
    }
    rejects({ ...input, guides: [{ ...axis, axis: 'y' }] }, 'guides[0].tick.format');
    rejects({ ...spec, guides: [{ type: 'axis', tick: axis.tick }] }, 'guides[0].tick.format');
  });

  it.each([
    [{ data: [null] }, 'data[0]'],
    [{ data: [[1]] }, 'data[0]'],
    [{ key: 'missing' }, 'data[0].missing'],
    [{ data: [data[0], data[0]] }, 'data[1].id'],
    [{ id: 'a:b' }, 'id'],
    [{ plot: { width: -1, height: 10 } }, 'plot.width'],
    [{ theme: { palette: [] } }, 'theme.palette'],
    [{ theme: { palette: ['url(file.svg)'] } }, 'theme.palette[0]'],
    [{ mark: 'pie' }, 'mark'],
    [{ mark: { type: 'bar', options: { r: 3 } } }, 'mark.options.r'],
    [{ mark: 'point', children: [{ type: 'line' }] }, 'children'],
    [{ children: [] }, 'children'],
    [{ children: [{ type: 'bad' }] }, 'children[0].type'],
    [{ children: [{ type: 'point', channels: { y: { field: 'typo' } } }] }, 'children[0].channels.y.field'],
    [{ channels: { x: 'month' } }, 'channels.y'],
    [{ channels: { ...channels, x: 'missing' } }, 'channels.x'],
    [{ channels: { ...channels, y: { field: 'typo', scale: { type: 'linear', domain: [0, 100] } } } }, 'channels.y.field'],
    [{ channels: { ...channels, y: 'month' } }, 'data[0].month'],
    [{ mark: 'box' }, 'channels.min'],
    [{ mark: 'line', series: 'unknown' }, 'series'],
    [{ channels: { ...channels, y: { field: 'sales', scale: 'log' } } }, 'channels.y.baseline'],
    [{ channels: { ...channels, y: { field: 'sales', scale: { type: 'linear', range: [1] } } } }, 'channels.y.scale.range'],
    [{ channels: { ...channels, y: { field: 'sales', scale: { type: 'linear', padding: 0.5 } } } }, 'channels.y.scale.padding'],
    [{ guides: [{ type: 'axis', child: 'unknown' }] }, 'guides[0].child'],
    [{ guides: [{ type: 'axis', tick: { count: 1e9 } }] }, 'guides[0].tick.count'],
    [{ guides: [{ type: 'axis', label: { hidden: 'yes' } }] }, 'guides[0].label.hidden'],
    [{ guides: [{ type: 'legend', x: 0, y: 0 }] }, 'guides[0].items'],
    [{ facet: { field: 'region', columns: 2 } }, 'facet.field'],
    [{ facet: { field: 'month', columns: 2, titleHeight: 121 } }, 'facet'],
    [{ facet: { field: 'month', columns: 4 }, mark: 'line', coord: { type: 'polar', innerRadius: 42 } }, 'coord.outerRadius'],
    [{ tooltip: { width: 20 } }, 'tooltip.lineHeight'],
    [{ tooltip: { width: 20, lineHeight: 10, format: () => [] } }, 'tooltip.format'],
    [{ tooltip: { width: 20, lineHeight: 10, hit: { by: 'bad' } } }, 'tooltip.hit.by'],
    [{ brush: { axes: 'z' } }, 'brush.axes'],
    [{ brush: { onSelect: 'return 1' } }, 'brush.onSelect'],
    [{ warnings: 'no' }, 'warnings'],
    [{ extra: 1 }, 'extra'],
  ] as const)('为错误配置 %s 返回字段路径', (change, path) => rejects({ ...spec, ...change }, path));

  it('拒绝错误的 JSON、非有限数字和不能表达为 JSON 的值', () => {
    rejects('{', '$');
    rejects('null', '$');
    rejects(JSON.stringify(spec).replace('100', '1e999'), 'data[0].sales');
    for (const invalid of [undefined, NaN, Infinity, 1n, Symbol(), () => 1, new Date(), new Map()]) {
      rejects({ ...spec, data: [{ ...data[0], values: [invalid] }] }, 'data[0].values[0]');
    }
  });

  it('对象输入不会执行 getter 或 toJSON，拒绝环和危险键', () => {
    const getter = vi.fn();
    const row = Object.defineProperty({ ...data[0] }, 'value', { get: getter, enumerable: true });
    rejects({ ...spec, data: [row] }, 'data[0].value');
    rejects({ ...spec, toJSON: getter }, 'toJSON');
    expect(getter).not.toHaveBeenCalled();
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    rejects({ ...spec, data: [{ ...data[0], cyclic }] }, 'data[0].cyclic[0]');
    rejects({ ...spec, channels: { ...channels, x: 'constructor' } }, 'channels.x');
    rejects(JSON.stringify({ ...spec, data: [{ ...data[0], ['__proto__']: {} }] }), 'data[0].__proto__');
  });
});
