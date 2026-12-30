import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { cartesian, chartFromSpec, chartPlugin, compileChartSpec, createPointMark } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { ChartSpec } from '../src/main';
import type { RectShape } from '@weiliang0121/rendx-engine';

beforeEach(() => {
  installMockCanvas();
});

const plot = { width: 180, height: 100 };
const data = [
  { month: '一月', sales: 10, rate: 0.25 },
  { month: '二月', sales: 20, rate: 0.5 },
];
const spec = { plot, data, key: 'month', channels: { x: 'month', y: 'sales' } };

function draw<T>(config: ChartSpec<T>) {
  const app = new App({ width: 240, height: 180 });
  const chart = chartFromSpec(config);
  app.use(chart);
  return chart;
}

describe('声明式图表', () => {
  it('默认柱形按字段保持身份，更新数据与绘图区时重算标度', () => {
    const chart = draw(spec);
    const jan = chart.nodes.get('一月')!;
    expect((jan.shape as RectShape).height).toBe(50);
    expect(chart.scales.x.domain).toEqual(['一月', '二月']);
    expect(chart.scales.x.bandwidth?.()).toBeGreaterThan(0);
    expect(chart.scales.y.domain).toEqual([0, 20]);
    chart.setData([{ ...data[1], sales: 40 }, data[0]]).render();
    expect(chart.nodes.get('一月')).toBe(jan);
    expect(chart.keys).toEqual(['二月', '一月']);
    expect((jan.shape as RectShape).height).toBe(25);
    chart.setCoord(cartesian({ x: 5, y: 10, width: 100, height: 160 })).render();
    expect(chart.scales.x.range).toEqual([0, 100]);
    expect((jan.shape as RectShape).height).toBe(40);
  });

  it('横向柱的数值轴包含零，数字年份按类别处理', () => {
    const chart = draw({
      data: [
        { yr: 2023, v: -3 },
        { yr: 2025, v: 6 },
      ],
      plot,
      mark: { type: 'bar', options: { valueAxis: 'x' } },
      channels: { x: 'v', y: 'yr' },
    });
    expect(chart.scales.y.domain).toEqual([2023, 2025]);
    expect(chart.scales.y.range).toEqual([0, 100]);
    expect(chart.scales.x.domain).toEqual([-3, 6]);
    expect((chart.nodes.get(0)!.shape as RectShape).width).toBeCloseTo(60);
  });

  it('折线 x 随数据切换类别与连续标度，系列按通道分组', () => {
    const chart = draw<{ week: string | number; team: string; v: number }>({
      data: [
        { week: '周一', team: '甲', v: 1 },
        { week: '周二', team: '乙', v: 3 },
      ],
      plot,
      channels: { x: 'week', y: 'v', series: 'team' },
      mark: 'line',
    });
    expect(chart.scales.x.map('周一')).toBeCloseTo(45);
    expect([...chart.seriesNodes.keys()]).toEqual(['甲', '乙']);
    chart
      .setData([
        { week: 1, team: '甲', v: 1 },
        { week: 3, team: '甲', v: 3 },
      ])
      .render();
    expect(chart.scales.x.map(2)).toBe(90);
    expect(chart.scales.y.domain).toEqual([1, 3]);
    expect([...chart.seriesNodes.keys()]).toEqual(['甲']);
  });

  it('显式域在空数据时仍然生成轴，后续换数据不改变域', () => {
    const chart = draw<(typeof data)[number]>({ ...spec, data: [], channels: { x: { field: 'month', scale: { type: 'band', domain: ['一月', '二月'] } }, y: { field: 'sales', scale: { type: 'linear', domain: [0, 100] } } }, guides: [{ type: 'axis', axis: 'y' }] });
    expect(chart.nodes.size).toBe(0);
    expect(chart.guideNodes.size).toBeGreaterThan(0);
    expect(chart.scales.y.map(25)).toBe(75);
    chart.setData(data).render();
    expect((chart.nodes.get('一月')!.shape as RectShape).height).toBe(10);
    expect(chart.scales.y.domain).toEqual([0, 100]);
  });

  it('双轴图共享 x，独立 y 不继承销量域或零基线', () => {
    const chart = draw({ ...spec, channels: { x: 'month', y: { field: 'sales', scale: { type: 'linear', domain: [0, 100] } } }, children: [{ type: 'bar' }, { type: 'line', id: 'rate', channels: { y: 'rate' } }], guides: [{ type: 'axis', axis: 'y', child: 'rate', side: 'right' }] });
    expect(chart.scalesOf('rate').x).toBe(chart.scales.x);
    expect(chart.scalesOf('bar').y.domain).toEqual([0, 100]);
    expect(chart.scalesOf('rate').y.domain).toEqual([0.25, 0.5]);
    expect(chart.guideChildMisses).toEqual([]);
    expect(chart.seriesNodesOf('rate').size).toBe(1);
  });

  it('同类图形的选项只应用在当前子层，切换 mark 后可以再恢复', () => {
    const chart = draw({ ...spec, children: [{ type: 'bar', options: { width: 0.5 } }, { type: 'bar' }] });
    expect(chart.children).toEqual(['bar', 'bar#2']);
    const width = (id: string) => (chart.nodesOf(id).get('一月')!.shape as RectShape).width;
    expect(width('bar')).toBeCloseTo(width('bar#2') / 2);
    chart.setMarkType('line').render();
    expect(chart.seriesNodesOf('bar').size).toBe(1);
    chart.setMarkType('bar').render();
    expect(width('bar')).toBeCloseTo(width('bar#2') / 2);
    expect(() => chart.addMark({ type: 'bar', definition: createPointMark() })).toThrow(/does not match/);
  });

  it('面板内的圆环按实际格宽计算半径，输入不需要 y 字段', () => {
    const chart = draw({
      data: [
        { region: '西', start: 0, end: 1 },
        { region: '东', start: 0, end: 1 },
      ],
      plot,
      facet: { field: 'region', columns: 2 },
      coord: { type: 'polar', innerRadius: 15 },
      mark: { type: 'arc', options: { gap: 3 } },
      channels: { x0: 'start', x: 'end' },
    });
    expect(chart.scalesOf('arc', '东').x.range).toEqual([0, 2 * Math.PI]);
    expect(chart.scalesOf('arc', '东').y.range).toEqual([15, 45]);
    expect(chart.nodesOf('arc', '东').get(1)?.visible).toBe(true);
    expect(chart.nodesOf('arc', '西').get(0)?.visible).toBe(true);
  });

  it('编译后可补入函数式字段，原始声明可复用', () => {
    const config = Object.freeze({ ...spec, mark: 'area', channels: Object.freeze({ ...spec.channels }) } as const);
    const options = compileChartSpec(config);
    options.channels!.y = { ...options.channels!.y, field: (row) => row.sales * 2 };
    const chart = chartPlugin(options);
    expect(chart.scales.y.domain).toEqual([0, 40]);
    expect(chartFromSpec(config).scales.y.domain).toEqual([0, 20]);
  });

  it('子层可单独开启裁剪，并在图级裁剪切换时保留路径', () => {
    const chart = draw({ ...spec, clip: false, children: [{ type: 'bar', clip: true }, { type: 'point' }] });
    const clip = chart.plotClip;
    expect(clip).not.toBeNull();
    expect(chart.nodesOf('bar').get('一月')?.attrs.clipPath).toBe(clip);
    expect(chart.nodesOf('point').get('一月')?.attrs.clipPath).toBeUndefined();
    chart.setClip(true).render();
    expect(chart.nodesOf('point').get('一月')?.attrs.clipPath).toBe(clip);
    chart.setClip(false).render();
    expect(chart.nodesOf('bar').get('一月')?.attrs.clipPath).toBe(clip);
    expect(chart.nodesOf('point').get('一月')?.attrs.clipPath).toBeUndefined();
    chart.removeMark('bar').render();
    expect(chart.plotClip).toBeNull();
  });

  it('恒等标度的占位域不参与窗口筛选', () => {
    const chart = draw({
      data: [
        { x: 10, y: 1 },
        { x: 40, y: 2 },
      ],
      plot,
      mark: 'point',
      window: {},
      channels: { x: { field: 'x', scale: 'identity' }, y: 'y' },
    });
    expect(chart.keys).toEqual([0, 1]);
    expect(chart.windowRange).toBeNull();
  });

  it('雷达图的类别按圆周均分，首尾不重叠', () => {
    const chart = draw({
      data: [
        { x: 'A', y: 10 },
        { x: 'B', y: 20 },
        { x: 'C', y: 15 },
      ],
      plot,
      coord: 'polar',
      mark: { type: 'line', options: { closed: true } },
      channels: { x: 'x', y: { field: 'y', baseline: 0 } },
    });
    expect(chart.scales.x.map('A')).toBeCloseTo(Math.PI / 3);
    expect(chart.scales.x.map('C')).toBeCloseTo((5 * Math.PI) / 3);
    expect([...chart.seriesNodes.values()][0].visible).toBe(true);
  });

  it('按组归一化的小提琴图只需采样点，不需要共享密度峰值', () => {
    const chart = draw({
      data: [
        {
          group: 'A',
          points: [
            { value: 0, density: 0 },
            { value: 1, density: 3 },
            { value: 2, density: 0 },
          ],
        },
      ],
      plot,
      mark: { type: 'violin', options: { normalize: 'own' } },
      channels: { x: 'group', y: { field: 'value', scale: { type: 'linear', domain: [0, 2] } }, points: 'points' },
    });
    expect(chart.nodes.get(0)?.visible).toBe(true);
  });

  it('箱形图和误差棒共享显式统计域，辅助通道保留原值', () => {
    const chart = draw({ data: [{ group: 'A', min: 1, q1: 2, q2: 4, q3: 5, max: 7 }], plot, children: [{ type: 'box' }, { type: 'errorbar', options: { channels: { lo: 'q1', hi: 'q3' } } }], channels: { x: 'group', y: { field: 'q2', scale: { type: 'linear', domain: [0, 8] } }, min: 'min', q1: 'q1', q2: 'q2', q3: 'q3', max: 'max' } });
    expect(chart.nodesOf('box').get(0)?.visible).toBe(true);
    expect(chart.nodesOf('errorbar').get(0)?.visible).toBe(true);
    expect(chart.scalesOf('errorbar').y).toBe(chart.scalesOf('box').y);
  });

  it('启用窗口后按显式类别域筛选，并保留全量的 y 域', () => {
    const chart = draw({ ...spec, window: {}, channels: { x: { field: 'month', scale: { type: 'band', domain: ['一月'] } }, y: 'sales' } });
    expect(chart.keys).toEqual(['一月']);
    expect(chart.scales.y.domain).toEqual([0, 20]);
  });
});

describe('配置错误的定位', () => {
  it.each([
    [{ plot: { width: 0, height: 25 } }, 'plot.width'],
    [{ key: '' }, 'key'],
    [{ mark: 'pie' }, 'mark.type'],
    [{ mark: 'line', children: [{ type: 'point' }] }, 'mark or children'],
    [{ children: [] }, 'children'],
    [
      {
        children: [
          { type: 'bar', id: 'sales' },
          { type: 'line', id: 'sales' },
        ],
      },
      'children[1].id',
    ],
    [{ channels: { x: 'month' } }, 'channels.y'],
    [{ channels: { x: 'month', y: '' } }, 'channels.y.field'],
    [{ channels: { x: { field: 'month', scale: 'linear' }, y: 'sales' } }, 'channels.x.scale'],
    [{ children: [{ type: 'line', channels: { y: { field: 'rate', baseline: Infinity } } }] }, 'children[0].channels.y.baseline'],
    [{ channels: { x: 'month', y: { field: 'sales', scale: 'log' } } }, 'channels.y.baseline'],
    [{ guides: [{ type: 'axis', child: 'missing' }] }, 'guides[0].child'],
    [{ facet: { field: 'region', columns: 0 } }, 'facet.columns'],
    [{ coord: 'polar' }, 'mark.type'],
    [{ mark: 'arc', coord: 'cartesian' }, 'coord'],
    [{ mark: 'arc', coord: { type: 'polar', innerRadius: 70 } }, 'coord.outerRadius'],
    [{ mark: 'arc', guides: [{ type: 'grid' }] }, 'guides[0]'],
  ] as const)('拒绝错误的 %s 配置', (change, path) => {
    expect(() => compileChartSpec({ ...spec, ...change } as ChartSpec)).toThrow(path);
  });

  it('非法行键带出下标和字段名', () => {
    expect(() => draw({ ...spec, key: 'missing' })).toThrow('data[0].missing');
  });
});
