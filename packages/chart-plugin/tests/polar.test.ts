import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '@weiliang0121/rendx-engine';

import { bandScale, chartPlugin, createArcMark, createLineMark, linearScale, polar, polarRadiusRange } from '../src/main';
import { installMockCanvas } from './helpers/canvas';

import type { CurveShape, Node, PathShape } from '@weiliang0121/rendx-engine';
import type { ArcMarkOptions } from '../src/main';

beforeEach(() => {
  installMockCanvas();
  vi.stubGlobal('Path2D', class Path2DStub {});
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 200 × 200 的方块：圆心 (100, 100)、外半径 100，算起来是整数 */
const PLOT = { x: 0, y: 0, width: 200, height: 200 };
const TAU = Math.PI * 2;

/** 极坐标里第 n 个点的屏幕位置（角度按 polar 的约定：0 在正右、增大是逆时针） */
const at = (angle: number, radius: number): [number, number] => [100 + radius * Math.cos(angle), 100 - radius * Math.sin(angle)];

interface Slice {
  name: string;
  start: number;
  end: number;
  value: number;
}

/** 按给定跨度切饼：`start` / `end` 是累计的和，由调用方算好——框架不替谁求和 */
function slices(spans: readonly number[]): Slice[] {
  let acc = 0;
  return spans.map((span, index) => {
    const row = { name: String.fromCharCode(97 + index), start: acc, end: acc + span, value: span };
    acc += span;
    return row;
  });
}

function makePie(rows: readonly Slice[], innerRadius = 0, options: ArcMarkOptions = {}) {
  const app = new App({ width: 200, height: 200 });
  const chart = chartPlugin<Slice>({
    data: rows,
    key: (row) => row.name,
    channels: {
      // 累计起点单独一个通道：`baselineOf` 读的是行上的 `x0`，而值表只含声明过的通道
      x0: { field: 'start' },
      x: { field: 'end', scale: linearScale({ domain: [0, 1], range: [0, TAU] }) },
      // 半径是给定的像素区间：`radius: 'range'` 取的就是这两个端
      y: { field: () => 1, scale: linearScale({ domain: [0, 1], range: polarRadiusRange({ plot: PLOT, innerRadius }) }) },
    },
    coord: polar({ plot: PLOT }),
    children: [{ type: 'arc' }],
    marks: [createArcMark({ innerRadius, ...options })],
  });
  app.use(chart);
  chart.render();
  return { app, chart };
}

const nodeOf = (chart: { nodes: ReadonlyMap<unknown, Node> }, key: string): Node => {
  const node = chart.nodes.get(key);
  if (!node) throw new Error(`没有这个节点：${key}`);
  return node;
};

const pathOf = (chart: { nodes: ReadonlyMap<unknown, Node> }, key: string) => (nodeOf(chart, key).shape as PathShape).d;

describe('arc mark（扇形：饼 / 环 / 玫瑰）', () => {
  it('四等分：一片就是「外弧 → 圆心 → 闭合」，端点由 coord.map 给', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]));
    // 第一片 0 → π/2：正右 → 正上
    expect(pathOf(chart, 'a')).toBe('M200,100A100 100 0 0 0 100,0L100,100Z');
    // 第四片 3π/2 → 2π：正下 → 正右
    expect(pathOf(chart, 'd')).toBe('M100,200A100 100 0 0 0 200,100L100,100Z');
  });

  it('内半径 > 0 就是环：内弧反向绕回来，非零环绕留出孔', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 40);
    expect(pathOf(chart, 'a')).toBe('M200,100A100 100 0 0 0 100,0L100,60A40 40 0 0 1 140,100Z');
  });

  it('超过 180° 的那片要用 largeArc', () => {
    const { chart } = makePie(slices([0.75, 0.25]));
    // 0.75 圈 = 270°，终点在正下方（角度继续逆时针走：正右 → 正上 → 正左 → 正下）
    expect(pathOf(chart, 'a')).toBe('M200,100A100 100 0 1 0 100,200L100,100Z');
  });

  it('padAngle 是角度、两侧各内缩一半', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 0, { padAngle: 0.2 });
    const [x, y] = at(0.1, 100);
    const [x2, y2] = at(Math.PI / 2 - 0.1, 100);
    // 缝隙在角度空间里切：同一圈上的弧长内窄外宽，用像素给会让每片各缺一块
    expect(pathOf(chart, 'a')).toBe(`M${Math.round(x * 1000) / 1000},${Math.round(y * 1000) / 1000}A100 100 0 0 0 ${Math.round(x2 * 1000) / 1000},${Math.round(y2 * 1000) / 1000}L100,100Z`);
  });

  it('gap 在圆环内外沿保持相同的垂直偏移', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 40, { gap: 8, padAngle: 0.2 });
    expect(pathOf(chart, 'a')).toBe('M199.92,96A100 100 0 0 0 104,0.08L104,60.201A40 40 0 0 1 139.799,96Z');
    expect(pathOf(chart, 'd')).toContain('199.92,104L139.799,104');
  });

  it('像素缝与圆角可同时绘制，窄扇区会保留内弧', () => {
    const { chart } = makePie(slices([0.01, 0.99]), 40, { gap: 12, cornerRadius: 6 });
    const path = pathOf(chart, 'a');
    expect(nodeOf(chart, 'a').visible).toBe(true);
    expect(path).toMatch(/A40 40 0 0 1 /);
    expect(path).toMatch(/Z$/);
    expect(path).not.toMatch(/NaN|Infinity/);
  });

  it('整圆（只剩一片）拆成两个半圆：一条 A 命令画不出 360°', () => {
    const { chart } = makePie([{ name: 'a', start: 0, end: 1, value: 1 }]);
    expect(pathOf(chart, 'a')).toBe('M200,100A100 100 0 1 0 0,100A100 100 0 1 0 200,100Z');
  });

  it('半径也可以来自值（玫瑰图）：外半径由 y 标度映射', () => {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<Slice>({
      data: [{ name: 'a', start: 0, end: 0.25, value: 50 }],
      key: (row) => row.name,
      channels: {
        x0: { field: 'start' },
        x: { field: 'end', scale: linearScale({ domain: [0, 1], range: [0, TAU] }) },
        y: { field: 'value', scale: linearScale({ domain: [0, 100], range: [0, 100] }) },
      },
      coord: polar({ plot: PLOT }),
      children: [{ type: 'arc' }],
      marks: [createArcMark({ radius: 'value' })],
    });
    app.use(chart);
    chart.render();
    expect(pathOf(chart, 'a')).toBe('M150,100A50 50 0 0 0 100,50L100,100Z');
  });

  it('调色板按行的原始下标取，不是按绘制顺序', () => {
    const palette = ['#111111', '#222222'];
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 0, { palette });
    expect(['a', 'b', 'c', 'd'].map((key) => nodeOf(chart, key).attrs.get('fill'))).toEqual(['#111111', '#222222', '#111111', '#222222']);
  });

  it('缺值不画、缝隙比扇区还宽也不画——但节点身份还在', () => {
    const { chart } = makePie([{ name: 'a', start: 0, end: 0.1, value: 0.1 }], 0, { padAngle: 1 });
    // 跨度 0.1 圈 = 0.628 rad，两侧各让 0.5 rad 之后剩下的区间是负的：
    // 画出来会是一个反向的小扇形，比空着更误导
    expect(nodeOf(chart, 'a').visible).toBe(false);
    expect(chart.nodes.has('a')).toBe(true);
  });
});

describe('arc mark 的圆角', () => {
  // 切点是解出来的：圆角圆同时与弧、与径向直线相切，所以弧上让开 asin(r/(R-r))、
  // 直线上退到 (R-r)cos(同一角度) 处——两条边都没有被「近似掉一块」
  it('饼的四分之一：外弧两端各让开 Δ，圆心那个角是两条直线的夹角', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 0, { cornerRadius: 10 });
    expect(pathOf(chart, 'a')).toBe('M199.381,88.889A100 100 0 0 0 111.111,0.619A10 10 0 0 0 100,10.557L100,90A10 10 0 0 0 110,100L189.443,100A10 10 0 0 0 199.381,88.889Z');
  });

  it('环的四个角都圆：切点分别落在内外两条弧上', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 40, { cornerRadius: 10 });
    expect(pathOf(chart, 'a')).toBe('M199.381,88.889A100 100 0 0 0 111.111,0.619A10 10 0 0 0 100,10.557L100,51.01A10 10 0 0 0 108,60.808A40 40 0 0 1 139.192,92A10 10 0 0 0 148.99,100L189.443,100A10 10 0 0 0 199.381,88.889Z');
  });

  it('超过半圈的那片：圆心角的内角大于 180°，不能切，直接走到圆心', () => {
    // 切了会往扇区外面鼓——那是另一片的地方
    const { chart } = makePie(slices([0.75, 0.25]), 0, { cornerRadius: 10 });
    expect(pathOf(chart, 'a')).toBe('M199.381,88.889A100 100 0 1 0 88.889,199.381A10 10 0 0 0 100,189.443L100,100L189.443,100A10 10 0 0 0 199.381,88.889Z');
  });

  it('窄片放不下就收缩：留得住一个圆角，但比请求的小', () => {
    // 0.05 圈 = 0.157 rad，而 r=20 在 R=100 上要吃掉的角是 asin(20/80)=0.25 rad，
    // 比半个扇区还宽。缩到放得下为止，而不是画到邻片上去
    const { chart } = makePie(slices([0.025, 0.975]), 0, { cornerRadius: 20 });
    const path = pathOf(chart, 'a');
    const radii = [...path.matchAll(/A([\d.]+) [\d.]+ 0 /gu)].map((match) => Number(match[1]));
    expect(radii).toHaveLength(4);
    expect(radii[0]).toBe(100); // 外弧还是整条半径
    const fillets = radii.slice(1);
    for (const fillet of fillets) {
      expect(fillet).toBeGreaterThan(0);
      expect(fillet).toBeLessThan(20);
    }
    expect(new Set(fillets).size).toBe(1); // 四个角用同一个收缩后的半径
  });

  it('整圆没有角：给了圆角也还是两个半圆', () => {
    const { chart } = makePie([{ name: 'a', start: 0, end: 1, value: 1 }], 40, { cornerRadius: 30 });
    expect(pathOf(chart, 'a')).toBe('M200,100A100 100 0 1 0 0,100A100 100 0 1 0 200,100ZM140,100A40 40 0 1 1 60,100A40 40 0 1 1 140,100Z');
  });
});

describe('line closed（雷达 = 极坐标里的闭合折线）', () => {
  const CATS = ['a', 'b', 'c', 'd', 'e'];

  function makeRadar(values: readonly number[], closed = true) {
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ m: string; v: number }>({
      data: values.map((v, i) => ({ m: CATS[i], v })),
      key: (row) => row.m,
      channels: {
        // 角度轴是类别轴：range 铺满一圈，每个类别占一段
        x: { field: 'm', scale: () => bandScale({ domain: CATS, range: [0, TAU] }) },
        y: { field: 'v', scale: linearScale({ domain: [0, 100], range: [0, 100] }) },
      },
      coord: polar({ plot: PLOT }),
      children: [{ type: 'line' }],
      marks: [createLineMark({ closed, fill: 'none' })],
    });
    app.use(chart);
    chart.render();
    return { app, chart };
  }

  it('闭合后路径以 Z 收尾', () => {
    const { chart } = makeRadar([100, 60, 80, 40, 90]);
    // 没声明 `series` 通道时整张图算一个系列，key 是 `__all__`
    const shape = chart.seriesNodes.get('__all__')?.shape as CurveShape;
    expect(shape.closed).toBe(true);
    // `d` 是在 draw 时才拼的（这里的 canvas 是 mock，不会真的画），手动 build 一次看结果
    shape.build();
    expect(shape.d.trim().endsWith('Z')).toBe(true);
    // 五个顶点 → 四条边 + 一条回边（Z），回边不是第四/五个点
    expect(shape.segments[0]).toHaveLength(5);
  });

  it('不到三个点不闭合：两个点加一条回边只是在同一条线上描一遍', () => {
    const { chart } = makeRadar([100, 60], true);
    const shape = chart.seriesNodes.get('__all__')?.shape as CurveShape;
    expect(shape.closed).toBe(false);
    shape.build();
    expect(shape.d.trim().endsWith('Z')).toBe(false);
  });
});

describe('极坐标命中', () => {
  it('扇形按角度区段命中：指针落在中间也是这一片', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]));
    const [px, py] = at((3 * Math.PI) / 4, 70);
    expect(chart.hitTest(px, py)?.key).toBe('b');
  });

  it('窄片不能靠「最近端点」判：它离两边的端点都比离自己要远', () => {
    // a 占半圈、b 只占 36°、c 占剩下的一圈：b 的中间到 a 的端点比到 b 的右端点还近
    const { chart } = makePie(slices([0.5, 0.1, 0.4]));
    const [px, py] = at(1.1 * Math.PI, 70);
    expect(chart.hitTest(px, py)?.key).toBe('b');
  });

  it('环孔与圆形以外都不命中：那里没有墨', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 40);
    // 圆心附近：半径 5 < 内半径 40
    expect(chart.hitTest(100, 95)).toBeNull();
    // plot 的角：半径 134 > 外半径 100
    expect(chart.hitTest(5, 5)).toBeNull();
  });

  it('缝隙仍归被切出来的那一片：命中不看 mark 的 padAngle', () => {
    const { chart } = makePie(slices([0.25, 0.25, 0.25, 0.25]), 0, { padAngle: 0.2 });
    const [px, py] = at(0.05, 70);
    // 区段就是 [x0, x] 本身——缝隙是 mark 的渲染细节，命中那层不知道它存在。
    // 这条写成断言而不是“碰巧”：换一版把缝隙也算进去时，这里会先报
    expect(chart.hitTest(px, py)?.key).toBe('a');
  });

  it('雷达按角度最近的类别命中，圆外不命中', () => {
    const cats = ['a', 'b', 'c', 'd', 'e'];
    const app = new App({ width: 200, height: 200 });
    const chart = chartPlugin<{ m: string; v: number }>({
      data: cats.map((m, i) => ({ m, v: 40 + i * 10 })),
      key: (row) => row.m,
      channels: {
        x: { field: 'm', scale: bandScale({ domain: cats, range: [0, TAU], paddingInner: 0.2 }) },
        y: { field: 'v', scale: linearScale({ domain: [0, 100], range: [0, 100] }) },
      },
      coord: polar({ plot: PLOT }),
      children: [{ type: 'line' }],
      marks: [createLineMark({ closed: true })],
    });
    app.use(chart);
    chart.render();

    const center = chart.scales.x.map('c');
    const [px, py] = at(center, 50);
    expect(chart.hitTest(px, py)?.key).toBe('c');

    const [ox, oy] = at(center, 120);
    expect(chart.hitTest(ox, oy)).toBeNull();
  });
});
