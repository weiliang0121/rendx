import { describe, expect, it } from 'vitest';

import { App, Node } from '@weiliang0121/rendx-engine';

import { DEFAULT_MARK_COLOR, bandScale, cartesian, chartPlugin, domainKeys, domainRange, linearScale } from '../src/main';
import { collectBoth, diffBackends } from './helpers/backends';

import type { CircleShape, Layer, LineShape, PathShape, RectShape, TextShape } from '@weiliang0121/rendx-engine';
import type { BackendNode } from './helpers/backends';

/**
 * 双后端一致性回归。
 *
 * canvas 与 SVG 是两套独立的翻译代码：canvas 在 `attributes.ts` 里按白名单读键
 * （`strokeWidth` → `ctx.lineWidth`），SVG 把每个键 kebab 化后 `setAttribute`。
 * 于是同一个错法会以两种「静默」出现——canvas 画默认值、SVG 留一个没人认识的属性。
 * `lineWidth` 就这么活了很久：折线、轴线、箱线图的线宽一直是 1，两边的图看着都「正常」。
 *
 * 这一组把同一份场景喂给两边（`tests/helpers/backends.ts` 把两边归一成同样的节点表），
 * 逐节点比几何、矩阵、fill / stroke / strokeWidth / alpha / 字体 / 裁剪，
 * 再用一张 SVG 属性白名单挡住「写了个不存在的属性」。
 *
 * 这里比的是「两边收到的指令」；「两边画出来的像素」由 `pixel/` 下的真实浏览器用例把关。
 */

const EPS = 1e-9;

interface Row {
  m: string;
  v: number;
}

const rows = (values: readonly number[]): Row[] => values.map((v, i) => ({ m: `k${String.fromCharCode(65 + i)}`, v }));

/* ── 场景一：五种形状各来一个，属性给全 ── */

const SHAPES = (app: App) => {
  const layer = app.getLayer('default') as Layer;
  const rect = Node.create('rect', { fill: '#5b8ff9', stroke: '#1d39c4', strokeWidth: 3 });
  (rect.shape as RectShape).from(10, 12, 60, 30);
  const circle = Node.create('circle', { fill: '#f6bd16', stroke: '#d48806', strokeWidth: 2 });
  (circle.shape as CircleShape).from(120, 40, 18);
  const line = Node.create('line', { stroke: '#d9480f', strokeWidth: 4, strokeDasharray: '6,3' });
  (line.shape as LineShape).from(20, 90, 150, 90);
  const path = Node.create('path', { fill: 'none', stroke: '#2f9e44', strokeWidth: 2 });
  (path.shape as PathShape).from('M20 120 L60 140 L100 118');
  const text = Node.create('text', { fill: '#1f2937', fontSize: 13, fontFamily: 'monospace', textAnchor: 'middle', dominantBaseline: 'hanging' });
  const textShape = text.shape as TextShape;
  textShape.text = 'rendx';
  textShape.x = 150;
  textShape.y = 140;
  for (const node of [rect, circle, line, path, text]) layer.add(node);
};

/* ── 场景二：真实图表（柱 + 线子层 + 轴 + 网格 + plot 裁剪） ── */

const PLOT = { x: 40, y: 16, width: 120, height: 120 };

function chartScene(options: { fade?: boolean } = {}) {
  const data = rows([30, 60, 45, 80]);
  return (app: App) => {
    const chart = chartPlugin<Row>({
      data,
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width], paddingInner: 0.2 }) },
        y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, domainRange(domain)[1]], range: [PLOT.height, 0] }) },
      },
      coord: cartesian(PLOT),
      children: [
        { type: 'bar', id: 'bar' },
        { type: 'line', id: 'line' },
      ],
      guides: [
        { type: 'grid', axis: 'y', tick: { count: 3 } },
        { type: 'axis', axis: 'y', size: 34, tick: { count: 3 } },
        { type: 'axis', axis: 'x', size: 24, tick: { count: 4 } },
      ],
      // 进场的透明度走 `opacity` 属性；数据变化（update）插的是**值**不是透明度，
      // 所以要看两边的 alpha 得用 enter，不能拿 update 当例子
      ...(options.fade ? { transition: { enter: { duration: 200, easing: 'linear' } } } : {}),
    });
    app.use(chart);
    app.render();
    if (options.fade) {
      // 推到一半：这一刻每个节点的 opacity 都该是 0.5
      app.advance(0);
      app.advance(100);
    }
  };
}

/* ── 场景三：facet 六格（每格一套节点 + 一份多矩形裁剪） ── */

interface FacetRow {
  q: string;
  m: string;
  v: number;
}

const FACET: FacetRow[] = ['A', 'B', 'C'].flatMap((q) => [20, 40, 60].map((v, i) => ({ q, m: `k${String.fromCharCode(97 + i)}`, v })));

const facetScene = (app: App) => {
  const chart = chartPlugin<FacetRow>({
    data: FACET,
    key: (row) => `${row.q}/${row.m}`,
    channels: {
      x: { field: 'm', scale: (domain, plot) => bandScale({ domain: domainKeys(domain), range: [0, plot.width], paddingInner: 0.2 }) },
      y: { field: 'v', baseline: 0, scale: (domain, plot) => linearScale({ domain: [0, domainRange(domain)[1]], range: [plot.height, 0] }) },
    },
    coord: cartesian(PLOT),
    facet: { field: 'q', columns: 3, gap: { x: 12, y: 10 }, titleHeight: 14 },
  });
  app.use(chart);
  app.render();
};

describe('canvas / SVG 双后端一致性', () => {
  it('五种形状：几何、矩阵、填充描边、字体逐节点一致', () => {
    const { canvas, svg } = collectBoth(200, 180, SHAPES);

    expect(canvas).toHaveLength(5);
    expect(svg).toHaveLength(5);
    expect(diffBackends(canvas, svg)).toEqual([]);

    // 不是「两边都没画」这种空洞的一致：五种形状都在，且属性真的到了两边
    expect(canvas.map((node) => node.kind)).toEqual(['rect', 'circle', 'line', 'path', 'text']);
    expect(canvas[0].fill).toBe('#5b8ff9');
    expect(canvas[0].strokeWidth).toBe(3);
    expect(canvas[2].strokeWidth).toBe(4);
    expect(canvas[4].fontSize).toBe(13);
    expect(canvas[4].align).toBe('middle');
    expect(canvas[4].baseline).toBe('hanging');
  });

  it('真实图表：柱、线、轴、网格、plot 裁剪逐节点一致', () => {
    const { canvas, svg } = collectBoth(200, 180, chartScene());

    // 4 根柱 + 1 条线 + 3 条网格 + 轴（轴线 / 刻度线 / 标签 / 标题）
    expect(canvas.length).toBeGreaterThan(12);
    expect(svg).toHaveLength(canvas.length);
    expect(diffBackends(canvas, svg)).toEqual([]);

    // 裁剪：柱子与线都落在 plot 里，轴与网格不进裁剪
    const marks = canvas.filter((node) => node.clip !== undefined);
    expect(marks.length).toBe(5);
    expect(canvas.filter((node) => node.kind === 'rect' && node.fill === DEFAULT_MARK_COLOR)).toHaveLength(4);
    expect(canvas.filter((node) => node.stroke !== null && node.kind === 'path')).toHaveLength(1);
  });

  it('进场过渡中间帧：两边的透明度一起走，不是一边先到位', () => {
    const { canvas, svg } = collectBoth(200, 180, chartScene({ fade: true }));

    const half = (nodes: BackendNode[]) => nodes.filter((node) => Math.abs(node.alpha - 0.5) < EPS).length;
    // 这一帧全部节点都在半途：柱子、线、网格、轴的刻度与标签都用同一份 transition（guide 层不另写一套）
    expect(canvas.length).toBeGreaterThan(12);
    expect(half(canvas)).toBe(canvas.length);
    expect(half(svg)).toBe(svg.length);
    expect(diffBackends(canvas, svg)).toEqual([]);
  });

  it('facet 三格：节点数与每格裁剪都一致', () => {
    const { canvas, svg } = collectBoth(200, 180, facetScene);

    expect(canvas.filter((node) => node.fill === DEFAULT_MARK_COLOR)).toHaveLength(9);
    expect(diffBackends(canvas, svg)).toEqual([]);
    // 三格共用一份「多矩形」裁剪（一条 path、三个子路径），guide 不进裁剪所以是 undefined
    const clips = new Set(canvas.map((node) => node.clip).filter((clip) => clip !== undefined));
    expect(clips.size).toBe(1);
    expect([...clips][0].split('M').length - 1).toBe(3);
  });

  it('SVG 只写标准属性名：白名单之外的键一律算错', () => {
    // 这条是给 `lineWidth` 那类错法准备的：canvas 白名单里没有它 → 静默画默认值，
    // SVG 会写成 `line-width`（不存在的属性）→ 浏览器也静默忽略。两边都不报错，
    // 只有把属性名拿去对标准才知道写错了。
    const allowed = new Set([
      // 几何
      'x',
      'y',
      'width',
      'height',
      'x1',
      'y1',
      'x2',
      'y2',
      'cx',
      'cy',
      'r',
      'rx',
      'ry',
      'd',
      'points',
      'pathLength',
      // 填充与描边
      'fill',
      'fill-opacity',
      'fill-rule',
      'stroke',
      'stroke-width',
      'stroke-opacity',
      'stroke-linecap',
      'stroke-linejoin',
      'stroke-miterlimit',
      'stroke-dasharray',
      'stroke-dashoffset',
      'paint-order',
      // 合成
      'opacity',
      'clip-path',
      'clip-rule',
      'mask',
      'mix-blend-mode',
      'visibility',
      'display',
      'isolation',
      // 文字
      'font-family',
      'font-size',
      'font-style',
      'font-weight',
      'font-variant',
      'text-anchor',
      'dominant-baseline',
      'alignment-baseline',
      'baseline-shift',
      'letter-spacing',
      'word-spacing',
      'text-decoration',
      'text-rendering',
      'dx',
      'dy',
      'rotate',
      'textLength',
      'lengthAdjust',
      // 引用与结构
      'id',
      'class',
      'href',
      'xlink:href',
      'style',
      'transform',
      'viewBox',
      'preserveAspectRatio',
      'pointer-events',
      'vector-effect',
      'shape-rendering',
      // 渐变与裁剪定义
      'offset',
      'stop-color',
      'stop-opacity',
      'gradientUnits',
      'gradientTransform',
      'spreadMethod',
      'clipPathUnits',
      'maskUnits',
    ]);

    const seen = new Set<string>();
    for (const build of [SHAPES, chartScene(), facetScene]) {
      const { roots } = collectBoth(200, 180, build);
      for (const root of roots) {
        for (const el of [...root.querySelectorAll('*')]) {
          for (const attr of [...el.attributes]) seen.add(attr.name);
        }
      }
    }

    expect(seen.size).toBeGreaterThan(8);
    expect([...seen].filter((name) => !allowed.has(name))).toEqual([]);
    // 顺序无关，但把「确实写到了这些属性」钉一下，免得某天全空也照样通过
    for (const name of ['fill', 'stroke', 'stroke-width', 'font-size', 'text-anchor', 'clip-path']) {
      expect(seen.has(name)).toBe(true);
    }
  });

  it('比对本身能发现差异：改一处就该报一处', () => {
    // 自检：不然「diff 恒为空」也能让上面几条全绿
    const { canvas, svg } = collectBoth(200, 180, SHAPES);

    const colorOff = [{ ...canvas[0], fill: '#000000' }, ...canvas.slice(1)];
    expect(diffBackends(colorOff, svg)).toEqual(['#0(rect/rect) fill：canvas #000000 ≠ svg #5b8ff9']);

    const shifted = [{ ...canvas[0], geometry: { ...canvas[0].geometry, x: 12 } }, ...canvas.slice(1)];
    expect(diffBackends(shifted, svg)).toContainEqual(expect.stringContaining('几何 x: canvas 12 ≠ svg 10'));

    const thinner = [{ ...canvas[0], strokeWidth: 1 }, ...canvas.slice(1)];
    expect(diffBackends(thinner, svg)).toContainEqual(expect.stringContaining('strokeWidth：canvas 1 ≠ svg 3'));

    const missing = canvas.slice(0, 4);
    expect(diffBackends(missing, svg)).toContainEqual(expect.stringContaining('节点数不同：canvas 4 ≠ svg 5'));
  });
});
