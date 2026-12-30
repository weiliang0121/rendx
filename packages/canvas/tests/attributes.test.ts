import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { CanvasRenderer } from '../src/main';

/** Path2D 桩：记下渲染器传来的路径串，同时让 `new Path2D()` 不抛 */
class Path2DStub {
  readonly path: string | undefined;
  constructor(path?: string) {
    this.path = path;
  }
}
Object.assign(globalThis, { Path2D: Path2DStub });

const makeCtx = () => {
  const linear = { addColorStop: vi.fn(), kind: 'linear' };
  const radial = { addColorStop: vi.fn(), kind: 'radial' };
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    scale: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    transform: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    fillText: vi.fn(),
    strokeText: vi.fn(),
    measureText: vi.fn(() => ({ width: 0 })),
    createLinearGradient: vi.fn(() => linear),
    createRadialGradient: vi.fn(() => radial),
    drawImage: vi.fn(),
    setLineDash: vi.fn(),
    getLineDash: vi.fn(() => []),
    canvas: document.createElement('canvas'),
    globalAlpha: 1,
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    lineDashOffset: 0,
    font: '',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    globalCompositeOperation: 'source-over',
  };
  return { ctx, linear, radial, asCtx: () => ctx as unknown as CanvasRenderingContext2D };
};

const origGetContext = HTMLCanvasElement.prototype.getContext;

let rec: ReturnType<typeof makeCtx>;
let renderer: CanvasRenderer;

beforeEach(() => {
  rec = makeCtx();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => rec.asCtx()) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  renderer = new CanvasRenderer({ width: 200, height: 100 });
  vi.clearAllMocks();
});

afterEach(() => {
  HTMLCanvasElement.prototype.getContext = origGetContext;
});

describe('绘制原语落到 ctx', () => {
  it('rect：几何原样传给 ctx，并在同一路径上 fill', () => {
    renderer.setAttributes({ fill: '#f00' });
    renderer.rect(10, 20, 100, 50);

    expect(rec.ctx.rect).toHaveBeenCalledWith(10, 20, 100, 50);
    expect(rec.ctx.beginPath).toHaveBeenCalled();
    expect(rec.ctx.fill).toHaveBeenCalledTimes(1);
  });

  it('line：只 moveTo + lineTo，不闭合路径', () => {
    renderer.setAttributes({ stroke: '#000' });
    renderer.line(1, 2, 3, 4);

    expect(rec.ctx.moveTo).toHaveBeenCalledWith(1, 2);
    expect(rec.ctx.lineTo).toHaveBeenCalledWith(3, 4);
    // 闭合会把一条线段变成一条来回折返的闭合路径，描边出现接头
    expect(rec.ctx.closePath).not.toHaveBeenCalled();
    expect(rec.ctx.stroke).toHaveBeenCalledTimes(1);
  });

  it('circle：arc 走满 2π', () => {
    renderer.setAttributes({ fill: '#00f' });
    renderer.circle(50, 60, 7);

    expect(rec.ctx.arc).toHaveBeenCalledWith(50, 60, 7, 0, 2 * Math.PI);
    expect(rec.ctx.fill).toHaveBeenCalledTimes(1);
  });

  it('path：字符串包成 Path2D，并作为 fill 的入参', () => {
    renderer.setAttributes({ fill: '#0f0' });
    renderer.path('M0 0 L10 0 L10 10 Z');

    expect(rec.ctx.fill).toHaveBeenCalledTimes(1);
    const arg = rec.ctx.fill.mock.calls[0][0] as Path2DStub;
    expect(arg).toBeInstanceOf(Path2DStub);
    expect(arg.path).toBe('M0 0 L10 0 L10 10 Z');
  });

  it('path：只有描边时走 stroke(path)，不是 fill', () => {
    renderer.setAttributes({ stroke: '#0f0' });
    renderer.path('M0 0 L10 0 L10 10 Z');

    expect(rec.ctx.stroke).toHaveBeenCalledTimes(1);
    const arg = rec.ctx.stroke.mock.calls[0][0] as Path2DStub;
    expect(arg).toBeInstanceOf(Path2DStub);
    expect(rec.ctx.strokeStyle).toBe('#0f0');
  });

  it('text：坐标原样传给 fillText，字体与对齐取自属性', () => {
    renderer.setAttributes({
      fill: '#111',
      fontFamily: 'Arial',
      fontSize: 14,
      fontStyle: 'italic',
      fontWeight: 'bold',
      textAnchor: 'middle',
      dominantBaseline: 'central',
    });
    renderer.text('销量', 30, 40);

    expect(rec.ctx.fillText).toHaveBeenCalledWith('销量', 30, 40);
    expect(rec.ctx.font).toBe('italic bold 14px Arial');
    // SVG 的书写方式映射到 canvas 的写法：middle 是居中，不是 middle
    expect(rec.ctx.textAlign).toBe('center');
    expect(rec.ctx.textBaseline).toBe('middle');
  });

  it('text：textAnchor / dominantBaseline 的其余取值也有对应关系', () => {
    const cases: [string, string, string, string][] = [
      ['start', 'left', 'auto', 'alphabetic'],
      ['end', 'right', 'hanging', 'hanging'],
      ['marin', 'left', 'mathematical', 'hanging'],
      ['marin', 'left', 'ideographic', 'ideographic'],
    ];
    for (const [anchor, align, baseline, expected] of cases) {
      renderer.setAttributes({ fill: '#111', textAnchor: anchor, dominantBaseline: baseline });
      renderer.text('x', 0, 0);
      if (anchor !== 'marin') expect(rec.ctx.textAlign).toBe(align);
      expect(rec.ctx.textBaseline).toBe(expected);
    }
  });

  it('text：给了 stroke 时文字也描边（strokeText），不是只填', () => {
    renderer.setAttributes({ stroke: '#000', strokeWidth: 1, textAnchor: 'start', dominantBaseline: 'auto' });
    renderer.text('x', 1, 2);

    expect(rec.ctx.strokeText).toHaveBeenCalledWith('x', 1, 2);
    expect(rec.ctx.fillText).not.toHaveBeenCalled();
  });

  it('text：没给 textAnchor / dominantBaseline 时不碰 ctx 的对齐设置', () => {
    renderer.setAttributes({ fill: '#111' });
    renderer.text('x', 0, 0);

    expect(rec.ctx.fillText).toHaveBeenCalledWith('x', 0, 0);
    // 保留上下文里的现状，而不是写成 undefined
    expect(rec.ctx.textAlign).toBe('start');
    expect(rec.ctx.textBaseline).toBe('alphabetic');
  });

  it('image：图像源直接 drawImage；字符串地址不在这里处理', () => {
    const src = document.createElement('canvas');
    renderer.image(src, 5, 6, 7, 8);
    expect(rec.ctx.drawImage).toHaveBeenCalledWith(src, 5, 6, 7, 8);

    vi.clearAllMocks();
    renderer.image('https://example.com/a.png', 0, 0, 1, 1);
    expect(rec.ctx.drawImage).not.toHaveBeenCalled();
  });
});

describe('填充与描边的属性映射', () => {
  it('fill 与 stroke 各自独立，不会互相顶掉', () => {
    renderer.setAttributes({ fill: '#abc', stroke: '#def', strokeWidth: 3 });
    renderer.rect(0, 0, 5, 5);

    expect(rec.ctx.fill).toHaveBeenCalledTimes(1);
    expect(rec.ctx.stroke).toHaveBeenCalledTimes(1);
    expect(rec.ctx.fillStyle).toBe('#abc');
    expect(rec.ctx.strokeStyle).toBe('#def');
    expect(rec.ctx.lineWidth).toBe(3);
  });

  it("值为 'none' / 未给 / 不是字符串时都不画", () => {
    renderer.setAttributes({ fill: 'none', stroke: 'none' });
    renderer.rect(0, 0, 5, 5);
    expect(rec.ctx.fill).not.toHaveBeenCalled();
    expect(rec.ctx.stroke).not.toHaveBeenCalled();

    renderer.setAttributes({ fill: 5 });
    renderer.rect(0, 0, 5, 5);
    expect(rec.ctx.fill).not.toHaveBeenCalled();
  });

  it('描边的六项属性逐个落到 ctx 上', () => {
    renderer.setAttributes({
      stroke: '#000',
      strokeWidth: 2,
      strokeLinecap: 'round',
      strokeLinejoin: 'bevel',
      strokeMiterlimit: 4,
      strokeDashoffset: 1.5,
      strokeDasharray: '4, 2',
    });
    renderer.rect(0, 0, 5, 5);

    expect(rec.ctx.lineWidth).toBe(2);
    expect(rec.ctx.lineCap).toBe('round');
    expect(rec.ctx.lineJoin).toBe('bevel');
    expect(rec.ctx.miterLimit).toBe(4);
    expect(rec.ctx.lineDashOffset).toBe(1.5);
    expect(rec.ctx.setLineDash).toHaveBeenCalledWith([4, 2]);
  });

  it('虚线数组只在字符串变化时重新解析', () => {
    renderer.setAttributes({ stroke: '#000', strokeDasharray: '4, 2' });
    renderer.rect(0, 0, 1, 1);
    renderer.rect(0, 0, 1, 1);

    const first = rec.ctx.setLineDash.mock.calls[0][0];
    const second = rec.ctx.setLineDash.mock.calls[1][0];
    // 同一串复用同一个数组：每帧每个节点都 split 一遍是白给
    expect(second).toBe(first);
    expect(first).toEqual([4, 2]);

    renderer.setAttributes({ stroke: '#000', strokeDasharray: '1,1' });
    renderer.rect(0, 0, 1, 1);
    expect(rec.ctx.setLineDash).toHaveBeenLastCalledWith([1, 1]);
  });

  it('globalCompositeOperation 只在给了字符串时写', () => {
    renderer.setAttributes({ fill: '#000', globalCompositeOperation: 'multiply' });
    renderer.rect(0, 0, 1, 1);
    expect(rec.ctx.globalCompositeOperation).toBe('multiply');
  });

  it('opacity 与 fillOpacity 相乘（与 SVG 同一套语义），都没有时回到 1', () => {
    renderer.setAttributes({ fill: '#000', fillOpacity: 0.5, opacity: 0.5 });
    renderer.rect(0, 0, 1, 1);
    expect(rec.ctx.globalAlpha).toBe(0.25);

    renderer.setAttributes({ fill: '#000', opacity: 0.4 });
    renderer.rect(0, 0, 1, 1);
    expect(rec.ctx.globalAlpha).toBe(0.4);

    renderer.setAttributes({ fill: '#000' });
    renderer.rect(0, 0, 1, 1);
    expect(rec.ctx.globalAlpha).toBe(1);
  });

  it('图片也吃整体透明度', () => {
    renderer.setAttributes({ opacity: 0.3 });
    renderer.image(document.createElement('canvas'), 0, 0, 1, 1);
    expect(rec.ctx.globalAlpha).toBe(0.3);
  });
});

describe('路径与裁剪的 Path2D 复用', () => {
  it('给了来源就用它缓存的 Path2D，不再解析字符串', () => {
    const cached = new Path2DStub('M0 0');
    const source = { path2d: vi.fn(() => cached as unknown as Path2D) };
    renderer.setAttributes({ fill: '#000' });

    renderer.path('M0 0', source);

    expect(source.path2d).toHaveBeenCalledTimes(1);
    expect(rec.ctx.fill).toHaveBeenCalledWith(cached);
  });

  it('共用的裁剪只解析一次；同一个 id 换了路径才重建', () => {
    const draw = (path: string) => {
      renderer.clear();
      renderer.clipPath({ id: 'plot', path });
      renderer.setAttributes({ fill: '#000', clipPath: 'url(#plot)' });
      renderer.rect(0, 0, 1, 1);
      renderer.rect(0, 0, 1, 1);
    };

    draw('M0 0H10V10Z');
    draw('M0 0H10V10Z');
    const sameAcrossFrames = rec.ctx.clip.mock.calls.map((c) => c[0]);
    expect(new Set(sameAcrossFrames).size).toBe(1);

    draw('M0 0H20V20Z');
    const last = rec.ctx.clip.mock.calls.at(-1)![0] as Path2DStub;
    expect(last).not.toBe(sameAcrossFrames[0]);
    expect(last.path).toBe('M0 0H20V20Z');
  });

  it('连续两帧没人登记的裁剪 / 渐变被回收，不再生效', () => {
    renderer.clipPath({ id: 'gone', path: 'M0 0H10V10Z' });
    renderer.gradient({ id: 'gone-g', type: 'linear', direction: [0, 0, 1, 0], stops: [[0, '#000']] });
    renderer.clear();
    renderer.clear();

    renderer.setAttributes({ fill: '#abc' });
    renderer.rect(0, 0, 1, 1);
    renderer.setAttributes({ fill: 'url(#gone-g)', clipPath: 'url(#gone)' });
    renderer.rect(0, 0, 1, 1);

    expect(rec.ctx.clip).not.toHaveBeenCalled();
    expect(rec.ctx.fillStyle).toBe('#abc');
  });

  it('留一帧余量：上一帧登记过的定义，这一帧先画引用它的节点也找得到', () => {
    renderer.clipPath({ id: 'late', path: 'M0 0H10V10Z' });
    renderer.clear();

    renderer.setAttributes({ fill: '#000', clipPath: 'url(#late)' });
    renderer.rect(0, 0, 1, 1);

    expect(rec.ctx.clip).toHaveBeenCalledTimes(1);
  });
});

describe('渐变与裁剪', () => {
  it('注册过的渐变会成为 fillStyle，色标逐条加上去', () => {
    renderer.gradient({
      id: 'g1',
      type: 'linear',
      direction: [0, 0, 200, 0],
      stops: [
        [0, '#000'],
        [1, '#fff'],
      ],
    });
    renderer.setAttributes({ fill: 'url(#g1)' });
    renderer.rect(0, 0, 10, 10);

    expect(rec.linear.addColorStop).toHaveBeenCalledTimes(2);
    expect(rec.ctx.fillStyle).toBe(rec.linear);
  });

  it('径向渐变走 createRadialGradient', () => {
    renderer.gradient({
      id: 'g2',
      type: 'radial',
      direction: [0.5, 0.5, 0, 0.5, 0.5, 0.5],
      stops: [
        [0, '#000'],
        [1, '#fff'],
      ],
    });
    renderer.setAttributes({ fill: 'url(#g2)' });
    renderer.rect(0, 0, 10, 10);

    expect(rec.radial.addColorStop).toHaveBeenCalledTimes(2);
    expect(rec.ctx.fillStyle).toBe(rec.radial);
  });

  it('引用未注册的渐变时保留上一次的样式，不当成颜色字符串写进去', () => {
    renderer.setAttributes({ fill: '#123' });
    renderer.rect(0, 0, 1, 1);
    expect(rec.ctx.fillStyle).toBe('#123');

    renderer.setAttributes({ fill: 'url(#nope)' });
    renderer.rect(0, 0, 1, 1);
    expect(rec.ctx.fillStyle).toBe('#123');
  });

  it('注册过的裁剪路径会剪一次，未注册或不带 url() 的不剪', () => {
    renderer.clipPath({ id: 'c1', path: 'M0 0 L10 0 L10 10 Z' });
    renderer.setAttributes({ fill: '#000', clipPath: 'url(#c1)' });
    renderer.rect(0, 0, 20, 20);

    expect(rec.ctx.clip).toHaveBeenCalledTimes(1);
    const arg = rec.ctx.clip.mock.calls[0][0] as Path2DStub;
    expect(arg.path).toBe('M0 0 L10 0 L10 10 Z');

    vi.clearAllMocks();
    renderer.setAttributes({ fill: '#000', clipPath: 'url(#nope)' });
    renderer.rect(0, 0, 20, 20);
    expect(rec.ctx.clip).not.toHaveBeenCalled();

    renderer.setAttributes({ fill: '#000', clipPath: 'c1' });
    renderer.rect(0, 0, 20, 20);
    expect(rec.ctx.clip).not.toHaveBeenCalled();
  });
});

describe('构造与尺寸', () => {
  it('拿不到 2d 上下文时直接抛错，而不是留一个画不出东西的渲染器', () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    expect(() => new CanvasRenderer({ width: 10, height: 10 })).toThrow(/CanvasRenderingContext2D is not defined/);
  });

  it('位图按 devicePixelRatio 放大，样式仍是逻辑尺寸；dpr 为 0 时退回 1', () => {
    const original = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
    try {
      Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
      const hd = new CanvasRenderer({ width: 200, height: 100 });
      expect(hd.el.width).toBe(400);
      expect(hd.el.height).toBe(200);
      expect(hd.el.style.width).toBe('200px');

      Object.defineProperty(window, 'devicePixelRatio', { value: 0, configurable: true });
      const plain = new CanvasRenderer({ width: 200, height: 100 });
      expect(plain.el.width).toBe(200);
      expect(plain.el.height).toBe(100);
    } finally {
      if (original) Object.defineProperty(window, 'devicePixelRatio', original);
    }
  });

  it('resize 重设位图并重新 scale，clear 清的是位图范围', () => {
    renderer.resize({ width: 300, height: 150 });
    expect(renderer.el.width).toBe(300);
    expect(renderer.el.height).toBe(150);
    expect(renderer.getSize()).toEqual({ width: 300, height: 150 });

    vi.clearAllMocks();
    renderer.clear();
    expect(rec.ctx.clearRect).toHaveBeenCalledWith(0, 0, 300, 150);
  });

  it('setTransform 走的是 ctx.transform（叠加，不是覆盖）', () => {
    renderer.setTransform(1, 0, 0, 1, 5, 6);
    expect(rec.ctx.transform).toHaveBeenCalledWith(1, 0, 0, 1, 5, 6);
  });
});
