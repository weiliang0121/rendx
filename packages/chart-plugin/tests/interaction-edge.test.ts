import { beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, brushSelection, cartesian, chartPlugin, defaultTooltipLines, domainKeys, domainRange, linearScale, logScale, logicalHit, polar, polarRadiusRange, CHART_LAYERS } from '../src/main';

import { installMockCanvas } from './helpers/canvas';

import type { BrushAxes, ChartHit, ChartPluginOptions, HitQuery } from '../src/main';
import type { Layer, LineShape, Node, RectShape } from '@weiliang0121/rendx-engine';

beforeEach(() => {
  installMockCanvas();
});

// 只装一次：`chart.render()` 可能把绘制排到下一个 tick，逐用例还原会让它半路变回 undefined
vi.stubGlobal('Path2D', class Path2DStub {});

const PLOT = { x: 10, y: 10, width: 100, height: 100 };

interface Row {
  m: string;
  v: number;
}

const rows = (values: readonly number[]): Row[] => values.map((v, i) => ({ m: String.fromCharCode(65 + i), v }));

/**
 * 指针事件的最小形状：控制器只读 offsetX / offsetY，以及 pointerdown 时的 nativeEvent.button。
 * 走 scene.emit 而不是真的派发 DOM 事件，是为了让用例停在「控制器收到事件之后」这一层。
 */
const pointer = (offsetX: number, offsetY: number, button?: number) => ({ offsetX, offsetY, nativeEvent: button === undefined ? undefined : { button } });

function makeChart(data: readonly Row[], options: ChartPluginOptions<Row> = {}, mount = false) {
  const app = new App({ width: 200, height: 200 });
  // 容器要先挂上：控制器在 install 时听它的 pointerleave
  if (mount) app.mount(document.createElement('div'));
  const chart = chartPlugin<Row>({
    data,
    key: (row) => row.m,
    channels: {
      x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
      y: { field: 'v', baseline: 0, scale: (domain) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1])], range: [PLOT.height, 0] }) },
    },
    coord: cartesian(PLOT),
    ...options,
  });
  app.use(chart);
  return { app, chart };
}

const overlay = (app: App) => app.getLayer(CHART_LAYERS.overlay) as Layer;

/** plot 里第一个类别的中心（band 4 类、宽 100 → 中心 12.5） */
const FIRST_CENTER = PLOT.x + PLOT.width / 8;

describe('logicalHit 的其余驱动方式', () => {
  it('axis 为 y 时按 y 反解归属：类别竖排也整行算命中', () => {
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: { x: linearScale({ domain: [0, 100], range: [0, 100] }), y: bandScale({ domain: ['a', 'b', 'c'], range: [0, 100] }) },
      axis: 'y',
      rows: ['a', 'b', 'c'].map((m, i) => ({ key: m, index: i, values: { x: 50, y: m } })),
    };

    // 三行各占 33.3，第二条（中心 50）命中 b；横向位置与归属无关
    expect(logicalHit(query, PLOT.x + 5, PLOT.y + 50)?.rows.map((row) => row.key)).toEqual(['b']);
  });

  it('极坐标缺了另一轴标度时不检查半径：没有可比对的区间', () => {
    const query: HitQuery = {
      coord: polar({ plot: PLOT }),
      // 只给角度轴：半径无从判断，于是不做「圆外不命中」那层过滤
      scales: { x: linearScale({ domain: [0, Math.PI * 2], range: [0, Math.PI * 2] }) },
      rows: [{ key: 'only', index: 0, values: { x: Math.PI } }],
    };

    // 半径远超外圈，但这一层判定被跳过
    expect(logicalHit(query, PLOT.x + 500, PLOT.y + 50)?.rows[0].key).toBe('only');
  });

  it('极坐标：半径落在 y 标度的 range 之外不命中（环孔与矩形四角都没有墨）', () => {
    const query: HitQuery = {
      coord: polar({ plot: PLOT }),
      scales: {
        x: linearScale({ domain: [0, Math.PI * 2], range: [0, Math.PI * 2] }),
        y: linearScale({ domain: [0, 1], range: polarRadiusRange({ plot: PLOT, innerRadius: 20 }) }),
      },
      rows: [{ key: 'ring', index: 0, values: { x: Math.PI } }],
    };
    const cx = PLOT.x + PLOT.width / 2;
    const cy = PLOT.y + PLOT.height / 2;

    // 半径 5px 落在环孔里
    expect(logicalHit(query, cx - 5, cy)).toBeNull();
    // 半径 25px 在环上
    expect(logicalHit(query, cx - 25, cy)?.rows[0].key).toBe('ring');
  });

  it('缺一个轴的标度时仍然能命中：反解出来的那个通道是 undefined', () => {
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: { x: bandScale({ domain: ['a', 'b'], range: [0, 100] }) },
      rows: [
        { key: 'a', index: 0, values: { x: 'a' } },
        { key: 'b', index: 1, values: { x: 'b' } },
      ],
    };

    const hit = logicalHit(query, PLOT.x + 25, PLOT.y + 50);
    expect(hit?.rows[0].key).toBe('a');
    expect(hit?.x).toBe('a');
    expect(hit?.y).toBeUndefined();
  });

  it('区段语义里某一行的两端缺值：跳过它，继续看下一行', () => {
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: {
        x: linearScale({ domain: [0, 100], range: [0, 100] }),
        y: linearScale({ domain: [0, 100], range: [100, 0] }),
      },
      // 第一行 x0 缺失（null）→ project 给 undefined，不能当成 0
      rows: [
        { key: 'broken', index: 0, values: { x0: null, x: 40 } },
        { key: 'ok', index: 1, values: { x0: 40, x: 80 } },
      ],
    };

    expect(logicalHit(query, PLOT.x + 60, PLOT.y + 50)?.rows[0].key).toBe('ok');
    // 缺失那一行占的 0..40 不再命中任何人：判不出来就不猜
    expect(logicalHit(query, PLOT.x + 10, PLOT.y + 50)).toBeNull();
  });

  it('连续轴上每一行都缺值：没有一个候选，返回 null', () => {
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: {
        x: linearScale({ domain: [0, 100], range: [0, 100] }),
        y: linearScale({ domain: [0, 100], range: [100, 0] }),
      },
      rows: [
        { key: 'a', index: 0, values: { x: null } },
        { key: 'b', index: 1, values: { x: '' } },
      ],
    };

    expect(logicalHit(query, PLOT.x + 50, PLOT.y + 50)).toBeNull();
  });

  it('类别轴上没有任何一行属于这个类别时返回 null', () => {
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: { x: bandScale({ domain: ['a', 'b'], range: [0, 100] }), y: linearScale({ domain: [0, 100], range: [100, 0] }) },
      rows: [{ key: 'z', index: 0, values: { x: 'Z', y: 10 } }],
    };

    expect(logicalHit(query, PLOT.x + 12.5, PLOT.y + 50)).toBeNull();
  });
});

describe('brushSelection 的方向与反解', () => {
  const queryOf = (values: readonly number[]): HitQuery => {
    const x = bandScale({ domain: values.map((_, i) => String.fromCharCode(65 + i)), range: [0, 100] });
    const y = linearScale({ domain: [0, 100], range: [100, 0] });
    return {
      coord: cartesian(PLOT),
      scales: { x, y },
      rows: values.map((v, i) => ({ key: String.fromCharCode(65 + i), index: i, values: { x: String.fromCharCode(65 + i), y: v } })),
    };
  };
  const box = { x: PLOT.x, y: PLOT.y, width: PLOT.width, height: PLOT.height };
  // 三种方向都走一遍；用一个显式类型别名让 'xy' 不被推断成 string
  const axesOf = (axes: BrushAxes): BrushAxes => axes;

  it('axes 为 y 时只看 y：x 区间是 null，横向位置不影响归属', () => {
    const query = queryOf([10, 50, 90]);
    // 三条各占纵向 33.3：从顶 30 到底 70 覆盖到中间那条
    const selection = brushSelection(query, { ...box, width: 5, height: 60 }, axesOf('y'), null);

    // 从顶 60px 对应 y 值 40..100：50 与 90 都在里面，10 贴在最下面（90px）
    expect(selection.keys).toEqual(['B', 'C']);
    expect(selection.x).toBeNull();
    // y 标度按 [100,0] 走，区间要按数值排好：40..100
    expect(selection.y).toEqual([40, 100]);
  });

  it('axes 为 xy 时两个方向都要在框里', () => {
    const query = queryOf([10, 50, 90]);
    const selection = brushSelection(query, box, axesOf('xy'), null);

    expect(selection.keys).toEqual(['A', 'B', 'C']);
    // x 是类别标度：`invert` 给的是 key，两个 key 之间没有「区间」
    expect(selection.x).toBeNull();
    expect(selection.y).not.toBeNull();
  });

  it('缺位置的行（缺值）永远选不中：它本来就没画出来', () => {
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: {
        x: bandScale({ domain: ['a', 'b'], range: [0, 100] }),
        y: linearScale({ domain: [0, 100], range: [100, 0] }),
      },
      rows: [
        { key: 'a', index: 0, values: { x: 'a', y: null } },
        { key: 'b', index: 1, values: { x: 'b', y: 50 } },
      ],
    };

    expect(brushSelection(query, box, axesOf('xy'), null).keys).toEqual(['b']);
  });

  it('域退化成单点时反解出一个点，不是 null', () => {
    // 单点域：所有像素都反解成 5，区间是 [5, 5]——「只有一个值」比「没有区间」更贴事实
    const flat = linearScale({ domain: [5, 5], range: [100, 0] });
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: { x: flat, y: linearScale({ domain: [0, 100], range: [100, 0] }) },
      rows: [{ key: 'a', index: 0, values: { x: 5, y: 50 } }],
    };

    const selection = brushSelection(query, box, axesOf('x'), null);
    expect(selection.x).toEqual([5, 5]);
    // 单点域映射到中点 50，落在整条框里
    expect(selection.keys).toEqual(['a']);
  });

  it('反解不可用的标度：区间是 null，行也没有位置可选', () => {
    // 混号域让对数标度整支不可用：map 与 invert 都是 NaN
    const broken = logScale({ domain: [-10, 10], range: [0, 100] });
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: { x: broken, y: linearScale({ domain: [0, 100], range: [100, 0] }) },
      rows: [{ key: 'a', index: 0, values: { x: 5, y: 50 } }],
    };

    const selection = brushSelection(query, box, axesOf('x'), null);
    expect(selection.x).toBeNull();
    expect(selection.keys).toEqual([]);
  });

  it('反解出的上下界反了（递减域）时按数值排序返回', () => {
    const query: HitQuery = {
      coord: cartesian(PLOT),
      scales: {
        x: linearScale({ domain: [0, 100], range: [100, 0] }),
        y: linearScale({ domain: [0, 100], range: [100, 0] }),
      },
      rows: [],
    };

    // x 的 range 反了：左边界反解出 100、右边界反解出 0
    const selection = brushSelection(query, { ...box, width: 50 }, axesOf('x'), null);
    expect(selection.x).toEqual([50, 100]);
  });
});

describe('defaultTooltipLines', () => {
  const hitOf = (partial: Partial<ChartHit<Row>>): ChartHit<Row> => ({ px: 0, py: 0, snap: [0, 0], panel: null, axis: 'x', rows: [], values: {}, ...partial }) as ChartHit<Row>;

  it('axis 为 y 时值通道换成 x：水平柱状图的第一行读的是类别', () => {
    const lines = defaultTooltipLines(hitOf({ axis: 'y', rows: [{ key: 'a', values: { x: 'A', y: 12 } }], values: { bar: { x: 'A', y: 12 } } }));

    // 标题是驱动轴（y）上的值，子层那一行读的是另一条通道（x）
    expect(lines).toEqual(['12', 'bar A']);
  });

  it('没有命中行时退回反解出来的坐标值', () => {
    expect(defaultTooltipLines(hitOf({ x: 42, y: 7, values: {} }))).toEqual(['42']);
  });

  it('通道值为空（null / 空串）的子层不占一行', () => {
    const lines = defaultTooltipLines(hitOf({ rows: [{ key: 'a', values: { x: 'A' } }], values: { bar: { y: null }, line: { y: '' }, area: { y: 3 } } }));

    expect(lines).toEqual(['A', 'area 3']);
  });

  it('Date 值印成 ISO 日期，缺值印成空串', () => {
    const day = new Date(Date.UTC(2024, 2, 1));
    expect(defaultTooltipLines(hitOf({ rows: [{ key: 'a', values: { x: day } }], values: {} }))).toEqual(['2024-03-01']);

    // 命中行存在但该轴的值是 undefined：标题不写成 "undefined"
    expect(defaultTooltipLines(hitOf({ rows: [{ key: 'a', values: {} }], values: {} }))).toEqual(['']);
  });
});

describe('指针事件驱动（bind 之后的真实路径）', () => {
  it('只响应发起刷选的指针，抢占后不会提交被取消的刷选', () => {
    const onSelect = vi.fn();
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { brush: { onSelect } });
    const send = (type: string, pointerId: number, offsetX: number) => app.scene.emit(type, { offsetX, offsetY: 50, nativeEvent: new PointerEvent(type, { pointerId }) });
    send('pointerdown', 1, FIRST_CENTER);
    send('pointermove', 2, 75);
    expect(chart.brushNode).toBeNull();
    send('pointermove', 1, 75);
    window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 2 }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2 }));
    expect(chart.brushNode).not.toBeNull();
    app.interaction.register('higher', { priority: 30 });
    expect(app.interaction.acquire('pointer-exclusive', 'higher')).toBe(true);
    expect(chart.brushNode).toBeNull();
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(app.interaction.getOwner('pointer-exclusive')).toBe('higher');
    app.dispose();
  });

  it('pointermove 在 plot 里弹出提示，移到 plot 外收起', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { tooltip: { width: 120, lineHeight: 16, crosshair: { stroke: '#999' } } });

    app.scene.emit('pointermove', pointer(FIRST_CENTER, PLOT.y + 60));
    expect(chart.hover?.rows[0].key).toBe('A');
    const tip = chart.tooltipNodes[0] as Node;
    expect(tip.display).toBe(true);

    // 轴带里（plot 之外）不弹提示
    app.scene.emit('pointermove', pointer(PLOT.x + 5, 2));
    expect(chart.hover).toBeNull();
    expect(tip.display).toBe(false);
  });

  it('还没建过提示节点时移出 plot：不建节点、也不请求重画', () => {
    const { app, chart } = makeChart(rows([10, 20]), { tooltip: { width: 120, lineHeight: 16 } });
    const kick = vi.spyOn(app, 'requestRender');

    app.scene.emit('pointermove', pointer(PLOT.x + 5, 2));
    expect(chart.tooltipNodes).toHaveLength(0);
    expect(kick).not.toHaveBeenCalled();
  });

  it.each(['pointercancel', 'blur', 'restore', 'clear', 'clearBrush'])('%s 中断刷选，释放指针且后续松手不提交', (reason) => {
    const onSelect = vi.fn();
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { brush: { onSelect } });
    const snapshot = app.toJSON();
    chart.startBrush(FIRST_CENTER, 50);
    chart.brushTo(75, 50);
    expect(chart.brushNode).not.toBeNull();
    expect(app.interaction.getOwner('pointer-exclusive')).toBe('chart');
    if (reason === 'restore') app.restoreFromJSON(snapshot);
    else if (reason === 'clear') app.clear();
    else if (reason === 'clearBrush') chart.clearBrush();
    else window.dispatchEvent(new Event(reason));
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(chart.brushNode).toBeNull();
    window.dispatchEvent(new Event('pointerup'));
    expect(chart.brushSelection).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
    expect(chart.startBrush(FIRST_CENTER, 50)).toBe(true);
    chart.brushTo(75, 50);
    chart.endBrush();
    expect(onSelect).toHaveBeenCalledTimes(1);
    app.dispose();
  });

  it('取消第二次刷选后恢复上次确认的框与结果', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { brush: {} });
    chart.startBrush(FIRST_CENTER, 50);
    chart.brushTo(60, 50);
    const selected = chart.endBrush();
    chart.startBrush(60, 50);
    chart.brushTo(90, 50);
    window.dispatchEvent(new Event('pointercancel'));
    expect(chart.brushSelection).toBe(selected);
    expect(chart.brushNode?.shape).toMatchObject(selected!.box);
    app.dispose();
  });

  it('容器的 pointerleave 收起提示，window 的 pointerup 结束刷选', () => {
    const { app, chart } = makeChart(rows([10, 20]), { tooltip: { width: 120, lineHeight: 16 }, brush: {} }, true);

    app.scene.emit('pointermove', pointer(FIRST_CENTER, PLOT.y + 60));
    expect(chart.hover).not.toBeNull();

    // 指针离开画布时不会再收到 pointermove，提示不能留在上面
    app.container?.dispatchEvent(new Event('pointerleave'));
    expect(chart.hover).toBeNull();

    expect(chart.startBrush(FIRST_CENTER, PLOT.y + 60)).toBe(true);
    // 顺着拖到画布外再松手：pointerup 绑在 window 上
    window.dispatchEvent(new Event('pointerup'));
    expect(chart.brushNode).toBeNull();
  });

  it('非主键按下不开始刷选；已经在刷选中时再按下不会重开', () => {
    const { app, chart } = makeChart(rows([10, 20]), { brush: {} });

    app.scene.emit('pointerdown', pointer(FIRST_CENTER, PLOT.y + 60, 2));
    expect(chart.brushNode).toBeNull();

    expect(chart.startBrush(FIRST_CENTER, PLOT.y + 60)).toBe(true);
    // 主键按下（button 0）走到 startBrush，但刷选已经在进行，直接拒绝
    app.scene.emit('pointerdown', pointer(FIRST_CENTER, PLOT.y + 60, 0));
    expect(chart.startBrush(FIRST_CENTER, PLOT.y + 60)).toBe(false);
  });

  it('没开刷选时 pointerdown / pointerup 是空操作', () => {
    const { app, chart } = makeChart(rows([10, 20]), { tooltip: { width: 120, lineHeight: 16 } });

    app.scene.emit('pointerdown', pointer(FIRST_CENTER, PLOT.y + 60, 0));
    app.scene.emit('pointerup', pointer(FIRST_CENTER, PLOT.y + 60, 0));
    expect(chart.brushNode).toBeNull();
  });

  it('拖拽中 pointermove 画框；松手结算；框留到 clearBrush', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { brush: { axes: 'x' } });

    app.scene.emit('pointerdown', pointer(PLOT.x + 12, PLOT.y + 20, 0));
    app.scene.emit('pointermove', pointer(PLOT.x + 60, PLOT.y + 20));
    const brush = chart.brushNode as Node;
    expect(brush.display).toBe(true);
    const shape = brush.shape as RectShape;
    expect([shape.x, shape.width]).toEqual([PLOT.x + 12, 48]);

    // 松手绑在 window：顺着拖到画布外再松也要收尾
    window.dispatchEvent(new Event('pointerup'));
    expect(chart.brushSelection?.keys).toEqual(['A', 'B']);
    // 框留在画布上，直到 clearBrush
    expect(overlay(app).children.includes(brush)).toBe(true);
    chart.clearBrush();
    // 与提示框同一口径：框不摘层，只是隐藏；`brushNode` 回答“现在画着没有”
    expect(overlay(app).children.includes(brush)).toBe(true);
    expect(brush.display).toBe(false);
    expect(chart.brushNode).toBeNull();
    expect(chart.brushSelection).toBeNull();
  });

  it('刷选框是池：下一次刷选用同一个节点，样式每次取当前配置', () => {
    const spec = { brush: { axes: 'x' as const, fill: '#ff0000' } };
    const { chart } = makeChart(rows([10, 20, 30, 40]), spec);

    expect(chart.startBrush(PLOT.x + 12, PLOT.y + 20)).toBe(true);
    chart.brushTo(PLOT.x + 60, PLOT.y + 20);
    const box = chart.brushNode as Node;
    expect(box.attrs.values.fill).toBe('#ff0000');

    chart.endBrush();
    chart.clearBrush();
    // 改配置里的颜色再刷一次：同一个节点、新样式（池不缓存第一帧的样式）
    spec.brush.fill = '#00ff00';
    expect(chart.startBrush(PLOT.x + 12, PLOT.y + 20)).toBe(true);
    chart.brushTo(PLOT.x + 30, PLOT.y + 20);
    expect(chart.brushNode).toBe(box);
    expect(box.attrs.values.fill).toBe('#00ff00');
  });

  it('已有框时再拖一小段：框与结果都留着，不被未成立的手势抹掉', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), { brush: { axes: 'x', threshold: 10 } });

    expect(chart.startBrush(PLOT.x + 12, PLOT.y + 20)).toBe(true);
    chart.brushTo(PLOT.x + 60, PLOT.y + 20);
    const box = chart.brushNode as Node;
    chart.endBrush();
    const first = chart.brushSelection;
    expect(first?.keys).toEqual(['A', 'B']);

    // 第二次只拖 2px（阈值 10）：松手不成刷选，但没资格动上一次的框
    expect(chart.startBrush(PLOT.x + 80, PLOT.y + 20)).toBe(true);
    chart.brushTo(PLOT.x + 82, PLOT.y + 20);
    expect(chart.brushNode).toBe(box);
    expect(box.display).toBe(true);
    expect(chart.endBrush()).toBeNull();
    expect(chart.brushSelection).toBe(first);
    expect(box.display).toBe(true);
    expect(overlay(app).children.includes(box)).toBe(true);
  });

  it('拖不到阈值不算刷选：上一次的结果保持不动', () => {
    const { chart } = makeChart(rows([10, 20, 30, 40]), { brush: { threshold: 10 } });

    expect(chart.startBrush(PLOT.x + 12, PLOT.y + 20)).toBe(true);
    chart.brushTo(PLOT.x + 14, PLOT.y + 20);
    expect(chart.endBrush()).toBeNull();
    expect(chart.brushSelection).toBeNull();
    // 判定没过阈值时不动框（本来就没框时也就没东西可画）
    expect(chart.brushNode).toBeNull();
  });

  it('axes 为 y 的刷选按纵向结算', () => {
    // 值域 [0, 90]、range [100, 0]：90 映射到 plot 顶部，45 映射到中间
    const { chart } = makeChart(rows([90, 45]), { brush: { axes: 'y' } });

    expect(chart.startBrush(FIRST_CENTER, PLOT.y + 30)).toBe(true);
    chart.brushTo(FIRST_CENTER, PLOT.y + 60);
    const selection = chart.endBrush();
    expect(selection?.x).toBeNull();
    // 纵向 20..50 只罩住中间那条（45 → 50px），顶部那条在框外
    expect(selection?.keys).toEqual(['B']);
  });

  it('plot 之外按下不开始刷选', () => {
    const { chart } = makeChart(rows([10, 20]), { brush: {} });

    expect(chart.startBrush(PLOT.x + 5, 2)).toBe(false);
  });

  it('指针通道被别人占着时不抢：drag / selection 优先', () => {
    const { app, chart } = makeChart(rows([10, 20]), { brush: {} });

    app.interaction.register('other', { channels: ['pointer-exclusive'], priority: 50 });
    expect(app.interaction.acquire('pointer-exclusive', 'other')).toBe(true);
    expect(chart.startBrush(FIRST_CENTER, PLOT.y + 60)).toBe(false);

    app.interaction.release('pointer-exclusive', 'other');
    expect(chart.startBrush(FIRST_CENTER, PLOT.y + 60)).toBe(true);
  });
});

describe('提示的节点复用与准线方向', () => {
  it('行数变少时多出来的文本节点被隐藏，不是留在原地', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), {
      tooltip: {
        width: 120,
        lineHeight: 16,
        // 第一列给三行文本，第二列只给一行
        format: (hit: ChartHit<Row>) => (hit.rows[0].key === 'A' ? ['a1', 'a2', 'a3'] : ['b1']),
      },
    });

    app.scene.emit('pointermove', pointer(FIRST_CENTER, PLOT.y + 60));
    const texts = chart.tooltipNodes.filter((node) => node.shapeType === 'text');
    expect(texts).toHaveLength(3);
    expect(texts.every((node) => node.display)).toBe(true);

    app.scene.emit('pointermove', pointer(PLOT.x + PLOT.width * 0.375, PLOT.y + 60));
    expect(texts.map((node) => node.display)).toEqual([true, false, false]);
  });

  it('axis 为 y 时准线是横线', () => {
    const { app, chart } = makeChart(rows([10, 20, 30, 40]), {
      tooltip: { width: 120, lineHeight: 16, crosshair: { stroke: '#999' }, hit: { axis: 'y' } },
      channels: {
        x: { field: 'm', scale: (domain) => bandScale({ domain: domainKeys(domain), range: [0, PLOT.width] }) },
        y: { field: 'v', scale: (domain) => linearScale({ domain: [0, Math.max(1, domainRange(domain)[1])], range: [PLOT.height, 0] }) },
      },
    });

    app.scene.emit('pointermove', pointer(FIRST_CENTER, PLOT.y + 60));
    const crosshair = chart.tooltipNodes.find((node) => node.shapeType === 'line') as Node;
    const shape = crosshair.shape as LineShape;

    // 横线：两个端点的 y 相同，x 铺满 plot
    expect(shape.y1).toBe(shape.y2);
    expect([shape.x1, shape.x2]).toEqual([PLOT.x, PLOT.x + PLOT.width]);
  });

  it('拆插件时提示与刷选框一起从 overlay 上摘掉', () => {
    const { app, chart } = makeChart(rows([10, 20]), { tooltip: { width: 120, lineHeight: 16 }, brush: {} });

    app.scene.emit('pointermove', pointer(FIRST_CENTER, PLOT.y + 60));
    expect(overlay(app).children.length).toBeGreaterThan(0);
    expect(chart.startBrush(FIRST_CENTER, PLOT.y + 60)).toBe(true);
    chart.brushTo(PLOT.x + 60, PLOT.y + 60);

    chart.dispose();
    expect(overlay(app).children).toHaveLength(0);
    expect(chart.tooltipNodes).toHaveLength(0);
    expect(chart.brushNode).toBeNull();
  });
});
