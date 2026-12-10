import { describe, expect, it } from 'vitest';
import { BoundingBox } from '@weiliang0121/rendx-bounding';

const { ClipBoxTransform } = await import('../src/transforms/clip');
const { ArcTransform } = await import('../src/transforms/shape/arc');
const { SectorTransform } = await import('../src/transforms/shape/sector');

const trimmed = (s: string) => s.trim();

describe('ClipBoxTransform - 裁剪框动画', () => {
  const box = BoundingBox.fromRect(10, 20, 100, 50);
  const make = (direction: 'lr' | 'rl' | 'tb' | 'bt', delay = 0, duration = 100) => {
    const clipPath = { path: '' };
    const transform = new ClipBoxTransform(clipPath as never);
    transform.direction(direction).box(box).delay(delay).duration(duration);
    return { clipPath, transform };
  };

  it('box() 把状态重置回 start，并清掉起始时间', () => {
    const { transform } = make('lr');

    expect(transform.status).toBe('start');
    transform.interpolate(0);
    transform.box(box);

    expect(transform.status).toBe('start');
  });

  it('没有包围盒时不写任何路径', () => {
    const clipPath = { path: 'untouched' };
    const transform = new ClipBoxTransform(clipPath as never);
    transform.direction('lr');

    transform.interpolate(0);

    expect(clipPath.path).toBe('untouched');
  });

  it('lr：从左边开始，到右边结束', () => {
    const { clipPath, transform } = make('lr');

    transform.interpolate(0);
    expect(trimmed(clipPath.path)).toBe('M10 20 L10 70 L10 70 L10 20 Z');

    transform.interpolate(50);
    expect(trimmed(clipPath.path)).toBe('M60 20 L60 70 L10 70 L10 20 Z');
  });

  it('rl：从右边开始', () => {
    const { clipPath, transform } = make('rl');

    transform.interpolate(0);

    expect(trimmed(clipPath.path)).toBe('M110 70 L110 20 L110 20 L110 70 Z');
  });

  it('tb：从上方开始', () => {
    const { clipPath, transform } = make('tb');

    transform.interpolate(0);

    expect(trimmed(clipPath.path)).toBe('M10 20 L110 20 L110 20 L10 20 Z');
  });

  it('bt：从下方开始', () => {
    const { clipPath, transform } = make('bt');

    transform.interpolate(0);

    expect(trimmed(clipPath.path)).toBe('M110 70 L10 70 L10 70 L110 70 Z');
  });

  it('delay 内先画一张零宽框，再进入 waiting 不动它', () => {
    const { clipPath, transform } = make('lr', 50);

    // 第一帧：还在 delay 里，但状态不是 init/waiting，于是先给一张 t=0 的框
    transform.interpolate(0);
    expect(transform.status).toBe('init');
    expect(trimmed(clipPath.path)).toBe('M10 20 L10 70 L10 70 L10 20 Z');

    // 第二帧：已经 init 过，只切状态，不重画
    transform.interpolate(20);
    expect(transform.status).toBe('waiting');
    expect(trimmed(clipPath.path)).toBe('M10 20 L10 70 L10 70 L10 20 Z');
  });

  it('超出 duration 后 running → clear → end，之后不再动', () => {
    const { clipPath, transform } = make('lr');

    transform.interpolate(0);
    expect(transform.status).toBe('running');

    transform.interpolate(120);
    expect(transform.status).toBe('clear');
    const frozen = clipPath.path;

    transform.interpolate(130);
    expect(transform.status).toBe('end');
    expect(clipPath.path).toBe(frozen);

    transform.interpolate(200);
    expect(transform.status).toBe('end');
  });
});

describe('ArcTransform', () => {
  it('第一次设置区间时取动画的初值', () => {
    const transform = new ArcTransform({ startAngle: 0.1, endAngle: 0.2 });

    transform.startAngle(1);
    expect(transform.attrs.startAngle).toEqual([0.1, 1]);

    // 再设一次：起点仍是最初的当前值，终点换成新目标
    transform.startAngle(2);
    expect(transform.attrs.startAngle).toEqual([0.1, 2]);
  });

  it('插值逐帧写入 values', () => {
    const transform = new ArcTransform({ startAngle: 0, endAngle: 0.2 });
    transform.duration(100).startAngle(1).endAngle(2);

    transform.interpolate(0);
    expect(transform.values.startAngle).toBeCloseTo(0, 9);
    expect(transform.values.endAngle).toBeCloseTo(0.2, 9);

    transform.interpolate(50);
    expect(transform.values.startAngle).toBeCloseTo(0.5, 9);
    expect(transform.values.endAngle).toBeCloseTo(1.1, 9);
  });

  it('结束后清掉 attrs，下一轮从新的初值起算', () => {
    const transform = new ArcTransform({ startAngle: 0, endAngle: 0.2 });
    transform.duration(100).startAngle(1);

    transform.interpolate(0);
    transform.interpolate(101); // → last
    transform.interpolate(102); // → end + onEnd

    expect(transform.status).toBe('end');
    expect(transform.attrs).toEqual({});
  });
});

describe('SectorTransform', () => {
  it('四个通道各自有区间，互不干扰', () => {
    const transform = new SectorTransform({ startAngle: 0, endAngle: 1, innerRadius: 0.2, outerRadius: 0.8 });
    transform.duration(100).startAngle(0.5).endAngle(2).innerRadius(0).outerRadius(1);

    transform.interpolate(0);
    transform.interpolate(100);

    expect(transform.values.startAngle).toBeCloseTo(0.5, 9);
    expect(transform.values.endAngle).toBeCloseTo(2, 9);
    expect(transform.values.innerRadius).toBeCloseTo(0, 9);
    expect(transform.values.outerRadius).toBeCloseTo(1, 9);
  });

  it('只设一个通道时，其余通道不写 values', () => {
    const transform = new SectorTransform({ startAngle: 0, endAngle: 1, innerRadius: 0.2, outerRadius: 0.8 });
    transform.duration(100).outerRadius(1);

    transform.interpolate(0);
    transform.interpolate(50);

    expect(transform.values.outerRadius).toBeCloseTo(0.9, 9);
    expect(transform.values.startAngle).toBeUndefined();
    expect(transform.values.endAngle).toBeUndefined();
    expect(transform.values.innerRadius).toBeUndefined();
  });

  it('每次设置通道都会把状态拉回 start 并清掉起始时间', () => {
    const transform = new SectorTransform({ startAngle: 0, endAngle: 1, innerRadius: 0, outerRadius: 1 });
    transform.interpolate(0);
    expect(transform.status).toBe('running');

    transform.innerRadius(0.5);

    expect(transform.status).toBe('start');
  });

  it('结束后 attrs 清空', () => {
    const transform = new SectorTransform({ startAngle: 0, endAngle: 1, innerRadius: 0, outerRadius: 1 });
    transform.duration(100).innerRadius(0.5);

    transform.interpolate(0);
    transform.interpolate(101);
    transform.interpolate(102);

    expect(transform.attrs).toEqual({});
  });
});
