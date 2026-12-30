import { afterEach, describe, expect, it } from 'vitest';
import { bandScale, cartesian, chartPlugin, createBarMark, domainRange, linearScale } from '@weiliang0121/rendx-chart-plugin';

import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

import type { ChannelSpec, ChartPluginOptions, FacetOptions, MarkDefinition } from '@weiliang0121/rendx-chart-plugin';
import type { RGBA } from './helpers';

afterEach(cleanup);

const plot = { x: 0, y: 0, width: 120, height: 100 };

interface Row {
  store: string;
  month: string;
  value: number;
}

const bar = createBarMark<Row>();
const coloredBar: MarkDefinition<Row> = {
  ...bar,
  update(node, row, ctx) {
    bar.update(node, row, ctx);
    node.attrs.set('fill', row.datum.store === 'A' ? '#ff0000' : '#0000ff');
  },
};

function build(renderer: 'canvas' | 'svg', data: Row[], options: ChartPluginOptions<Row>) {
  const app = mountApp({ width: plot.width, height: plot.height, renderer });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => `${row.store}/${row.month}`,
    coord: cartesian(plot),
    marks: [coloredBar],
    window: {},
    ...options,
  });
  app.use(chart);
  app.render();
  return { app, chart };
}

type Chart = ReturnType<typeof build>;
type Sample = [x: number, y: number, color: RGBA, topKey: string | null, panel?: string];

async function compare(updated: Chart, fresh: Chart, samples: Sample[]) {
  const actual = await snapshot(updated.app);
  const expected = await snapshot(fresh.app);
  for (const [x, y, color, topKey, panel] of samples) {
    const point = `(${x}, ${y})`;
    expect(expected.at(x, y), point).toEqual(color);
    expect(actual.at(x, y), point).toEqual(expected.at(x, y));
    // 图表命中返回整列数据，场景拾取只返回该像素最上方的节点。
    expect(updated.chart.hitTest(x, y), point).toEqual(fresh.chart.hitTest(x, y));
    for (const { app, chart } of [updated, fresh]) {
      const picked = app.scene.pick([x, y]);
      if (topKey === null) expect(picked, point).toBeUndefined();
      else {
        expect(picked, point).toBeDefined();
        expect(picked, point).toBe(chart.nodesOf('bar', panel).get(topKey));
      }
    }
  }
}

describe.each(['canvas', 'svg'] as const)('%s 后端：图表增量更新与新建对照', (renderer) => {
  it('类别窗口平移并重排行后，同列多根柱子的遮挡和命中与新建一致', async () => {
    const data: Row[] = [
      { store: 'A', month: '一', value: 100 },
      { store: 'A', month: '二', value: 40 },
      { store: 'B', month: '二', value: 80 },
      { store: 'B', month: '三', value: 20 },
      { store: 'A', month: '四', value: 60 },
    ];
    const channels = (domain: string[]) => ({
      x: { field: 'month', scale: bandScale({ domain, range: [0, plot.width] }) },
      y: { field: 'value', scale: linearScale({ domain: [0, 100], range: [plot.height, 0] }) },
    });
    const updated = build(renderer, data, { channels: channels(['一', '二', '三']) });
    expect(updated.chart.hitTest(60, 80)?.keys).toEqual(['A/二', 'B/二']);
    expect((await snapshot(updated.app)).at(60, 80)).toEqual(BLUE);

    const rows = [...data].reverse();
    const domain = ['三', '二', '四'];
    updated.chart.setData(rows).setChannels(channels(domain)).render();
    updated.app.render();
    const fresh = build(renderer, rows, { channels: channels(domain) });

    expect(fresh.chart.hitTest(60, 80)?.keys).toEqual(['B/二', 'A/二']);
    expect(fresh.chart.hitTest(20, 60)?.key).toBe('B/三');
    await compare(updated, fresh, [
      [60, 80, RED, 'A/二'],
      [60, 40, BLUE, 'B/二'],
      [20, 90, BLUE, 'B/三'],
      [20, 60, EMPTY, null],
      [100, 60, RED, 'A/四'],
    ]);
  });

  it('切换分组字段后再换基线，每一步的独立标度、柱高和命中都与新建一致', async () => {
    const data: Row[] = [
      { store: 'A', month: '一', value: 10 },
      { store: 'A', month: '二', value: 20 },
      { store: 'B', month: '一', value: 30 },
      { store: 'B', month: '二', value: 40 },
    ];
    const channels = (baseline: number): Record<string, ChannelSpec<Row>> => ({
      x: { field: 'month', scale: (_, cell) => bandScale({ domain: ['一', '二'], range: [0, cell.width] }) },
      y: { field: 'value', baseline, scale: (domain, cell) => linearScale({ domain: domainRange(domain), range: [cell.height, 0] }) },
    });
    const initial: FacetOptions<Row> = { field: 'store', columns: 2, scales: 'free', gap: { x: 20, y: 0 } };
    const updated = build(renderer, data, { channels: channels(0), facet: initial });
    expect(updated.chart.hitTest(37, 60)?.key).toBe('A/二');
    expect((await snapshot(updated.app)).at(12, 60)).toEqual(RED);

    // 仅交换二月的归属。左格上限从 20 升到 40，右格从 40 降到 30。
    const facet: FacetOptions<Row> = { ...initial, field: (row) => (row.month === '一' ? row.store : row.store === 'A' ? 'B' : 'A') };
    updated.chart.setFacet(facet).render();
    updated.app.render();
    const regrouped = build(renderer, data, { channels: channels(0), facet });
    expect(regrouped.chart.hitTest(37, 60)).toMatchObject({ panel: 'A', key: 'B/二' });
    expect(regrouped.chart.hitTest(60, 60)).toBeNull();
    await compare(updated, regrouped, [
      [12, 60, EMPTY, null],
      [37, 60, BLUE, 'B/二', 'A'],
      [60, 60, EMPTY, null],
      [82, 10, BLUE, 'B/一', 'B'],
      [107, 25, EMPTY, null],
    ]);

    // 数据和分组不动，基线改变后左格一月和右格二月的柱顶分别升至 y=50、20。
    updated.chart.setChannels(channels(-20)).render();
    updated.app.render();
    await compare(updated, build(renderer, data, { channels: channels(-20), facet }), [
      [12, 45, EMPTY, null],
      [12, 60, RED, 'A/一', 'A'],
      [107, 15, EMPTY, null],
      [107, 25, RED, 'A/二', 'B'],
    ]);
  });
});
