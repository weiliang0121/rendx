import { describe, expect, it, vi } from 'vitest';
import { BoundingBox } from '@weiliang0121/rendx-bounding';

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

const { Shape } = await import('../src/core/shape');
const { ArcShape } = await import('../src/shapes/arc');
const { SectorShape } = await import('../src/shapes/sector');
const { AreaShape } = await import('../src/shapes/area');
const { CurveShape } = await import('../src/shapes/curve');
const { PolygonShape } = await import('../src/shapes/polygon');
const { RoundShape } = await import('../src/shapes/round');
const { SymbolShape } = await import('../src/shapes/symbol');
const { LineShape } = await import('../src/shapes/line');
const { RectBufferShape } = await import('../src/shapes/rect-buffer');

/** 路径与包围盒都在 build() 里算：读完 from() 必须 build() 一次 */
const trimmed = (shape: { path(): string }) => shape.path().trim();

describe('Shape 基类', () => {
  it('build() 只跑一次：第二次进来 needUpdate 已清', () => {
    const shape = new Shape();
    let boxes = 0;
    shape.box = () => {
      boxes += 1;
      return shape.boundingBox;
    };

    shape.build();
    shape.build();

    expect(boxes).toBe(1);
    expect(shape.needUpdate).toBe(false);
  });

  it('hit() 默认用包围盒判定', () => {
    const shape = new Shape();
    shape.setBox(BoundingBox.fromRect(0, 0, 10, 10));

    expect(shape.hit([5, 5])).toBe(true);
    expect(shape.hit([15, 5])).toBe(false);
  });

  it('path2d() 缓存同一个对象', () => {
    const shape = new Shape();
    shape.d = 'M0 0 L1 1';

    expect(shape.path2d()).toBe(shape.path2d());
  });

  it('clear() 把两个脏标记都置回', () => {
    const shape = new Shape();
    shape.build();
    shape.autoNeedUpdate = false;

    shape.clear();

    expect(shape.needUpdate).toBe(true);
    expect(shape.autoNeedUpdate).toBe(true);
  });

  it('getProps 按名字取值，缺的给 undefined', () => {
    const shape = new Shape();
    shape.d = 'M0 0';

    expect(shape.getProps(['d', 'name', 'nope'])).toEqual(['M0 0', '', undefined]);
  });

  it('基类的 setAttrs / options / from / tick / useTransform 都是空实现，调用不炸', () => {
    const shape = new Shape();

    expect(() => {
      shape.setAttrs({ fill: 'red' });
      shape.options(1, 2);
      shape.from(1, 2, 3);
      shape.tick(10);
    }).not.toThrow();
    expect(shape.useTransform()).toBe(shape);
  });
});

describe('ArcShape', () => {
  it('默认是整圆：两段弧', () => {
    const shape = new ArcShape();
    shape.build();

    expect(shape.path()).toContain('A');
    expect(shape.path().match(/A/g)).toHaveLength(2);
  });

  it('四分之一弧的包围盒取起点、中点、终点三个点', () => {
    const shape = new ArcShape();
    shape.from(50, 0, Math.PI / 2, 1);
    shape.build();

    expect(shape.boundingBox.x).toBeCloseTo(0, 9);
    expect(shape.boundingBox.y).toBeCloseTo(0, 9);
    expect(shape.boundingBox.width).toBeCloseTo(50, 9);
    expect(shape.boundingBox.height).toBeCloseTo(50, 9);
  });

  it('radius 缩放半径，包围盒跟着缩', () => {
    const shape = new ArcShape();
    shape.from(100, 0, Math.PI / 2, 0.5);
    shape.build();

    expect(shape.boundingBox.width).toBeCloseTo(50, 9);
  });

  it('from() 之后 needUpdate 置起', () => {
    const shape = new ArcShape();
    shape.build();
    shape.from(10, 0, 1, 1);

    expect(shape.needUpdate).toBe(true);
  });

  it('useTransform() 只建一次，之后 from() 会把角度同步给动画的初值', () => {
    const shape = new ArcShape();
    // useTransform() 返回的是 shape 本身，动画对象挂在 shape.transform 上
    shape.useTransform();
    const transform = shape.transform!;

    shape.useTransform();
    expect(shape.transform).toBe(transform);

    shape.from(10, 0.3, 0.9, 1);
    expect(transform.V.startAngle).toBe(0.3);
    expect(transform.V.endAngle).toBe(0.9);
  });

  it('tick() 在没有 transform 时什么也不做', () => {
    const shape = new ArcShape();
    shape.from(10, 0, 1, 1);
    shape.build();

    expect(() => shape.tick(100)).not.toThrow();
    expect(shape.needUpdate).toBe(false);
  });

  it('tick() 从当前角度推进到动画目标，并重新标脏', () => {
    const shape = new ArcShape();
    shape.from(10, 0, 0.2, 1);
    shape.build();
    shape.useTransform();
    const transform = shape.transform!;
    transform.duration(100);
    transform.startAngle(1);
    transform.endAngle(2);

    // t=0 时仍是起点，t=duration 时到目标
    shape.tick(0);
    expect(shape.startAngle).toBeCloseTo(0, 6);
    expect(shape.needUpdate).toBe(true);

    shape.tick(100);
    expect(shape.startAngle).toBeCloseTo(1, 6);
    expect(shape.endAngle).toBeCloseTo(2, 6);
  });
});

describe('SectorShape', () => {
  it('环孔扇面的包围盒覆盖四个角与圆弧端点', () => {
    const shape = new SectorShape();
    shape.from(100, 0, Math.PI / 2, 0.5, 1);
    shape.build();

    expect(shape.boundingBox.x).toBeCloseTo(0, 9);
    expect(shape.boundingBox.y).toBeCloseTo(0, 9);
    expect(shape.boundingBox.width).toBeCloseTo(100, 9);
    expect(shape.boundingBox.height).toBeCloseTo(100, 9);
  });

  it('整圈会补上四个象限端点，包围盒是完整的 ±r', () => {
    const shape = new SectorShape();
    shape.from(50, 0, 2 * Math.PI, 0, 1);
    shape.build();

    expect(shape.boundingBox.x).toBeCloseTo(-50, 9);
    expect(shape.boundingBox.y).toBeCloseTo(-50, 9);
    expect(shape.boundingBox.width).toBeCloseTo(100, 9);
    expect(shape.boundingBox.height).toBeCloseTo(100, 9);
  });

  it('options(rc) 会标脏，圆角写进路径', () => {
    const shape = new SectorShape();
    shape.from(100, 0, Math.PI / 2, 0.5, 1);
    shape.build();
    shape.options(8);

    expect(shape.needUpdate).toBe(true);
    shape.build();
    // 圆角版每个角一段小弧，A 命令数多于直角版的两段
    expect(shape.path().match(/A/g)!.length).toBeGreaterThan(2);
  });

  it('padAngle 只影响路径，不影响包围盒（包围盒按未缩的角度算）', () => {
    const withPad = new SectorShape();
    withPad.from(100, 0, Math.PI / 2, 0.5, 1, 0.4);
    withPad.build();
    const withoutPad = new SectorShape();
    withoutPad.from(100, 0, Math.PI / 2, 0.5, 1);
    withoutPad.build();

    expect(withPad.boundingBox.width).toBeCloseTo(withoutPad.boundingBox.width, 9);
    expect(withPad.path()).not.toBe(withoutPad.path());
  });

  it('tick() 推进动画：四个通道都会被写回', () => {
    const shape = new SectorShape();
    shape.from(100, 0, 0.2, 0.5, 1);
    shape.build();
    shape.useTransform();
    const transform = shape.transform!;
    transform.duration(100);
    transform.innerRadius(0.2);
    transform.outerRadius(0.9);

    // 第一次 tick 只记下起点时间（_time === -1），所以要先 tick(0)，再 tick(100)
    shape.tick(0);
    shape.tick(100);

    expect(shape.needUpdate).toBe(true);
    expect(shape.innerRadius).toBeCloseTo(0.2, 6);
    expect(shape.outerRadius).toBeCloseTo(0.9, 6);
  });
});

describe('AreaShape', () => {
  const upper: [number, number][] = [
    [0, 0],
    [10, -5],
    [20, 0],
  ];
  const lower: [number, number][] = [
    [0, 10],
    [10, 15],
    [20, 10],
  ];

  it('上下边界都进包围盒', () => {
    const shape = new AreaShape();
    shape.from([upper], [lower]);
    shape.build();

    expect(shape.boundingBox.x).toBe(0);
    expect(shape.boundingBox.y).toBe(-5);
    expect(shape.boundingBox.width).toBe(20);
    expect(shape.boundingBox.height).toBe(20);
  });

  it('重复 build 出同样的路径：不从调用方手里反转坐标数组', () => {
    const shape = new AreaShape();
    shape.from([upper], [lower]);
    shape.build();
    const first = shape.path();
    shape.from([upper], [lower]);
    shape.build();

    expect(shape.path()).toBe(first);
    expect(lower).toEqual([
      [0, 10],
      [10, 15],
      [20, 10],
    ]);
  });

  it('options(curve) 换曲线会改路径', () => {
    const shape = new AreaShape();
    shape.from([upper], [lower]);
    shape.build();
    const linear = shape.path();
    shape.options('step');
    shape.build();

    expect(shape.path()).not.toBe(linear);
  });
});

describe('CurveShape / PolygonShape', () => {
  it('CurveShape 分段折线，包围盒取全部点', () => {
    const shape = new CurveShape();
    shape.from([
      [
        [0, 0],
        [10, 10],
      ],
      [
        [20, -10],
        [30, 5],
      ],
    ]);
    shape.build();

    expect(trimmed(shape).match(/M/g)).toHaveLength(2);
    expect(shape.boundingBox.x).toBe(0);
    expect(shape.boundingBox.y).toBe(-10);
    expect(shape.boundingBox.width).toBe(30);
    expect(shape.boundingBox.height).toBe(20);
  });

  it('CurveShape 的 closed 由 options 决定', () => {
    const shape = new CurveShape();
    shape.from([
      [
        [0, 0],
        [10, 10],
      ],
    ]);
    shape.options('linear', true);
    shape.build();

    expect(trimmed(shape).endsWith('Z')).toBe(true);
  });

  it('PolygonShape 默认闭合', () => {
    const shape = new PolygonShape();
    shape.from([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    shape.build();

    expect(trimmed(shape).endsWith('Z')).toBe(true);
    expect(shape.boundingBox.width).toBe(10);
  });

  it('PolygonShape 可以关掉闭合', () => {
    const shape = new PolygonShape();
    shape.from([
      [0, 0],
      [10, 0],
    ]);
    shape.options('linear', false);
    shape.build();

    expect(trimmed(shape).endsWith('Z')).toBe(false);
  });
});

describe('RoundShape / SymbolShape / LineShape', () => {
  it('RoundShape：不传 ry 时沿用 rx', () => {
    const shape = new RoundShape();
    shape.from(0, 0, 40, 20);
    shape.options(5);
    shape.build();

    expect(shape.ry).toBe(5);
    expect(shape.boundingBox.width).toBe(40);
    expect(shape.boundingBox.height).toBe(20);
    expect(shape.path()).toContain('A5 5');
  });

  it('RoundShape：rx 为 0 时退回直角矩形', () => {
    const shape = new RoundShape();
    shape.from(0, 0, 40, 20);
    shape.options(0);
    shape.build();

    expect(trimmed(shape)).toBe('M0 0 L40 0 L40 20 L0 20 Z');
  });

  it('SymbolShape：包围盒固定是 ±r 的方框', () => {
    const shape = new SymbolShape();
    shape.options('diamond');
    shape.from(6);
    shape.build();

    expect(shape.boundingBox.x).toBe(-6);
    expect(shape.boundingBox.y).toBe(-6);
    expect(shape.boundingBox.width).toBe(12);
    expect(trimmed(shape)).toBe('M-6 0 L0 -6 L6 0 L0 6 Z');
  });

  it('SymbolShape 换符号：两个路径不同', () => {
    const shape = new SymbolShape();
    shape.from(6);
    shape.build();
    const circle = shape.path();
    shape.options('square');
    shape.build();

    expect(shape.path()).not.toBe(circle);
  });

  it('LineShape：d 直接是两点连线，包围盒按两点取（端点顺序无关）', () => {
    const shape = new LineShape();
    shape.from(10, 20, -5, 40);
    shape.build();

    expect(shape.path()).toBe('M10 20 L-5 40');
    // 从右往左画：包围盒仍是正的，否则 containsPoint 永远为假
    expect(shape.boundingBox.x).toBe(-5);
    expect(shape.boundingBox.y).toBe(20);
    expect(shape.boundingBox.width).toBe(15);
    expect(shape.boundingBox.height).toBe(20);
    expect(shape.hit([0, 30])).toBe(true);
  });

  it('LineShape：改端点后 path2d 重建（缓存失效）', () => {
    const shape = new LineShape();
    shape.from(0, 0, 1, 1);
    const first = shape.path2d();
    shape.from(5, 5, 6, 6);

    expect(shape.path2d()).not.toBe(first);
    expect((shape.path2d() as unknown as { d: string }).d).toBe('M5 5 L6 6');
  });
});

describe('RectBufferShape', () => {
  const buffer = new Float32Array([0, 0, 10, 10, 20, 20, 10, 10]);

  it('render 模式下把每个四元组画成矩形，并清掉脏标记', () => {
    const shape = new RectBufferShape();
    shape.from(buffer);
    shape.build();

    expect(shape.path().match(/M/g)).toHaveLength(2);
    expect(shape.needUpdate).toBe(false);
  });

  it('compute 模式只清脏标记，不动路径', () => {
    const shape = new RectBufferShape();
    shape.mode = 'compute';
    shape.from(buffer);
    shape.build();

    expect(shape.path()).toBe('');
    expect(shape.needUpdate).toBe(false);
  });

  it('hit() 命中矩形并记下下标', () => {
    const shape = new RectBufferShape();
    shape.from(buffer);

    expect(shape.hit([5, 5])).toBe(true);
    expect(shape.hitIndex).toBe(0);
    expect(shape.hit([25, 25])).toBe(true);
    expect(shape.hitIndex).toBe(1);
  });

  it('hit() 落在缝隙里时清掉下标', () => {
    const shape = new RectBufferShape();
    shape.from(buffer);
    shape.hit([5, 5]);

    expect(shape.hit([15, 5])).toBe(false);
    expect(shape.hitIndex).toBe(-1);
  });

  it('box() 覆盖所有矩形', () => {
    const shape = new RectBufferShape();
    shape.from(buffer);
    shape.box();

    expect(shape.boundingBox.x).toBe(0);
    expect(shape.boundingBox.y).toBe(0);
    expect(shape.boundingBox.width).toBe(30);
    expect(shape.boundingBox.height).toBe(30);
  });

  it('空 buffer 的 box() 得到退化包围盒，hit() 一律不中', () => {
    const shape = new RectBufferShape();
    shape.from(new Float32Array(0));
    shape.box();

    // 四个极值都没被更新过，保持 Infinity / -Infinity
    expect(Number.isFinite(shape.boundingBox.x)).toBe(false);
    expect(shape.hit([0, 0])).toBe(false);
  });
});
