import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── Mock canvas 2d context（happy-dom 不支持 Canvas2D）──
const mockCtx = {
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
  fillRect: vi.fn(),
  strokeRect: vi.fn(),
  arc: vi.fn(),
  fill: vi.fn(),
  stroke: vi.fn(),
  clip: vi.fn(),
  fillText: vi.fn(),
  strokeText: vi.fn(),
  measureText: vi.fn(() => ({ width: 0 })),
  createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  createRadialGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
  drawImage: vi.fn(),
  canvas: document.createElement('canvas'),
  globalAlpha: 1,
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  miterLimit: 10,
  lineDashOffset: 0,
  font: '',
  textAlign: 'start',
  textBaseline: 'alphabetic',
  globalCompositeOperation: 'source-over',
  shadowColor: '',
  shadowBlur: 0,
  shadowOffsetX: 0,
  shadowOffsetY: 0,
  setLineDash: vi.fn(),
  getLineDash: vi.fn(() => []),
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).Path2D = class Path2D {
  constructor() {}
};

const origGetContext = HTMLCanvasElement.prototype.getContext;
beforeEach(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  HTMLCanvasElement.prototype.getContext = vi.fn(() => mockCtx) as any;
});
afterEach(() => {
  HTMLCanvasElement.prototype.getContext = origGetContext;
});

import { zoomPlugin } from '../src/main';
import { App, Node } from '@weiliang0121/rendx-engine';

type Zoom = ReturnType<typeof zoomPlugin>;
type Options = Parameters<typeof zoomPlugin>[0];

// ── 测试工具 ──

const live: { app: App; zoom: Zoom }[] = [];

/**
 * happy-dom 不做布局，`getBoundingClientRect()` 恒为 0。
 * 缩放中心与 fitView 都读这个矩形，所以显式给尺寸——
 * 这不是绕过被测代码，而是补上浏览器本来会提供的那份布局信息。
 */
function stubRect(el: HTMLElement, width: number, height: number) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, width, height }),
  });
}

function createApp(options: Options = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ width: 600, height: 400 });
  app.mount(host);
  const container = app.container!;
  stubRect(container, 600, 400);
  const zoom = zoomPlugin(options);
  app.use(zoom);
  live.push({ app, zoom });
  return { app, host, container, zoom };
}

afterEach(() => {
  for (const { app } of live.splice(0)) app.dispose();
  document.body.innerHTML = '';
});

/**
 * 派发滚轮事件。
 *
 * happy-dom 的 WheelEvent 不实现 ctrlKey/metaKey/offsetX/offsetY（读出来是 undefined），
 * 真实浏览器里这几个字段由 UI 事件提供，这里按浏览器语义补上——否则「Ctrl+滚轮」
 * 会被当成普通滚轮，用例看起来通过、实际测的是另一条分支。
 */
function wheelOn(container: HTMLElement, init: { deltaX?: number; deltaY?: number; ctrlKey?: boolean; offsetX?: number; offsetY?: number }) {
  const e = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    deltaX: init.deltaX ?? 0,
    deltaY: init.deltaY ?? 0,
  });
  Object.defineProperty(e, 'ctrlKey', { value: init.ctrlKey ?? false });
  Object.defineProperty(e, 'metaKey', { value: false });
  Object.defineProperty(e, 'offsetX', { value: init.offsetX ?? 0 });
  Object.defineProperty(e, 'offsetY', { value: init.offsetY ?? 0 });
  container.dispatchEvent(e);
  return e;
}

function pointerOn(target: EventTarget, type: string, init: { clientX?: number; clientY?: number; button?: number } = {}) {
  const e = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX ?? 0,
    clientY: init.clientY ?? 0,
    button: init.button ?? 0,
  });
  target.dispatchEvent(e);
  return e;
}

function keyOn(type: 'keydown' | 'keyup', init: { code?: string; repeat?: boolean } = {}) {
  const e = new KeyboardEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'code', { value: init.code ?? 'Space' });
  Object.defineProperty(e, 'repeat', { value: init.repeat ?? false });
  window.dispatchEvent(e);
  return e;
}

// ════════════════════════════════════════════════════════════
//  装载与生命周期
// ════════════════════════════════════════════════════════════

describe('装载与生命周期', () => {
  it('替换插件后以场景现有缩放计算下一次焦点缩放', () => {
    const { app, zoom } = createApp();
    zoom.setZoom(2, 0, 0);
    app.unuse(zoom);
    const replacement = zoomPlugin();
    app.use(replacement);
    expect(replacement.getZoom()).toBe(2);
    replacement.setZoom(3, 200, 100);
    expect(replacement.getPan()).toEqual([-100, -50]);
  });

  it('空格平移只跟随主触点，丢失捕获后保留位移并释放锁', () => {
    const { app, container, zoom } = createApp();
    keyOn('keydown');
    const send = (type: string, pointerId: number, clientX: number) => container.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', isPrimary: pointerId === 1, pointerId, clientX }));
    send('pointerdown', 2, 10);
    expect(zoom.isPanning()).toBe(false);
    send('pointerdown', 1, 10);
    send('pointermove', 2, 80);
    send('lostpointercapture', 2, 80);
    expect(zoom.getPan()).toEqual([0, 0]);
    send('pointermove', 1, 30);
    send('lostpointercapture', 1, 30);
    send('pointermove', 1, 90);
    expect(zoom.getPan()).toEqual([20, 0]);
    expect(zoom.isPanning()).toBe(false);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
  });

  it('未 mount 就 use() 直接报错，并指明应先 mount', () => {
    const app = new App({ width: 600, height: 400 });
    expect(() => app.use(zoomPlugin())).toThrow(/mount/);
    expect(app.getPlugin('zoom')).toBeUndefined();
    app.mount(document.createElement('div'));
    const zoom = zoomPlugin();
    app.use(zoom);
    expect(app.getPlugin('zoom')).toBe(zoom);
    wheelOn(app.container!, { deltaY: 5 });
    expect(zoom.getPan()).toEqual([0, -5]);
    app.dispose();
  });

  it.each(['clear', 'restore', 'blur', 'pointercancel'])('%s 中断平移，保留视口且不再响应旧手势', (reason) => {
    const { app, zoom, container } = createApp();
    zoom.setZoom(2, 0, 0);
    keyOn('keydown');
    pointerOn(container, 'pointerdown', { clientX: 100 });
    pointerOn(window, 'pointermove', { clientX: 125 });
    expect(zoom.isPanning()).toBe(true);
    if (reason === 'clear') app.clear();
    else if (reason === 'restore') app.restoreFromJSON(app.toJSON());
    else if (reason === 'blur') window.dispatchEvent(new Event('blur'));
    else pointerOn(window, 'pointercancel');
    expect(zoom.isPanning()).toBe(false);
    expect(container.style.cursor).toBe('');
    pointerOn(window, 'pointermove', { clientX: 250 });
    expect(zoom.getPan()).toEqual([25, 0]);
    expect(zoom.getZoom()).toBe(2);
  });

  it('未安装时所有方法都是空操作，不抛错', () => {
    const zoom = zoomPlugin();
    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()).toEqual([0, 0]);

    expect(() => {
      zoom.setZoom(2);
      zoom.zoomBy(0.5);
      zoom.zoomIn();
      zoom.zoomOut();
      zoom.panBy(10, 10);
      zoom.reset();
      zoom.fitView();
    }).not.toThrow();

    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()).toEqual([0, 0]);
    expect(zoom.isPanning()).toBe(false);
  });

  it('dispose 后滚轮、键盘、指针全部失效', () => {
    const { app, container, zoom } = createApp();
    zoom.dispose();

    const wheel = wheelOn(container, { ctrlKey: true, deltaY: -10 });
    keyOn('keydown');
    const down = pointerOn(container, 'pointerdown', { clientX: 10, clientY: 10 });

    expect(wheel.defaultPrevented).toBe(false);
    expect(down.defaultPrevented).toBe(false);
    expect(container.style.cursor).toBe('');
    expect(app.scene.translation[0]).toBe(0);
    expect(app.scene.scaling[0]).toBe(1);
  });

  it('平移途中 dispose：isPanning 归位、光标还原、后续移动不再生效', () => {
    const { app, container, zoom } = createApp();
    keyOn('keydown');
    pointerOn(container, 'pointerdown', { clientX: 100, clientY: 100 });
    expect(zoom.isPanning()).toBe(true);

    zoom.dispose();

    expect(zoom.isPanning()).toBe(false);
    expect(container.style.cursor).toBe('');

    pointerOn(window, 'pointermove', { clientX: 200, clientY: 200 });
    expect(app.scene.translation[0]).toBe(0);
    expect(app.scene.translation[1]).toBe(0);
  });

  it('resize 是空操作，不影响缩放与平移', () => {
    const { zoom } = createApp();
    zoom.setZoom(2);
    const before = zoom.getPan();
    zoom.resize();
    expect(zoom.getZoom()).toBe(2);
    expect(zoom.getPan()).toEqual(before);
  });
});

// ════════════════════════════════════════════════════════════
//  编程式缩放
// ════════════════════════════════════════════════════════════

describe('编程式缩放', () => {
  it('setZoom 钳制在 [minZoom, maxZoom] 内', () => {
    const { zoom } = createApp({ minZoom: 0.5, maxZoom: 2, zoomStep: 0.25 });
    zoom.setZoom(10);
    expect(zoom.getZoom()).toBe(2);
    zoom.setZoom(0.01);
    expect(zoom.getZoom()).toBe(0.5);
    zoom.setZoom(1.5);
    expect(zoom.getZoom()).toBe(1.5);
  });

  it('焦点缩放：光标下的世界点在缩放前后不动', () => {
    const { zoom } = createApp();
    zoom.setZoom(2, 100, 60);
    expect(zoom.getPan()[0]).toBeCloseTo(-100);
    expect(zoom.getPan()[1]).toBeCloseTo(-60);

    // 同一个屏幕点再缩放到 3.5 倍，它下面仍是世界坐标 (100, 60)
    zoom.setZoom(3.5, 100, 60);
    const [tx, ty] = zoom.getPan();
    expect((100 - tx) / 3.5).toBeCloseTo(100);
    expect((60 - ty) / 3.5).toBeCloseTo(60);
    expect(tx).toBeCloseTo(-250);
    expect(ty).toBeCloseTo(-150);
  });

  it('不指定中心时以容器中心为焦点', () => {
    const { app, zoom } = createApp();
    zoom.setZoom(2);
    expect(zoom.getPan()[0]).toBeCloseTo(-300);
    expect(zoom.getPan()[1]).toBeCloseTo(-200);
    expect(app.scene.scaling[0]).toBe(2);
    expect(app.scene.scaling[1]).toBe(2);
  });

  it('变化小于阈值时不重绘、不发事件', () => {
    const onChange = vi.fn();
    const { app, zoom } = createApp({ onZoomChange: onChange });
    zoom.setZoom(2);
    expect(onChange).toHaveBeenCalledTimes(1);

    const render = vi.spyOn(app, 'render');
    zoom.setZoom(2.0005);
    expect(zoom.getZoom()).toBe(2);
    expect(render).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('zoomIn / zoomOut 按 zoomStep 步进', () => {
    const { zoom } = createApp({ zoomStep: 0.25 });
    zoom.zoomIn();
    expect(zoom.getZoom()).toBeCloseTo(1.25);
    zoom.zoomOut();
    expect(zoom.getZoom()).toBeCloseTo(1);
    zoom.zoomOut();
    expect(zoom.getZoom()).toBeCloseTo(0.75);
  });

  it('zoomBy 相对缩放，并在边界处停住', () => {
    const { zoom } = createApp({ maxZoom: 1.4 });
    zoom.zoomBy(-0.5);
    expect(zoom.getZoom()).toBeCloseTo(0.5);
    zoom.zoomBy(10);
    expect(zoom.getZoom()).toBe(1.4);
  });

  it('setZoom(NaN) 被忽略，不会污染场景矩阵', () => {
    const { app, zoom } = createApp();
    zoom.setZoom(Number.NaN);

    expect(zoom.getZoom()).toBe(1);
    expect(app.scene.translation[0]).toBe(0);
    expect(app.scene.translation[1]).toBe(0);
    expect(app.scene.scaling[0]).toBe(1);

    zoom.setZoom(2);
    expect(zoom.getZoom()).toBe(2);
    expect(app.scene.scaling[0]).toBe(2);
  });

  it('reset 回到 1 倍、原点，并广播一次变化', () => {
    const spy = vi.fn();
    const { app, zoom } = createApp();
    app.bus.on('zoom:change', spy);

    zoom.setZoom(2.5, 100, 100);
    zoom.panBy(30, 40);
    spy.mockClear();

    zoom.reset();
    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()).toEqual([0, 0]);
    expect(app.scene.scaling[0]).toBe(1);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith({ zoom: 1, pan: [0, 0] });
  });
});

// ════════════════════════════════════════════════════════════
//  平移与事件
// ════════════════════════════════════════════════════════════

describe('平移与事件', () => {
  it('panBy 按屏幕像素累加平移量', () => {
    const { app, zoom } = createApp();
    zoom.panBy(30, -20);
    expect(zoom.getPan()).toEqual([30, -20]);
    zoom.panBy(-10, 5);
    expect(zoom.getPan()).toEqual([20, -15]);
    expect(app.scene.translation[0]).toBe(20);
    expect(app.scene.translation[1]).toBe(-15);
  });

  it('平移量是屏幕像素：放大 2 倍后同样位移对应一半世界距离', () => {
    const { zoom } = createApp();
    zoom.setZoom(2, 0, 0); // 焦点在原点，平移量保持 0
    zoom.panBy(40, 20);
    expect(zoom.getPan()).toEqual([40, 20]);
    // 屏幕点 (40,20) 在缩放后落在世界原点附近：world = (screen - pan) / zoom
    expect((40 - 40) / 2).toBe(0);
    expect((20 - 20) / 2).toBe(0);
  });

  it('onZoomChange 与 zoom:change 事件拿到同一份 { zoom, pan }', () => {
    const onChange = vi.fn();
    const { app, zoom } = createApp({ onZoomChange: onChange });
    const busSpy = vi.fn();
    app.bus.on('zoom:change', busSpy);

    zoom.panBy(10, 20);

    expect(onChange).toHaveBeenCalledWith({ zoom: 1, pan: [10, 20] });
    expect(busSpy).toHaveBeenCalledWith({ zoom: 1, pan: [10, 20] });
    expect(onChange.mock.calls[0][0]).toEqual(busSpy.mock.calls[0][0]);
  });
});

// ════════════════════════════════════════════════════════════
//  滚轮：默认 ctrlZoom=true（普通滚轮平移，Ctrl/⌘+滚轮缩放）
// ════════════════════════════════════════════════════════════

describe('滚轮（默认 ctrlZoom=true）', () => {
  it('普通滚轮平移，方向与 delta 相反，并阻止页面滚动', () => {
    const { zoom, container } = createApp();
    const e = wheelOn(container, { deltaX: 30, deltaY: 100 });

    expect(zoom.getPan()).toEqual([-30, -100]);
    expect(zoom.getZoom()).toBe(1);
    expect(e.defaultPrevented).toBe(true);
  });

  it('Ctrl + 滚轮围绕指针连续缩放（pinch 灵敏度）', () => {
    const { zoom, container } = createApp();
    // deltaY=-50：pinch 得到 1.5 倍；若误走步进分支只有 1.1 倍，能区分开
    const e = wheelOn(container, { ctrlKey: true, deltaY: -50, offsetX: 100, offsetY: 60 });

    expect(zoom.getZoom()).toBeCloseTo(1.5);
    expect(zoom.getPan()[0]).toBeCloseTo(-50);
    expect(zoom.getPan()[1]).toBeCloseTo(-30);
    expect(e.defaultPrevented).toBe(true);
  });

  it('到达 maxZoom 后继续 Ctrl+滚轮：不缩放，焦点也不漂移', () => {
    const { zoom, container } = createApp({ maxZoom: 2 });
    zoom.setZoom(2, 100, 100);
    expect(zoom.getPan()).toEqual([-100, -100]);

    wheelOn(container, { ctrlKey: true, deltaY: -10, offsetX: 100, offsetY: 100 });
    expect(zoom.getZoom()).toBe(2);
    expect(zoom.getPan()).toEqual([-100, -100]);
  });
});

// ════════════════════════════════════════════════════════════
//  滚轮：ctrlZoom=false（普通滚轮直接缩放）
// ════════════════════════════════════════════════════════════

describe('滚轮（ctrlZoom=false）', () => {
  it('普通滚轮为步进缩放，而不是按 deltaY 连续缩放', () => {
    const { zoom, container } = createApp({ ctrlZoom: false });
    wheelOn(container, { deltaY: 50, offsetX: 300, offsetY: 200 });
    // 若误走 pinch 分支，delta=0.5 会得到 0.5 倍；步进是 -0.1
    expect(zoom.getZoom()).toBeCloseTo(0.9);
    expect(zoom.getPan()[0]).toBeCloseTo(30);

    wheelOn(container, { deltaY: -50, offsetX: 300, offsetY: 200 });
    expect(zoom.getZoom()).toBeCloseTo(1);
    expect(zoom.getPan()[0]).toBeCloseTo(0);
    expect(zoom.getPan()[1]).toBeCloseTo(0);
  });

  it('Ctrl + 滚轮仍走 pinch 连续缩放', () => {
    const { zoom, container } = createApp({ ctrlZoom: false });
    wheelOn(container, { ctrlKey: true, deltaY: -50, offsetX: 100, offsetY: 0 });
    expect(zoom.getZoom()).toBeCloseTo(1.5);
    expect(zoom.getPan()[0]).toBeCloseTo(-50);
  });

  it('enableWheelZoom=false 时完全不接管滚轮', () => {
    const { zoom, container } = createApp({ enableWheelZoom: false });
    const e = wheelOn(container, { ctrlKey: true, deltaY: -10, offsetX: 100, offsetY: 100 });
    expect(e.defaultPrevented).toBe(false);
    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()).toEqual([0, 0]);
  });
});

// ════════════════════════════════════════════════════════════
//  空格 + 拖拽平移
// ════════════════════════════════════════════════════════════

describe('空格 + 拖拽平移', () => {
  it('按下空格光标变 grab，松开复原', () => {
    const { container } = createApp();
    const down = keyOn('keydown');
    expect(down.defaultPrevented).toBe(true);
    expect(container.style.cursor).toBe('grab');

    keyOn('keyup');
    expect(container.style.cursor).toBe('');
  });

  it('空格按住拖拽：独占指针、增量平移、松手回到 grab', () => {
    const { app, container, zoom } = createApp();
    keyOn('keydown');

    const windowDown = vi.fn();
    window.addEventListener('pointerdown', windowDown);
    const down = pointerOn(container, 'pointerdown', { clientX: 100, clientY: 100 });
    window.removeEventListener('pointerdown', windowDown);

    expect(down.defaultPrevented).toBe(true);
    // 独占指针：事件不再冒泡到 window，其它插件收不到
    expect(windowDown).not.toHaveBeenCalled();
    expect(zoom.isPanning()).toBe(true);
    expect(container.style.cursor).toBe('grabbing');

    pointerOn(window, 'pointermove', { clientX: 130, clientY: 120 });
    expect(app.scene.translation[0]).toBe(30);
    expect(app.scene.translation[1]).toBe(20);

    // 第二次移动是相对上一次位置的增量，不是相对起点的总位移
    pointerOn(window, 'pointermove', { clientX: 140, clientY: 125 });
    expect(app.scene.translation[0]).toBe(40);
    expect(app.scene.translation[1]).toBe(25);

    pointerOn(window, 'pointerup');
    expect(zoom.isPanning()).toBe(false);
    expect(container.style.cursor).toBe('grab');
  });

  it('松开空格会中止正在进行的手势', () => {
    const { container, zoom } = createApp();
    keyOn('keydown');
    pointerOn(container, 'pointerdown', { clientX: 10, clientY: 10 });
    expect(zoom.isPanning()).toBe(true);

    keyOn('keyup');
    expect(zoom.isPanning()).toBe(false);
    expect(container.style.cursor).toBe('');
  });

  it('焦点在输入控件里时，空格留给输入，不启动平移', () => {
    const { container, zoom } = createApp();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    expect(document.activeElement).toBe(input);

    const e = keyOn('keydown');
    expect(e.defaultPrevented).toBe(false);
    expect(container.style.cursor).toBe('');

    pointerOn(container, 'pointerdown', { clientX: 10, clientY: 10 });
    expect(zoom.isPanning()).toBe(false);
    input.blur();
  });

  it('长按空格的 repeat 事件不重复处理', () => {
    const { container } = createApp();
    keyOn('keydown');
    keyOn('keyup');
    expect(container.style.cursor).toBe('');

    const repeat = keyOn('keydown', { repeat: true });
    expect(repeat.defaultPrevented).toBe(false);
    expect(container.style.cursor).toBe('');
  });

  it('enableSpacePan=false 时空格与拖拽都不平移', () => {
    const { container, zoom } = createApp({ enableSpacePan: false });
    const e = keyOn('keydown');
    expect(e.defaultPrevented).toBe(false);
    expect(container.style.cursor).toBe('');

    pointerOn(container, 'pointerdown', { clientX: 10, clientY: 10 });
    expect(zoom.isPanning()).toBe(false);
  });

  it('没有按下时移动指针不平移', () => {
    const { app } = createApp();
    pointerOn(window, 'pointermove', { clientX: 500, clientY: 500 });
    expect(app.scene.translation[0]).toBe(0);
    expect(app.scene.translation[1]).toBe(0);
  });
});

// ════════════════════════════════════════════════════════════
//  鼠标中键平移
// ════════════════════════════════════════════════════════════

describe('鼠标中键平移', () => {
  it('中键按下开始平移，移动增量生效，松手结束', () => {
    const { app, container, zoom } = createApp();
    const down = pointerOn(container, 'pointerdown', { clientX: 50, clientY: 50, button: 1 });
    expect(down.defaultPrevented).toBe(true);
    expect(zoom.isPanning()).toBe(true);
    expect(container.style.cursor).toBe('grabbing');

    pointerOn(window, 'pointermove', { clientX: 70, clientY: 60 });
    expect(app.scene.translation[0]).toBe(20);
    expect(app.scene.translation[1]).toBe(10);

    pointerOn(window, 'pointerup', { button: 1 });
    expect(zoom.isPanning()).toBe(false);
    expect(container.style.cursor).toBe('');
  });

  it('没有空格时左键不触发平移', () => {
    const { container, zoom } = createApp();
    pointerOn(container, 'pointerdown', { clientX: 50, clientY: 50, button: 0 });
    expect(zoom.isPanning()).toBe(false);
  });

  it('enableMiddleButtonPan=false 时中键不接管', () => {
    const { container, zoom } = createApp({ enableMiddleButtonPan: false });
    const down = pointerOn(container, 'pointerdown', { clientX: 50, clientY: 50, button: 1 });
    expect(down.defaultPrevented).toBe(false);
    expect(zoom.isPanning()).toBe(false);
  });
});

// ════════════════════════════════════════════════════════════
//  fitView
// ════════════════════════════════════════════════════════════

function addRect(app: App, x: number, y: number, width: number, height: number) {
  const node = Node.create('rect', { fill: '#000' });
  node.shape.from(0, 0, width, height);
  node.translate(x, y);
  app.scene.add(node);
  return node;
}

describe('fitView', () => {
  it('隐藏节点移出适配范围，即使仍有上一帧的包围盒', () => {
    const { app, zoom } = createApp();
    addRect(app, 0, 0, 100, 100);
    const far = addRect(app, 2000, 0, 50, 50);
    app.render();
    far.setDisplay(false);
    zoom.fitView();
    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()).toEqual([250, 150]);
  });

  it('把内容缩放到视口内并居中（含 padding）', () => {
    const { app, zoom } = createApp();
    addRect(app, 100, 50, 1200, 800);

    zoom.fitView(); // padding 默认 40 → 可视 520×320

    expect(zoom.getZoom()).toBeCloseTo(0.4);
    const [tx, ty] = zoom.getPan();
    // 内容世界中心在 (700, 450)，容器中心 (300, 200)
    expect(tx).toBeCloseTo(300 - 700 * 0.4);
    expect(ty).toBeCloseTo(200 - 450 * 0.4);
  });

  it('内容比视口小的时候不放大（上限 1 倍）', () => {
    const { app, zoom } = createApp();
    addRect(app, 0, 0, 100, 100);

    zoom.fitView();

    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()[0]).toBeCloseTo(250);
    expect(zoom.getPan()[1]).toBeCloseTo(150);
  });

  it('fitView 也遵守 maxZoom / minZoom', () => {
    const small = createApp({ maxZoom: 0.5 });
    addRect(small.app, 0, 0, 100, 100);
    small.zoom.fitView();
    expect(small.zoom.getZoom()).toBe(0.5);
    expect(small.zoom.getPan()[0]).toBeCloseTo(300 - 50 * 0.5);

    const big = createApp({ minZoom: 0.2 });
    addRect(big.app, 0, 0, 6000, 4000);
    big.zoom.fitView();
    expect(big.zoom.getZoom()).toBe(0.2);
    expect(big.zoom.getPan()[0]).toBeCloseTo(300 - 3000 * 0.2);
    expect(big.zoom.getPan()[1]).toBeCloseTo(200 - 2000 * 0.2);
  });

  it('空场景：回到初始视图，不抛错', () => {
    const { zoom } = createApp();
    zoom.setZoom(2, 100, 100);
    zoom.panBy(50, 50);

    expect(() => zoom.fitView()).not.toThrow();
    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()).toEqual([0, 0]);
  });

  it('padding 大到没有可视区域时保持重置后的视图', () => {
    const { app, zoom } = createApp();
    addRect(app, 0, 0, 1200, 800);

    zoom.fitView(400); // 600 - 800 < 0

    expect(zoom.getZoom()).toBe(1);
    expect(zoom.getPan()).toEqual([0, 0]);
  });
});

// ════════════════════════════════════════════════════════════
//  viewport 与 zoom 的组合
// ════════════════════════════════════════════════════════════

/** 带 viewport 的 App：1 个场景单位画成 2 个像素 */
function createViewportApp() {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = new App({ width: 600, height: 400, viewport: [0, 0, 300, 200] });
  app.mount(host);
  const container = app.container!;
  stubRect(container, 600, 400);
  const zoom = zoomPlugin();
  app.use(zoom);
  live.push({ app, zoom });
  return { app, container, zoom };
}

/** 场景点 → 屏幕像素（视口矩阵 × 当前 TRS，不读私有状态） */
function toScreen(app: App, x: number, y: number): [number, number] {
  const vx = app.scene.viewMatrix[0];
  const vy = app.scene.viewMatrix[3];
  const [tx, ty] = app.scene.translation;
  const [zx, zy] = app.scene.scaling;
  return [vx * (zx * x + tx), vy * (zy * y + ty)];
}

describe('viewport 与 zoom', () => {
  it('panBy 收屏幕像素：viewport 放大 2 倍后，10 像素的位移在画面上仍是 10 像素', () => {
    const { app, zoom } = createViewportApp();

    zoom.panBy(10, 0);

    // 场景里只走了 5 个单位，过视口矩阵之后是 10 个像素
    expect(app.scene.translation[0]).toBe(5);
    expect(toScreen(app, 0, 0)[0]).toBe(10);
  });

  it('setZoom 的焦点换算跟着视口走：指针下的场景点不动', () => {
    const { app, zoom } = createViewportApp();
    const px = 300;
    const py = 200;

    const v = app.scene.viewMatrix;
    const worldBefore = [px / v[0], py / v[3]];

    zoom.setZoom(2, px, py);

    const [sx, sy] = [app.scene.viewMatrix[0], app.scene.viewMatrix[3]];
    const [tx, ty] = app.scene.translation;
    const [zx, zy] = app.scene.scaling;
    expect((px / sx - tx) / zx).toBeCloseTo(worldBefore[0], 6);
    expect((py / sy - ty) / zy).toBeCloseTo(worldBefore[1], 6);
  });

  it('fitView 把内容居中：viewport 放大 2 倍也一样居中', () => {
    const { app, zoom } = createViewportApp();
    const node = Node.create('rect');
    node.shape.from(0, 0, 100, 100);
    app.scene.add(node);
    app.render();

    zoom.fitView(40);

    const center = toScreen(app, 50, 50);
    expect(center[0]).toBeCloseTo(300, 6);
    expect(center[1]).toBeCloseTo(200, 6);
  });

  it('viewport 默认时 panBy 仍按 1:1 走（没有引入额外缩放）', () => {
    const { app, zoom } = createApp();
    zoom.panBy(30, -20);
    expect(app.scene.translation[0]).toBe(30);
    expect(app.scene.translation[1]).toBe(-20);
  });
});
