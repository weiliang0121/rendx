import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, cartesian, chartPlugin, CHART_LAYERS, linearScale } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { Layer, Node, RectShape } from '@weiliang0121/rendx-engine';
import type { GuideSpec } from '../src/main';

/**
 * 改了几何之后，包围盒与重绘都要跟上，而 chart 侧不再自己补 `node.setDirty()`。
 *
 * 这两件事在引擎里是分开的：`dirty` 决定层要不要重排渲染队列，`shape.needUpdate`
 * 决定路径与包围盒要不要重算。`RectShape.from()` 会置 `needUpdate`，`Node.sign()`
 * 又把它算进层的 `sign()`，所以「改了形状就有重绘」不需要 mark / guide 再补一次。
 *
 * 用例留在这里是因为踩过：只调 `node.setDirty(true)`（不经过 `from()` 的标脏）时，
 * 画面会重画，但 `boundingBox` 停在第一组参数——裁剪、`getWorldBBox()`、渐变区域
 * 读的都是它，而图上看起来一切正常。
 */

beforeEach(() => {
  installMockCanvas();
  // 用例真的走一遍 draw：画路径要 Path2D，happy-dom 没有
  vi.stubGlobal('Path2D', class Path2DStub {});
});

type Row = { month: string; value: number };

const ROWS: Row[] = [
  { month: '一月', value: 10 },
  { month: '二月', value: 40 },
  { month: '三月', value: 70 },
];

const PLOT = { x: 20, y: 10, width: 300, height: 100 };

/** 图例位置由调用方给定，所以同一个节点可以在两次 render 之间换个地方 */
const legend = (x: number): GuideSpec => ({
  type: 'legend',
  x,
  y: 130,
  itemWidth: 120,
  itemHeight: 18,
  items: ROWS.map((row) => ({ label: row.month, color: '#7b7b7b' })),
});

function setup(legendX = 250) {
  const app = new App({ width: 400, height: 200 });
  const chart = chartPlugin({
    data: ROWS,
    key: (row) => row.month,
    encoding: { x: 'month', y: 'value' },
    scales: {
      x: bandScale({ domain: ROWS.map((row) => row.month), range: [0, PLOT.width] }),
      y: linearScale({ domain: [0, 100], range: [PLOT.height, 0] }),
    },
    coord: cartesian(PLOT),
    guides: [legend(legendX)],
  });
  app.use(chart);
  return {
    app,
    chart,
    guides: app.getLayer(CHART_LAYERS.guides) as Layer,
    marks: app.getLayer(CHART_LAYERS.marks) as Layer,
  };
}

const byName = (layer: Layer, id: string): Node => {
  const node = layer.getQueue().find((item) => item.name === id);
  if (!node)
    throw new Error(
      `missing node ${id}: [${layer
        .getQueue()
        .map((item) => item.name)
        .join(', ')}]`,
    );
  return node;
};

const rectOf = (node: Node) => node.shape as RectShape;

describe('chart / 改了就要重算，不必自己补脏', () => {
  it('图例换位置：形状、包围盒、重绘三者一起走', () => {
    const { app, chart, guides } = setup(250);
    app.render();

    const swatch = byName(guides, 'legend:item:0:swatch');
    expect({ x: rectOf(swatch).x, bbox: rectOf(swatch).boundingBox.x }).toEqual({ x: 250, bbox: 250 });

    const draw = vi.spyOn(guides.renderer, 'draw');
    chart.setGuides([legend(50)]).render();
    app.render();

    expect(draw).toHaveBeenCalled();
    expect({ x: rectOf(swatch).x, bbox: rectOf(swatch).boundingBox.x }).toEqual({ x: 50, bbox: 50 });

    // 没有改动的那一帧不该重绘：不是「每帧都脏」换来的正确
    draw.mockClear();
    app.render();
    expect(draw).not.toHaveBeenCalled();
  });

  it('柱子改值：包围盒跟着高度走，marks 层被重绘', () => {
    const { app, chart, marks } = setup();
    app.render();

    const bar = chart.nodes.get('一月') as Node;
    expect(rectOf(bar).boundingBox.height).toBeCloseTo(10, 10);

    const draw = vi.spyOn(marks.renderer, 'draw');
    chart.setData([{ month: '一月', value: 90 }, ...ROWS.slice(1)]).render();
    app.render();

    expect(draw).toHaveBeenCalled();
    expect(rectOf(bar).height).toBeCloseTo(90, 10);
    expect(rectOf(bar).boundingBox.height).toBeCloseTo(90, 10);
    expect(marks.getQueue().length).toBe(3);
  });

  it('包围盒与形状参数始终同一份：换数据后逐节点核对', () => {
    const { app, chart, marks } = setup();

    for (const value of [90, 5, 60]) {
      chart.setData([{ month: '一月', value }, ...ROWS.slice(1)]).render();
      app.render();

      for (const node of marks.getQueue() as Node[]) {
        const rect = rectOf(node);
        expect(rect.boundingBox.x).toBeCloseTo(rect.x, 10);
        expect(rect.boundingBox.y).toBeCloseTo(rect.y, 10);
        expect(rect.boundingBox.width).toBeCloseTo(rect.width, 10);
        expect(rect.boundingBox.height).toBeCloseTo(rect.height, 10);
      }
    }
  });
});
