import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import type { Plugin } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChannelSpec } from '../src/main';

/**
 * 配置问题不该是静默的。
 *
 * 缺 `coord`、缺 x/y 通道、通道有字段却没给 `scale`，这三种情况下画面上都是白纸，
 * 而代码一行都不报——只能靠数 `chart.nodes.size` 才发现。这里钉住「报什么 / 报几次 /
 * 怎么关掉」，以及**不该报**的那一类：子层自己把标度补齐时，图级没有也不算问题
 * （组合图的柱与线常常各声明一套通道），拿图级表判断会误报。
 */

const PLOT = { x: 20, y: 10, width: 300, height: 100 };
const ROWS = [{ month: '一月', value: 10 }];
const MONTHS = ROWS.map((row) => row.month);

let warned: string[] = [];

beforeEach(() => {
  installMockCanvas();
  warned = [];
  vi.spyOn(console, 'warn').mockImplementation((message?: unknown) => {
    warned.push(String(message));
  });
});

/** 位置通道的两把尺子，正常配置就靠它 */
const scales = () => ({
  x: bandScale({ domain: MONTHS, range: [0, PLOT.width] }),
  y: linearScale({ domain: [0, 100], range: [PLOT.height, 0] }),
});

/** 只把它装到 App 上：参数取 Plugin，ChartPlugin<任意数据类型> 都能传 */
const mount = (chart: Plugin) => {
  const app = new App({ width: 400, height: 200 });
  app.use(chart);
  return app;
};

describe('chart / 配置问题的提示', () => {
  it('缺 coord：报一条，且只报一次', () => {
    const chart = chartPlugin({ data: ROWS, encoding: { x: 'month', y: 'value' }, scales: scales() });
    mount(chart);

    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain('[rendx-chart-plugin]');
    expect(warned[0]).toContain('没有 coord');

    // 反复 render 不该刷屏：同一个问题只报一次
    chart.render().render();
    expect(warned).toHaveLength(1);
  });

  it('通道有字段没标度：只报漏掉的那一个', () => {
    const { x } = scales();
    mount(chartPlugin({ data: ROWS, encoding: { x: 'month', y: 'value' }, scales: { x }, coord: cartesian(PLOT) }));

    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain('通道 y 没有标度');
  });

  it('完全没配通道：报「没有 x / y 通道」', () => {
    mount(chartPlugin({ data: ROWS, coord: cartesian(PLOT) }));

    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain('没有 x / y 通道');
  });

  it('子层自己补齐标度时不报：判据是每个子层生效的那张表', () => {
    const { x, y } = scales();
    const channels: Record<string, ChannelSpec> = {
      x: { field: 'month', scale: x },
      y: { field: 'value', scale: y },
    };
    // 图级只有 encoding，标度全写在子层上——组合图的常见写法，不是问题
    mount(chartPlugin({ data: ROWS, coord: cartesian(PLOT), encoding: { x: 'month', y: 'value' }, children: [{ type: 'bar', channels }] }));

    expect(warned).toEqual([]);
  });

  it('配置齐全时一句话都不说', () => {
    mount(chartPlugin({ data: ROWS, encoding: { x: 'month', y: 'value' }, scales: scales(), coord: cartesian(PLOT) }));

    expect(warned).toEqual([]);
  });

  it('warnings: false 时完全安静', () => {
    const chart = chartPlugin({ data: ROWS, warnings: false });
    mount(chart);

    expect(warned).toEqual([]);
  });

  it('报过的 key 各报一次：三个问题三条，不会互相顶掉', () => {
    // 没有 coord 的实例只报 coord；另一种配置报通道——两者各自一条，互不影响
    mount(chartPlugin({ data: ROWS, encoding: { x: 'month', y: 'value' }, scales: scales() }));
    mount(chartPlugin({ data: ROWS, coord: cartesian(PLOT) }));

    expect(warned).toHaveLength(2);
  });
});
