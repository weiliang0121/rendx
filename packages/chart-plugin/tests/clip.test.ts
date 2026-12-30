import { beforeEach, describe, expect, it } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, domainKeys, domainRange, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, Node } from '@weiliang0121/rendx-engine';
import type { ChartPluginOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
});

const PLOT = { x: 10, y: 20, width: 100, height: 80 };
const PLOT2 = { x: 0, y: 0, width: 200, height: 100 };

interface Row {
  m: string;
  v: number;
}

const rows = (count: number): Row[] => Array.from({ length: count }, (_, i) => ({ m: `k${i}`, v: i }));

function mount(data: readonly Row[], options: ChartPluginOptions<Row> = {}, plot = PLOT) {
  const app = new App({ width: 300, height: 200 });
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.m,
    channels: {
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
      y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [domainRange(domain)[0], domainRange(domain)[1]], range: [100, 0] }) },
    },
    coord: cartesian(plot),
    ...options,
  });
  app.use(chart);
  const layer = app.getLayer(CHART_LAYERS.marks) as Layer;
  return { app, chart, layer };
}

const marks = (layer: Layer): Node[] => layer.children as Node[];

const clipOf = (node: Node) => node.attrs.values.clipPath;

describe('chart-plugin / plot 裁剪', () => {
  it('默认把 marks 裁到 plot 矩形，且所有节点共用同一份路径', () => {
    const { chart, layer } = mount(rows(12));
    const nodes = marks(layer);
    expect(nodes.length).toBe(12);

    const clip = chart.plotClip;
    expect(clip).not.toBeNull();
    // 路径就是 plot 矩形，不是包围盒、也不是整块画布
    expect(clip?.path).toBe('M10 20 L110 20 L110 100 L10 100 Z');

    for (const node of nodes) {
      expect(clipOf(node)).toBe(`url(#${clip?.id})`);
      // 共用的是同一个对象：SVG 那边据此只写一份 defs
      expect(node.attrs.clipPath).toBe(clip);
    }
  });

  it('clip: false 时一个节点都不挂', () => {
    const { chart, layer } = mount(rows(12), { clip: false });
    expect(chart.plotClip).toBeNull();
    for (const node of marks(layer)) expect(node.attrs.clipPath).toBeUndefined();
  });

  it('子层 clip: false 不裁，其余子层照裁', () => {
    // 点标记有半径：圆压在图边上时应该整个看见，被裁一半就不像标记了
    const { chart, layer } = mount(rows(4), {
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'point', id: 'dot', clip: false },
      ],
    });
    const clip = chart.plotClip;
    const byName = new Map(marks(layer).map((node) => [node.name, node]));
    expect(byName.get('mark-bar-k0')?.attrs.clipPath).toBe(clip);
    expect(byName.get('mark-dot-k0')?.attrs.clipPath).toBeUndefined();
  });

  it('setClip(false) 把已有节点上的引用清掉，重新打开后挂回来', () => {
    const { chart, layer } = mount(rows(4));
    const before = marks(layer).map((node) => node.attrs.clipPath);

    chart.setClip(false);
    expect(chart.plotClip).toBeNull();
    expect(marks(layer).every((node) => node.attrs.clipPath === undefined)).toBe(true);
    expect(marks(layer).every((node) => !('clipPath' in node.attrs.values))).toBe(true);

    chart.setClip(true);
    chart.render();
    const reopened = chart.plotClip;
    expect(reopened).not.toBeNull();
    // 换了一份对象，但节点上仍然是同一份引用
    expect(marks(layer).every((node) => node.attrs.clipPath === reopened)).toBe(true);
    expect(reopened?.id).not.toBe(before[0]?.id);
  });

  it('plot 变了只改 path，对象与 id 都不换', () => {
    const { chart, layer } = mount(rows(4));
    const clip = chart.plotClip;
    const nodes = marks(layer);

    chart.setCoord(cartesian(PLOT2));
    chart.render();

    expect(chart.plotClip).toBe(clip);
    expect(clip?.path).toBe('M0 0 L200 0 L200 100 L0 100 Z');
    // 路径是共享对象上的值，节点不需要重挂
    for (const node of nodes) expect(node.attrs.clipPath).toBe(clip);
  });

  it('两张图各自的裁剪 id 不同：SVG 的 url(#id) 是文档级解析', () => {
    const a = mount(rows(3));
    const b = mount(rows(3));
    expect(a.chart.plotClip?.id).not.toBe(b.chart.plotClip?.id);
  });

  it('系列 mark（折线）也裁', () => {
    const { layer } = mount(rows(5), { markType: 'line' });
    const nodes = marks(layer);
    expect(nodes.length).toBe(1);
    expect(clipOf(nodes[0])).toMatch(/^url\(#rendx-chart-clip-\d+\)$/);
  });

  it('guide 节点不裁：轴标签与图例本来就在 plot 之外', () => {
    const { chart } = mount(rows(6), { guides: [{ type: 'axis', axis: 'y', size: 40, tick: { count: 3 } }] });
    const guides = [...chart.guideNodes.values()];
    expect(guides.length).toBeGreaterThan(0);
    for (const node of guides) expect(node.attrs.clipPath).toBeUndefined();
  });

  it('SVG 后端：一张图只写一份 clipPath，节点上仍是同一个 url', () => {
    const app = new App({ width: 300, height: 200, renderer: 'svg' });
    const chart = chartPlugin<Row>({
      data: rows(6),
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
        y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) },
      },
      coord: cartesian(PLOT),
    });
    app.use(chart);
    app.render();

    const svg = (app.getLayer(CHART_LAYERS.marks) as Layer).renderer.el as unknown as SVGSVGElement;
    const defs = svg.querySelectorAll('defs clipPath');
    expect(defs.length).toBe(1);
    expect(defs[0].id).toBeTruthy();
    expect(defs[0].querySelector('path')?.getAttribute('d')).toBe(chart.plotClip?.path);

    const rects = [...svg.querySelectorAll('rect')];
    expect(rects.length).toBe(6);
    for (const rect of rects) expect(rect.getAttribute('clip-path')).toBe(`url(#${defs[0].id})`);
  });

  it('SVG 后端：同页两张图各写各的 clipPath，id 不冲突', () => {
    const build = () => {
      const app = new App({ width: 300, height: 200, renderer: 'svg' });
      const chart = chartPlugin<Row>({
        data: rows(4),
        key: (row) => row.m,
        channels: {
          x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, 100] }) },
          y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [100, 0] }) },
        },
        coord: cartesian(PLOT),
      });
      app.use(chart);
      app.render();
      const svg = (app.getLayer(CHART_LAYERS.marks) as Layer).renderer.el as unknown as SVGSVGElement;
      const ids = [...svg.querySelectorAll('defs clipPath')].map((el) => el.getAttribute('id'));
      expect(ids).toHaveLength(1);
      expect(ids[0]).toBeTruthy();
      expect(svg.querySelector('rect')?.getAttribute('clip-path')).toBe(`url(#${ids[0]})`);
      return { chart, ids };
    };

    const a = build();
    const b = build();
    expect(a.chart.plotClip?.id).not.toBe(b.chart.plotClip?.id);
    // 每张图自己一份；两份 id 不能在文档里撞（撞上时 url(#id) 会解析到第一个）
    expect(a.ids[0]).not.toBe(b.ids[0]);
  });
});
