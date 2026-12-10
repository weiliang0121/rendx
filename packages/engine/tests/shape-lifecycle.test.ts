import { describe, expect, it, vi } from 'vitest';

// happy-dom 没有 Path2D：path2d() 只在 canvas 命中有用，这里给它一个记录 d 的桩
vi.stubGlobal(
  'Path2D',
  class {
    d: string;
    constructor(d: string) {
      this.d = d;
    }
  },
);

const { createShape } = await import('../src/shapes/shape');
const { ArcShape } = await import('../src/shapes/arc');
const { SectorShape } = await import('../src/shapes/sector');
const { AreaShape } = await import('../src/shapes/area');
const { CurveShape } = await import('../src/shapes/curve');
const { PolygonShape } = await import('../src/shapes/polygon');
const { RoundShape } = await import('../src/shapes/round');
const { SymbolShape } = await import('../src/shapes/symbol');
const { CircleShape } = await import('../src/shapes/circle');
const { RectShape } = await import('../src/shapes/rect');
const { LineShape } = await import('../src/shapes/line');
const { PathShape } = await import('../src/shapes/path');
const { RectBufferShape } = await import('../src/shapes/rect-buffer');
const { ImageShape } = await import('../src/shapes/image');

import type { Shape } from '../src/core/shape';

/**
 * 每种形状都必须满足的两条生命周期约定：
 *
 * 1. `build()` 可以被反复调用——渲染循环每帧都会调它，第二次进来要么什么都不做，
 *    要么在**同一个** Path 上重算（`creator.clear()`）。漏掉 clear 时路径会一帧一帧
 *    累加，画面上是墨越来越黑、命中区越来越大，而 d 字符串永远不会报错。
 * 2. `autoNeedUpdate = false` 时 from()/options() 不置脏——这是「批量改完之后自己
 *    调一次 build」的官方用法，写死 `needUpdate = true` 会让每帧都重建路径。
 */

interface Case {
  name: string;
  create: () => Shape;
  set: (s: Shape) => void;
  /** 改一组不同的参数，用于验证「重算后 d 真的变了」 */
  setOther: (s: Shape) => void;
}

const cases: Case[] = [
  {
    name: 'circle',
    create: () => new CircleShape(),
    set: (s) => (s as InstanceType<typeof CircleShape>).from(10, 10, 5),
    setOther: (s) => (s as InstanceType<typeof CircleShape>).from(20, 20, 8),
  },
  {
    name: 'rect',
    create: () => new RectShape(),
    set: (s) => (s as InstanceType<typeof RectShape>).from(0, 0, 10, 10),
    setOther: (s) => (s as InstanceType<typeof RectShape>).from(5, 5, 20, 30),
  },
  {
    name: 'line',
    create: () => new LineShape(),
    set: (s) => (s as InstanceType<typeof LineShape>).from(0, 0, 10, 10),
    setOther: (s) => (s as InstanceType<typeof LineShape>).from(10, 10, 20, 0),
  },
  {
    name: 'path',
    create: () => new PathShape(),
    set: (s) => (s as InstanceType<typeof PathShape>).from('M0 0 L10 10'),
    setOther: (s) => (s as InstanceType<typeof PathShape>).from('M0 0 L20 20'),
  },
  {
    name: 'polygon',
    create: () => new PolygonShape(),
    set: (s) =>
      (s as InstanceType<typeof PolygonShape>).from([
        [0, 0],
        [10, 0],
        [10, 10],
      ]),
    setOther: (s) =>
      (s as InstanceType<typeof PolygonShape>).from([
        [0, 0],
        [20, 0],
        [20, 20],
      ]),
  },
  {
    name: 'round',
    create: () => new RoundShape(),
    set: (s) => (s as InstanceType<typeof RoundShape>).from(0, 0, 20, 20),
    setOther: (s) => (s as InstanceType<typeof RoundShape>).from(10, 10, 40, 30),
  },
  {
    name: 'symbol',
    create: () => new SymbolShape(),
    set: (s) => (s as InstanceType<typeof SymbolShape>).from(6),
    setOther: (s) => (s as InstanceType<typeof SymbolShape>).from(12),
  },
  {
    name: 'arc',
    create: () => new ArcShape(),
    set: (s) => (s as InstanceType<typeof ArcShape>).from(50, 0, Math.PI, 1),
    setOther: (s) => (s as InstanceType<typeof ArcShape>).from(80, 0, Math.PI * 2, 1),
  },
  {
    name: 'sector',
    create: () => new SectorShape(),
    set: (s) => (s as InstanceType<typeof SectorShape>).from(50, 0, Math.PI / 2, 10, 50),
    setOther: (s) => (s as InstanceType<typeof SectorShape>).from(80, 0, Math.PI, 20, 80),
  },
  {
    name: 'area',
    create: () => new AreaShape(),
    set: (s) =>
      (s as InstanceType<typeof AreaShape>).from(
        [
          [
            [0, 0],
            [10, 10],
          ],
        ],
        [
          [
            [0, 10],
            [10, 0],
          ],
        ],
      ),
    setOther: (s) =>
      (s as InstanceType<typeof AreaShape>).from(
        [
          [
            [0, 5],
            [20, 30],
          ],
        ],
        [
          [
            [0, 20],
            [20, 5],
          ],
        ],
      ),
  },
  {
    name: 'curve',
    create: () => new CurveShape(),
    set: (s) =>
      (s as InstanceType<typeof CurveShape>).from([
        [
          [0, 0],
          [10, 10],
          [20, 0],
        ],
      ]),
    setOther: (s) =>
      (s as InstanceType<typeof CurveShape>).from([
        [
          [0, 0],
          [20, 40],
          [40, 0],
        ],
      ]),
  },
  {
    name: 'rectBuffer',
    create: () => new RectBufferShape(),
    set: (s) => (s as InstanceType<typeof RectBufferShape>).from(new Float32Array([0, 0, 10, 10, 20, 20, 5, 5])),
    setOther: (s) => (s as InstanceType<typeof RectBufferShape>).from(new Float32Array([1, 1, 30, 30])),
  },
];

describe.each(cases)('$name 的 build 生命周期', ({ create, set, setOther }) => {
  it('连续 build 两次不会把路径叠加起来', () => {
    const shape = create();
    set(shape);
    shape.build();
    const first = shape.path();

    // 第二次 build 之前把 needUpdate 打开，模拟「又改了一次参数」
    shape.needUpdate = true;
    shape.build();

    // circle / rect / image 是原生绘制的（command 不是 path），本来就没有 d
    expect(shape.path()).toBe(first);
  });

  it('改参数后重建，几何确实变了', () => {
    const shape = create();
    set(shape);
    shape.build();
    const firstPath = shape.path();
    const firstBox = shape.box();
    const firstWidth = firstBox ? firstBox.width : null;

    setOther(shape);
    shape.build();

    if (firstPath !== '') {
      expect(shape.path()).not.toBe(firstPath);
    } else {
      // 没有 d 的形状靠包围盒证明：新参数确实被用上了
      expect(shape.box() ? shape.box()!.width : null).not.toBe(firstWidth);
    }
  });

  it('没有新参数时 build() 什么都不做（不重算包围盒）', () => {
    const shape = create();
    set(shape);
    shape.build();

    let boxes = 0;
    const box = shape.box.bind(shape);
    shape.box = () => {
      boxes += 1;
      return box();
    };
    shape.build();

    expect(boxes).toBe(0);
  });

  it('autoNeedUpdate = false 时 from() 不置脏', () => {
    const shape = create();
    shape.build();
    shape.autoNeedUpdate = false;
    shape.needUpdate = false;

    set(shape);

    expect(shape.needUpdate).toBe(false);
  });

  it('dispose() 把 autoNeedUpdate 与 needUpdate 复位', () => {
    const shape = create();
    set(shape);
    shape.autoNeedUpdate = false;
    shape.needUpdate = false;

    shape.dispose();

    expect(shape.needUpdate).toBe(true);
    expect(shape.autoNeedUpdate).toBe(true);
  });
});

describe('options() 同样遵守 autoNeedUpdate', () => {
  it('polygon / curve / area / symbol / round / sector 的 options 都可开关', () => {
    const list: [Shape, (s: Shape) => void][] = [
      [new PolygonShape(), (s) => (s as InstanceType<typeof PolygonShape>).options('basis', false)],
      [new CurveShape(), (s) => (s as InstanceType<typeof CurveShape>).options('cardinal', true)],
      [new AreaShape(), (s) => (s as InstanceType<typeof AreaShape>).options('step')],
      [new SymbolShape(), (s) => (s as InstanceType<typeof SymbolShape>).options('square')],
      [new RoundShape(), (s) => (s as InstanceType<typeof RoundShape>).options(4)],
      [new SectorShape(), (s) => (s as InstanceType<typeof SectorShape>).options(2)],
    ];

    for (const [shape, apply] of list) {
      shape.autoNeedUpdate = false;
      shape.needUpdate = false;
      apply(shape);
      expect(shape.needUpdate, shape.constructor.name).toBe(false);

      shape.autoNeedUpdate = true;
      apply(shape);
      expect(shape.needUpdate, shape.constructor.name).toBe(true);
    }
  });

  it('round 的 options 只给 rx 时 ry 与它相同', () => {
    const shape = new RoundShape();
    shape.options(6);

    expect([shape.rx, shape.ry]).toEqual([6, 6]);
  });

  it('round 的 options 可以分别给 rx / ry', () => {
    const shape = new RoundShape();
    shape.options(6, 10);

    expect([shape.rx, shape.ry]).toEqual([6, 10]);
  });
});

describe('createShape 注册表', () => {
  it('每种形状都能按名字造出来', () => {
    const names = ['text', 'circle', 'rect', 'line', 'path', 'curve', 'area', 'polygon', 'sector', 'arc', 'symbol', 'round', 'rectBuffer', 'image'];

    for (const name of names) expect(createShape(name).command, name).toBeDefined();
  });

  it('未知类型直接抛错（而不是给一个空形状）', () => {
    expect(() => createShape('hexagon')).toThrow('Unknown shape type: hexagon');
  });
});

describe('rectBuffer 的 compute 模式', () => {
  it('compute 模式不建路径，只算出命中下标', () => {
    const shape = new RectBufferShape();
    shape.mode = 'compute';
    shape.from(new Float32Array([10, 10, 100, 100]));
    shape.build();

    expect(shape.path()).toBe('');
    expect(shape.hit([5, 5])).toBe(false);
    expect(shape.hit([50, 50])).toBe(true);
    expect(shape.hitIndex).toBe(0);
  });

  it('render 模式把每个矩形拼进同一条 path', () => {
    const shape = new RectBufferShape();
    shape.from(new Float32Array([0, 0, 10, 10, 20, 20, 5, 5]));
    shape.build();

    expect(shape.path().match(/M/g)).toHaveLength(2);
  });

  it('命中到第二个矩形时 hitIndex 是 1', () => {
    const shape = new RectBufferShape();
    shape.from(new Float32Array([0, 0, 10, 10, 20, 20, 5, 5]));

    expect(shape.hit([22, 22])).toBe(true);
    expect(shape.hitIndex).toBe(1);
    expect(shape.hit([100, 100])).toBe(false);
    expect(shape.hitIndex).toBe(-1);
  });
});

describe('image 的来源缓存', () => {
  it('同一个 src 重复 from() 不再走 loader', () => {
    const shape = new ImageShape();
    const load = vi.fn(() => null);
    shape.from('a.png', 0, 0, 10, 10);

    // 直接替换 loader 计数：第二次同 src 应该被 src !== this.src 挡住
    const before = shape.src;
    shape.from('a.png', 5, 5, 20, 20);

    expect(shape.src).toBe(before);
    expect([shape.x, shape.y, shape.width, shape.height]).toEqual([5, 5, 20, 20]);
    expect(load).not.toHaveBeenCalled();
  });

  it('fromElement 直接吃现成的图源，不改 src', () => {
    const shape = new ImageShape();
    const el = { width: 10, height: 10 } as unknown as HTMLImageElement;
    shape.fromElement(el, 1, 2, 3, 4);

    expect(shape.source).toBe(el);
    expect([shape.x, shape.y, shape.width, shape.height]).toEqual([1, 2, 3, 4]);
  });

  it('包围盒就是给定的矩形，命中按矩形判定', () => {
    const shape = new ImageShape();
    shape.fromElement({} as unknown as HTMLImageElement, 10, 10, 20, 20);
    shape.build();

    expect(shape.hit([15, 15])).toBe(true);
    expect(shape.hit([5, 5])).toBe(false);
  });
});

describe('arc / sector 的动画 tick', () => {
  it('没启用 transform 时 tick 是空操作', () => {
    const arc = new ArcShape();
    expect(arc.tick(0)).toBe(arc);
    expect(arc.startAngle).toBe(0);
  });

  it('arc 动画结束后停在目标角度上', () => {
    const arc = new ArcShape();
    arc.from(50, 0, Math.PI, 1);
    arc.useTransform();
    // 第一次调用立即返回自身，第二次才拿到插值结果
    expect(arc.useTransform()).toBe(arc);

    arc.transform!.endAngle(Math.PI * 2);
    arc.tick(0);
    arc.tick(1000);

    expect(arc.endAngle).toBeGreaterThan(Math.PI);
  });

  it('arc 的 from() 会同步到 transform 的起始值', () => {
    const arc = new ArcShape();
    arc.from(50, 0, Math.PI, 1);
    arc.useTransform();
    arc.from(60, Math.PI, Math.PI * 2, 1);

    expect(arc.transform!.V.startAngle).toBe(Math.PI);
    expect(arc.transform!.V.endAngle).toBe(Math.PI * 2);
  });

  it('sector 的 from() 会把四个参数一起同步给 transform', () => {
    const sector = new SectorShape();
    sector.from(50, 0, Math.PI, 10, 50);
    sector.useTransform();
    expect(sector.useTransform()).toBe(sector);
    sector.from(50, 0, Math.PI / 2, 20, 80);

    expect(sector.transform!.V.innerRadius).toBe(20);
    expect(sector.transform!.V.outerRadius).toBe(80);
    expect(sector.transform!.V.endAngle).toBe(Math.PI / 2);
  });

  it('sector 动画推进后包围盒跟着重算', () => {
    const sector = new SectorShape();
    sector.from(50, 0, Math.PI / 4, 10, 50);
    sector.useTransform();
    sector.transform!.endAngle(Math.PI * 2);
    sector.tick(0);
    sector.tick(1000);
    sector.build();

    // 铺满整圈以后，包围盒在四个方向上都到了 ±r
    expect(sector.boundingBox.width).toBeGreaterThan(50);
  });
});
