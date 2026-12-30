import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, Node, TextShape } from '@weiliang0121/rendx-engine';
import type { GuideSpec } from '../src/main';

/**
 * guide 渲染器管的是「清单 ↔ 层上的节点」这一层关系，不是求值（求值在 `buildGuides`，
 * 已有纯函数用例）。所以这里断言的是：属性有没有真的写到节点上、换个样式会不会
 * **复用同一个节点**、换层会不会重建、退场是不是淡完才摘。
 *
 * 这几条以前没有：属性和几何走的是同一段代码，只测几何时把 `attrs.from` 整行删掉
 * 也全绿（注入验证时发现的）。属性丢了不会报错，只是轴变成默认黑色——比几何错更难发现。
 */

const PLOT = { x: 20, y: 10, width: 300, height: 100 };
const MONTHS = ['一月', '二月'];
const ROWS = [
  { month: '一月', value: 10 },
  { month: '二月', value: 40 },
];

/** 一条最简的自定义 guide：属性、层、几何都由用例给 */
const probe = (attrs: Record<string, unknown>, layer: 'guides' | 'labels' = 'guides'): GuideSpec => ({
  type: 'custom',
  id: 'probe',
  build: () => [{ id: 'x', layer, attrs, geometry: { kind: 'text', text: 'hi', x: 5, y: 6 } }],
});

function setup(guides: readonly GuideSpec[]) {
  const app = new App({ width: 400, height: 200 });
  const chart = chartPlugin({
    data: ROWS,
    key: (row) => row.month,
    encoding: { x: 'month', y: 'value' },
    scales: {
      x: bandScale({ domain: MONTHS, range: [0, PLOT.width] }),
      y: linearScale({ domain: [0, 100], range: [PLOT.height, 0] }),
    },
    coord: cartesian(PLOT),
    guides,
    transition: { enter: { duration: 100 }, exit: { duration: 100 } },
  });
  app.use(chart);
  app.render();
  return {
    app,
    chart,
    marks: app.getLayer(CHART_LAYERS.marks) as Layer,
    guides: app.getLayer(CHART_LAYERS.guides) as Layer,
    labels: app.getLayer(CHART_LAYERS.labels) as Layer,
  };
}

const textOf = (node: Node) => node.shape as TextShape;

beforeEach(() => {
  installMockCanvas();
  // 用例真的走一遍 draw：画路径要 Path2D，happy-dom 没有
  vi.stubGlobal('Path2D', class Path2DStub {});
});

describe('chart / guide 渲染器', () => {
  it('属性与几何都写到节点上', () => {
    const { chart } = setup([probe({ fill: '#123456', fontSize: 13 })]);
    const node = chart.guideNodes.get('probe:x') as Node;

    expect({ fill: node.attrs.get('fill'), fontSize: node.attrs.get('fontSize') }).toEqual({ fill: '#123456', fontSize: 13 });
    expect({ text: textOf(node).text, x: textOf(node).x, y: textOf(node).y }).toEqual({ text: 'hi', x: 5, y: 6 });
  });

  it('淡入使用 guide 配置的透明度，样式更新后也保持输入对象原样', () => {
    const initial = { fill: '#123456', opacity: 0.6 };
    const updated = { fill: '#abcdef', opacity: 0.4 };
    const { app, chart } = setup([probe(initial)]);
    const node = chart.guideNodes.get('probe:x') as Node;

    app.advance(0);
    app.advance(50);
    expect(node.attrs.get('opacity')).toBeCloseTo(0.3);
    expect(initial.opacity).toBe(0.6);

    chart.setGuides([probe(updated)]).render();
    expect(chart.guideNodes.get('probe:x')).toBe(node);
    expect(node.attrs.get('opacity')).toBeCloseTo(0.3);
    app.advance(100);
    expect(node.attrs.get('opacity')).toBe(0.4);
    expect(updated.opacity).toBe(0.4);
  });

  it('同一个 id 只改样式：复用同一个节点，不重建', () => {
    const { chart, guides } = setup([probe({ fill: '#123456' })]);
    const before = chart.guideNodes.get('probe:x') as Node;

    chart.setGuides([probe({ fill: '#abcdef' })]).render();

    const after = chart.guideNodes.get('probe:x') as Node;
    expect(after).toBe(before);
    expect(after.attrs.get('fill')).toBe('#abcdef');
    // 层上也只有这一个节点：重建会留下旧的那个
    expect(guides.children).toHaveLength(1);
  });

  it('同一个 id 换到另一层：重建，旧节点不留在原层', () => {
    const { chart, guides, labels } = setup([probe({ fill: '#123456' })]);
    const before = chart.guideNodes.get('probe:x') as Node;

    chart.setGuides([probe({ fill: '#123456' }, 'labels')]).render();

    const after = chart.guideNodes.get('probe:x') as Node;
    expect(after).not.toBe(before);
    expect(after.parent).toBe(labels);
    expect(guides.children).toHaveLength(0);
  });

  it('退场：先淡出留在层上，淡完才摘', () => {
    const { app, chart, guides } = setup([probe({ fill: '#123456' })]);
    const node = chart.guideNodes.get('probe:x') as Node;

    chart.setGuides([]).render();
    app.advance(0);
    app.advance(50);

    // 这几帧里它还在层上，只是半透明
    expect(node.parent).toBe(guides);
    expect(node.attrs.get('opacity')).toBeLessThan(1);

    app.advance(200);

    expect(node.parent).toBe(null);
    expect(chart.guideNodes.size).toBe(0);
  });

  it('guide 的节点不在 marks 层：那一层只放数据节点', () => {
    const { chart, marks } = setup([probe({ fill: '#123456' })]);
    const node = chart.guideNodes.get('probe:x') as Node;

    expect(node.parent).not.toBe(marks);
    expect(marks.children.includes(node)).toBe(false);
    // marks 层里只有那两根柱子
    expect(marks.children).toHaveLength(2);
  });
});
