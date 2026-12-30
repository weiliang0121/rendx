import { describe, expect, it } from 'vitest';
import { createCanvasGradient, createSVGGradient } from '../src/main';

import type { GradientOptions } from '@weiliang0121/rendx-core';

interface Recorder {
  kind: string;
  args: number[];
  stops: [number, string][];
}

/** CanvasGradient 替身：只记录 addColorStop，便于断言色标顺序 */
const fakeCtx = () => {
  const created: Recorder[] = [];
  const make =
    (kind: string) =>
    (...args: number[]) => {
      const record: Recorder = { kind, args, stops: [] };
      created.push(record);
      return {
        addColorStop: (offset: number, color: string) => record.stops.push([offset, color]),
      } as unknown as CanvasGradient;
    };
  const ctx = {
    createLinearGradient: make('linear'),
    createRadialGradient: make('radial'),
  } as unknown as CanvasRenderingContext2D;
  return { ctx, created };
};

const stops: [number, string][] = [
  [0, '#000000'],
  [1, '#ffffff'],
];

/**
 * 渐变缓存是模块级的（32 条 FIFO），同一文件里跨用例共享。
 * 每个用例用自己的方向，否则前一条用例留下的缓存会让后一条「没有新建」。
 */
let seq = 0;
const fresh = () => ++seq * 1000;

describe('createCanvasGradient', () => {
  it('线性渐变按给定的两点创建，色标顺序原样传入', () => {
    const { ctx, created } = fakeCtx();
    const direction = [fresh(), 20, 110, 20];
    createCanvasGradient(ctx, { id: 'g', type: 'linear', direction, stops });

    expect(created).toHaveLength(1);
    expect(created[0].kind).toBe('linear');
    // createLinearGradient(x1, y1, x2, y2)：四个数是分开传的
    expect(created[0].args).toEqual(direction);
    expect(created[0].stops).toEqual([
      [0, '#000000'],
      [1, '#ffffff'],
    ]);
  });

  it('径向渐变取 (x1,y1,r1,x2,y2,r2)', () => {
    const { ctx, created } = fakeCtx();
    const direction = [fresh(), 50, 0, 50, 50, 40];
    createCanvasGradient(ctx, { id: 'g', type: 'radial', direction, stops });

    expect(created[0].kind).toBe('radial');
    expect(created[0].args).toEqual(direction);
  });

  it('同参数第二次直接命中缓存，不再调用 Canvas API', () => {
    const { ctx, created } = fakeCtx();
    const direction = [fresh(), 0, 100, 0];
    const first = createCanvasGradient(ctx, { id: 'g', type: 'linear', direction, stops });
    const second = createCanvasGradient(ctx, { id: 'another-id', type: 'linear', direction, stops });

    // 缓存键里没有 id：同样的几何与色标画出来就是同一个渐变
    expect(second).toBe(first);
    expect(created).toHaveLength(1);
  });

  it('方向不同就是不同的渐变', () => {
    const { ctx, created } = fakeCtx();
    const a = createCanvasGradient(ctx, { id: 'g', type: 'linear', direction: [fresh(), 0, 100, 0], stops });
    const b = createCanvasGradient(ctx, { id: 'g', type: 'linear', direction: [fresh(), 0, 0, 100], stops });

    expect(b).not.toBe(a);
    expect(created).toHaveLength(2);
  });

  it('色标不同就是不同的渐变', () => {
    const { ctx, created } = fakeCtx();
    const direction = [fresh(), 0, 1, 0];
    const a = createCanvasGradient(ctx, { id: 'g', type: 'linear', direction, stops });
    const b = createCanvasGradient(ctx, {
      id: 'g',
      type: 'linear',
      direction,
      stops: [
        [0, '#ff0000'],
        [1, '#00ff00'],
      ],
    });

    expect(b).not.toBe(a);
    expect(created).toHaveLength(2);
  });

  it('缓存上限 32：最早的那条会被挤出去', () => {
    const { ctx } = fakeCtx();
    const direction = [fresh(), 0, 0, 0];
    const first = createCanvasGradient(ctx, { id: 'g', type: 'linear', direction, stops });
    // 再灌 32 条不同的，足够把 first 挤出去
    for (let i = 0; i < 32; i++) {
      createCanvasGradient(ctx, { id: 'g', type: 'linear', direction: [fresh(), 0, i, 0], stops });
    }
    const again = createCanvasGradient(ctx, { id: 'g', type: 'linear', direction, stops });

    expect(again).not.toBe(first);
  });

  it('DSL 字符串同样可以创建', () => {
    const { ctx, created } = fakeCtx();
    const x = fresh();
    createCanvasGradient(ctx, `l(g, [${x},0,100,0], [[0, '#111111'],[1, '#eeeeee']])`);

    expect(created[0].kind).toBe('linear');
    expect(created[0].args).toEqual([x, 0, 100, 0]);
    expect(created[0].stops).toEqual([
      [0, '#111111'],
      [1, '#eeeeee'],
    ]);
  });

  it('未知类型既不是 linear 也不是 radial 时返回 undefined', () => {
    const { ctx, created } = fakeCtx();
    const gradient = createCanvasGradient(ctx, { id: 'g', type: 'conic' as 'linear', direction: [fresh(), 0, 1, 0], stops });

    expect(gradient).toBeUndefined();
    expect(created).toHaveLength(0);
  });
});

describe('createSVGGradient 的径向与默认值', () => {
  it('径向渐变的六个属性按 fx/fy/fr/cx/cy/r 落位', () => {
    const el = createSVGGradient({ id: 'rg', type: 'radial', direction: [0.5, 0.5, 0.25, 0.5, 0.5, 0.5], stops });

    expect(el!.getAttribute('cx')).toBe('0.5');
    expect(el!.getAttribute('cy')).toBe('0.5');
    expect(el!.getAttribute('r')).toBe('0.5');
    expect(el!.getAttribute('fx')).toBe('0.5');
    expect(el!.getAttribute('fy')).toBe('0.5');
    expect(el!.getAttribute('fr')).toBe('0.25');
    expect(el!.getAttribute('gradientUnits')).toBe('objectBoundingBox');
  });

  it('方向数组缺项时按默认值补齐（线性 0,0,1,0）', () => {
    const el = createSVGGradient({ id: 'lg', type: 'linear', direction: [], stops });

    expect(el!.getAttribute('x1')).toBe('0');
    expect(el!.getAttribute('y1')).toBe('0');
    expect(el!.getAttribute('x2')).toBe('1');
    expect(el!.getAttribute('y2')).toBe('0');
  });

  it('给了 region 时把归一化坐标映射到像素，径向半径用长边', () => {
    const el = createSVGGradient({ id: 'rg', type: 'radial', direction: [0.5, 0.5, 0.5, 0.5, 0.5, 0], stops, region: [10, 20, 100, 50] });

    // 中心 (10 + 100*0.5, 20 + 50*0.5) = (60, 45)，半径 0.5 * max(100, 50) = 50
    expect(el!.getAttribute('cx')).toBe('60');
    expect(el!.getAttribute('cy')).toBe('45');
    expect(el!.getAttribute('fr')).toBe('50');
    expect(el!.getAttribute('gradientUnits')).toBe('userSpaceOnUse');
  });

  it('径向 DSL 字符串解析出 radial 类型', () => {
    const el = createSVGGradient("r(g2, [0.5,0.5,0.5,0.5,0.5,0], [[0, '#fff'],[1, '#000']])");

    expect(el!.tagName).toBe('radialGradient');
    expect(el!.getAttribute('id')).toBe('g2');
    expect(el!.querySelectorAll('stop')).toHaveLength(2);
  });

  it('DSL 写错时抛错，而不是返回一个空渐变', () => {
    expect(() => createSVGGradient('linear-gradient(red, blue)')).toThrow('Invalid gradient command');
  });
});

describe('文档中的渐变配置', () => {
  it.each(["l(g1, [0,0,1,0], [[0,'#000'],[1,'#fff']])", "l(g1,[0,0,1,0],[[0, '#000'], [1, '#fff']])"])('保留紧凑写法中的全部色标 %s', (command) => {
    const svg = createSVGGradient(command)!;
    expect(Array.from(svg.querySelectorAll('stop'), (stop) => stop.getAttribute('stop-color'))).toEqual(['#000', '#fff']);
  });

  it('小数位置与带逗号的颜色在两种后端一致', () => {
    const { ctx, created } = fakeCtx();
    const command = `l(g, [${fresh()},0,120,0], [[0,'red'],[.5, 'rgb(0, 255, 0)'],[1,'blue']])`;
    createCanvasGradient(ctx, command);
    expect(created[0].stops).toEqual([
      [0, 'red'],
      [0.5, 'rgb(0, 255, 0)'],
      [1, 'blue'],
    ]);
    const svg = createSVGGradient(command)!;
    expect(Array.from(svg.querySelectorAll('stop'), (stop) => [Number(stop.getAttribute('offset')), stop.getAttribute('stop-color')])).toEqual(created[0].stops);
  });

  it('指定区域后仍从半径为零的中心向外扩展默认径向渐变', () => {
    const { ctx, created } = fakeCtx();
    const x = fresh();
    const options: GradientOptions = { id: 'radial', type: 'radial', stops, direction: [], region: [x, 0, 120, 40] };
    createCanvasGradient(ctx, options);
    const svg = createSVGGradient(options)!;
    expect(created[0].args).toEqual([x + 60, 20, 0, x + 60, 20, 60]);
    expect(svg.getAttribute('fr')).toBe('0');
    expect(svg.getAttribute('r')).toBe('60');
  });
});
