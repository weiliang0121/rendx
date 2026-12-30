import { afterEach, describe, expect, it } from 'vitest';
import { bandScale, cartesian, chartFromSpec, chartPlugin, compileChartSpec, createBarMark, domainKeys, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';

import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

import type { ChartPlugin } from '@weiliang0121/rendx-chart-plugin';
import type { RGBA } from './helpers';

afterEach(cleanup);

const plot = { x: 10, y: 5, width: 180, height: 80 };

function draw<T>(renderer: 'canvas' | 'svg', chart: ChartPlugin<T>) {
  const app = mountApp({ width: 200, height: 100, renderer });
  app.use(chart);
  app.render();
  return { app, chart };
}

type Chart<T> = ReturnType<typeof draw<T>>;

async function compare<T>(actual: Chart<T>, reference: Chart<T>, samples: [x: number, y: number, color: RGBA][]) {
  const shot = await snapshot(actual.app);
  const expected = await snapshot(reference.app);
  for (const [x, y, color] of samples) {
    const point = `(${x}, ${y})`;
    expect(expected.at(x, y), point).toEqual(color);
    expect(shot.at(x, y), point).toEqual(expected.at(x, y));
    expect(actual.chart.hitTest(x, y), point).toEqual(reference.chart.hitTest(x, y));
  }
}

describe.each(['canvas', 'svg'] as const)('%s 后端：声明式图表与手写配置对照', (renderer) => {
  it('分面按各自的绘图区和数据域计算柱高、网格和命中，更新时保留行节点', async () => {
    const data = [
      { id: 'a', region: '东', month: '一', sales: 10 },
      { id: 'b', region: '东', month: '二', sales: 20 },
      { id: 'c', region: '西', month: '一', sales: 10 },
      { id: 'd', region: '西', month: '二', sales: 40 },
    ];
    const facet = { field: 'region', columns: 2, gap: { x: 20, y: 0 }, scales: 'free' } as const;
    const guides = [{ type: 'grid', axis: 'y', tick: { values: [10] }, stroke: 'blue', strokeWidth: 4 }] as const;
    type Row = (typeof data)[number];
    const reference = (rows: Row[]) =>
      chartPlugin<Row>({
        data: rows,
        key: (row) => row.id,
        coord: cartesian(plot),
        marks: [createBarMark<Row>({ fill: 'red' })],
        channels: {
          x: { field: 'month', scale: (domain, cell) => bandScale({ domain: domainKeys(domain), range: [0, cell.width], paddingInner: 0.2 }) },
          y: { field: 'sales', baseline: 0, scale: (domain, cell) => linearScale({ domain: domainRange(domain), range: [cell.height, 0] }) },
        },
        facet,
        guides,
      });
    const chart = chartFromSpec({
      data,
      key: 'id',
      plot,
      mark: { type: 'bar', options: { fill: 'red' } },
      channels: {
        x: { field: 'month', scale: { type: 'band', paddingInner: 0.2 } },
        y: { field: 'sales', baseline: 0, scale: 'linear' },
      },
      facet,
      guides,
    });
    const actual = draw<Row>(renderer, chart);
    const first = actual.chart.nodesOf('bar', '东').get('a');
    expect(first).toBeDefined();
    expect(actual.chart.hitTest(130, 75)).toMatchObject({ panel: '西', key: 'c' });
    expect(actual.chart.hitTest(100, 75)).toBeNull();

    // 两格上限分别是 20、40，值为 10 的网格线在柱间的 y=45、65 处可见。
    await compare(actual, draw(renderer, reference(data)), [
      [30, 55, RED],
      [50, 45, BLUE],
      [100, 75, EMPTY],
      [130, 55, EMPTY],
      [150, 65, BLUE],
      [170, 25, RED],
    ]);

    const updated = [data[0], { ...data[1], sales: 40 }, { ...data[2], sales: 20 }, { ...data[3], sales: 10 }];
    actual.chart.setData(updated).render();
    actual.app.render();
    expect(actual.chart.nodesOf('bar', '东').get('a')).toBe(first);
    await compare(actual, draw(renderer, reference(updated)), [
      [30, 55, EMPTY],
      [50, 45, EMPTY],
      [50, 65, BLUE],
      [130, 55, RED],
      [150, 45, BLUE],
      [150, 65, EMPTY],
      [170, 25, EMPTY],
    ]);
  });

  it('同类型子层各自保留宽度和颜色，场景拾取最上方的柱子', async () => {
    const data = [
      { month: '一', sales: 20 },
      { month: '二', sales: 10 },
    ];
    type Row = (typeof data)[number];
    const reference = chartPlugin<Row>({
      data,
      key: (row) => row.month,
      coord: cartesian(plot),
      channels: {
        x: { field: 'month', scale: bandScale({ domain: ['一', '二'], range: [0, plot.width] }) },
        y: { field: 'sales', baseline: 0, scale: linearScale({ domain: [0, 20], range: [plot.height, 0] }) },
      },
      marks: [
        { ...createBarMark<Row>({ fill: 'red' }), type: 'back' },
        { ...createBarMark<Row>({ fill: 'blue', width: 0.5 }), type: 'front' },
      ],
      children: [{ type: 'back' }, { type: 'front' }],
    });
    const options = compileChartSpec({
      data,
      key: 'month',
      plot,
      channels: { x: { field: 'month', scale: 'band' }, y: 'sales' },
      children: [
        { type: 'bar', id: 'back', options: { fill: 'red' } },
        { type: 'bar', id: 'front', options: { fill: 'blue', width: 0.5 } },
      ],
    });
    const actual = draw(renderer, chartPlugin<Row>(options));
    await compare(actual, draw(renderer, reference), [
      [20, 25, RED],
      [55, 25, BLUE],
      [145, 25, EMPTY],
      [145, 65, BLUE],
    ]);
    expect(actual.chart.hitTest(55, 25)?.key).toBe('一');
    for (const [x, layer] of [
      [20, 'back'],
      [55, 'front'],
    ] as const) {
      const picked = actual.app.scene.pick([x, 25]);
      expect(picked).toBeDefined();
      expect(picked).toBe(actual.chart.nodesOf(layer).get('一'));
    }
  });
});
