import { afterEach, describe, expect, it, vi } from 'vitest';

// 每个方法都记一笔：Renderer.draw 是按 shape.command 派发的，靠这个看走了哪一条
const canvasCalls: string[] = [];
const record = (name: string) => (): void => {
  canvasCalls.push(name);
};

vi.mock('@weiliang0121/rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    viewMatrix = [1, 0, 0, 1, 0, 0];
    resize() {}
    dispose() {}
    clear = () => canvasCalls.push('clear');
    save = () => canvasCalls.push('save');
    restore = () => canvasCalls.push('restore');
    setTransform = record('transform');
    setAttributes = record('attrs');
    line = record('line');
    path = record('path');
    rect = record('rect');
    circle = record('circle');
    text = record('text');
    image = record('image');
    gradient = record('gradient');
    clipPath = record('clip');
  },
}));
vi.mock('@weiliang0121/rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    viewMatrix = [1, 0, 0, 1, 0, 0];
    resize() {}
    dispose() {}
    clear() {}
  },
}));

const { App, Node, Group, Layer, Graphics } = await import('../src/main');
const { Shape } = await import('../src/core/shape');
const { serialize } = await import('../src/serialization');
const { imageLoader } = await import('../src/core/image-loader');
const { EventTarget } = await import('../src/events/target');
const { CircleShape } = await import('../src/shapes/circle');
const { ImageShape } = await import('../src/shapes/image');

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('形状的「没事可做」分支', () => {
  it('基类 hit() 在没有包围盒时返回 false', () => {
    const shape = new Shape();
    // 构造函数会先给一个默认包围盒；这里把它拿掉，模拟「还没 build 过」
    (shape as unknown as { boundingBox: null }).boundingBox = null;

    expect(shape.hit([0, 0])).toBe(false);
  });

  it('circle 用半径判定命中（不是包围盒）', () => {
    const circle = new CircleShape();
    circle.from(0, 0, 10);

    // 包围盒的角落在圆外
    expect(circle.hit([9, 9])).toBe(false);
    expect(circle.hit([0, 0])).toBe(true);
  });
});

describe('Graphics：更细的分支', () => {
  it('find(deep) 能穿过三层', () => {
    const root = new Graphics();
    const a = new Group();
    const b = new Group();
    const leaf = new Graphics().setName('deep');
    root.add(a);
    a.add(b);
    b.add(leaf);

    expect(root.find('deep', true)).toBe(leaf);
  });

  it('remove 一个不是自己子节点时什么都不发生', () => {
    const parent = new Graphics();
    const stranger = new Graphics();

    expect(() => parent.remove(stranger)).not.toThrow();
    expect(parent.children).toHaveLength(0);
  });

  it('setName("") 把名字从索引里摘掉', () => {
    const parent = new Graphics();
    const child = new Graphics().setName('temp');
    parent.add(child);

    child.setName('');

    expect(parent.find('temp')).toBeNull();
  });

  it('autoNeedUpdate = false 时 translate / translateXY / rotate / scale 都不置脏', () => {
    const g = new Graphics();
    g.autoNeedUpdate = false;
    g.needUpdate = false;

    g.translate(1, 1);
    g.translateXY(2, 2);
    g.rotate(1);
    g.scale(2, 2);

    expect(g.needUpdate).toBe(false);
  });

  it('transform 进入 last 状态时仍把值写回节点', () => {
    const g = new Graphics();
    g.useTransform();
    g.transform!.duration(100).translate(10, 10);
    g.tick(0);
    // 越过终点：status 变 last，最后一次写入照样生效
    g.tick(1000);

    expect(Array.from(g.translation)).toEqual([10, 10]);
    expect(g.transform!.status).toBe('last');
  });
});

describe('Node：镜像变换后的世界包围盒', () => {
  it('scale(-1,-1) 之后四个角都要重新取 min/max', () => {
    const node = Node.create('rect');
    node.shape.from(0, 0, 10, 20);
    node.scale(-1, -1);
    node.translate(-100, -100);
    node.update();

    const box = node.getWorldBBox()!;

    expect([box.x, box.y, box.width, box.height]).toEqual([-110, -120, 10, 20]);
  });

  it('path 类型节点走精确命中（isPointInPath）而不是包围盒', () => {
    vi.stubGlobal(
      'Path2D',
      class {
        d: string;
        constructor(d: string) {
          this.d = d;
        }
      },
    );
    const calls: unknown[] = [];
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return {
            isPointInPath: () => {
              calls.push('path');
              return true;
            },
            isPointInStroke: () => false,
          };
        }
      },
    );

    const node = Node.create('path', { fill: 'red' });
    node.shape.from('M0 0 L10 0 L10 10 Z');
    node.update();

    expect(node.hit([5, 5])).toBe(node);
    expect(calls.length).toBeGreaterThan(0);
  });
});

describe('Layer：旋转之后四个角点都参与视口判定', () => {
  it('层旋转 30° 时视口内的节点留下、远处的剔除', () => {
    const layer = new Layer('rot30', 0, { width: 200, height: 200 });
    layer.rotate(Math.PI / 6);
    const inside = Node.create('rect', { fill: 'red' });
    inside.shape.from(10, 10, 20, 20);
    const far = Node.create('rect', { fill: 'red' });
    far.shape.from(900, 900, 20, 20);
    layer.add(far).add(inside);

    layer.updateMatrix();
    const drawSpy = vi.spyOn(layer.renderer, 'draw').mockImplementation(() => {});
    layer.draw();

    const queue = drawSpy.mock.calls[0][0];
    expect(queue).toContain(inside);
    expect(queue).not.toContain(far);
  });
});

describe('序列化：不可复原的东西不进快照', () => {
  it('没注册 from 参数的形状返回 null（不进 children）', () => {
    const app = new App({ width: 100, height: 100 });
    const layer = app.scene.getLayer('default')!;
    const node = Node.create('rect', { fill: 'red' });
    node.shapeType = 'hexagon';
    layer.add(node);

    expect(serialize([layer], 100, 100).layers[0].children).toHaveLength(0);

    app.dispose();
  });

  it('裸 Graphics（既不是 node 也不是 group）被跳过', () => {
    const app = new App({ width: 100, height: 100 });
    const layer = app.scene.getLayer('default')!;
    layer.add(new Graphics());

    expect(serialize([layer], 100, 100).layers[0].children).toHaveLength(0);

    app.dispose();
  });

  it('组里混着裸 Graphics 时只丢那一个', () => {
    const app = new App({ width: 100, height: 100 });
    const layer = app.scene.getLayer('default')!;
    const group = new Group();
    const rect = Node.create('rect', { fill: 'red' });
    rect.shape.from(0, 0, 5, 5);
    group.add(rect);
    group.add(new Graphics());
    layer.add(group);

    const child = serialize([layer], 100, 100).layers[0].children[0] as unknown as { children: unknown[] };

    expect(child.children).toHaveLength(1);

    app.dispose();
  });

  it('options 全是 undefined 时快照里不带 options 键', () => {
    const app = new App({ width: 100, height: 100 });
    const layer = app.scene.getLayer('default')!;
    const node = Node.create('arc', { fill: 'red' });
    node.shape.from(10, 0, Math.PI, 1);
    layer.add(node);

    const json = serialize([layer], 100, 100).layers[0].children[0] as unknown as { options?: unknown };

    expect(json.options).toBeUndefined();

    app.dispose();
  });
});

describe('EventTarget：off 的 capture 前缀与空 emitter', () => {
  it('off 带 capture 选项时摘的是 capture- 前缀的监听', () => {
    const target = new EventTarget();
    const fn = vi.fn();
    target.on('click', fn, { capture: true });

    target.off('click', fn, { capture: true });
    target.emit('capture-click');

    expect(fn).not.toHaveBeenCalled();
  });

  it('没有 emitter 时 listeners / eventNames 返回空数组', () => {
    const target = new EventTarget();

    expect(target.eventNames()).toEqual([]);
    expect(target.listeners('x')).toEqual([]);
  });
});

describe('Renderer.draw：按 command 派发', () => {
  const calls = canvasCalls;

  it('line / path 走各自的绘制函数', () => {
    calls.length = 0;
    const layer = new Layer('d', 0, { width: 100, height: 100 });
    const line = Node.create('line', { stroke: 'black' });
    line.shape.from(0, 0, 10, 10);
    line.update();
    const path = Node.create('path', { fill: 'red' });
    path.shape.from('M0 0 L10 0 L10 10 Z');
    path.update();

    layer.renderer.draw([line, path]);

    expect(calls).toContain('line');
    expect(calls).toContain('path');
  });

  it('未知 command 不调用任何绘制函数（也不抛）', () => {
    calls.length = 0;
    const layer = new Layer('d', 0, { width: 100, height: 100 });
    const node = Node.create('rect', { fill: 'red' });
    node.shape.command = 'hexagon' as never;
    node.update();

    expect(() => layer.renderer.draw([node])).not.toThrow();
    expect(calls).not.toContain('rect');
  });
});

describe('App：autoResize 与导出的边界', () => {
  it('cfg 不给宽高时容器用 800×600', () => {
    const app = new App({} as never);
    const host = document.createElement('div');
    app.mount(host);

    const wrapper = host.firstElementChild as HTMLElement;
    expect([wrapper.style.width, wrapper.style.height]).toEqual(['800px', '600px']);

    app.dispose();
  });

  it('autoResize 开启时挂载会监听容器，dispose 时断开', () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(public cb: (entries: { contentRect: { width: number; height: number } }[]) => void) {}
        observe = observe;
        disconnect = disconnect;
      },
    );
    const app = new App({ width: 100, height: 100, autoResize: true });
    const resize = vi.spyOn(app, 'resize').mockImplementation(() => {});
    let fire: ((entries: { contentRect: { width: number; height: number } }[]) => void) | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: (entries: { contentRect: { width: number; height: number } }[]) => void) {
          fire = cb;
        }
        observe = observe;
        disconnect = disconnect;
      },
    );
    app.mount(document.createElement('div'));

    expect(observe).toHaveBeenCalled();

    // 回调：空条目 → 不动；零尺寸 → 不动；有尺寸 → resize
    fire!([]);
    fire!([{ contentRect: { width: 0, height: 0 } }]);
    expect(resize).not.toHaveBeenCalled();

    fire!([{ contentRect: { width: 320, height: 240 } }]);
    expect(resize).toHaveBeenCalledWith(320, 240);

    app.dispose();
    expect(disconnect).toHaveBeenCalled();
  });

  it('toCanvas 拿不到 2D 上下文时给出明确错误', () => {
    const app = new App({ width: 10, height: 10 });
    vi.spyOn(app, 'render').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);

    expect(() => app.toCanvas()).toThrow('拿不到 2D 上下文');

    app.dispose();
  });

  it('toJSON 在 cfg 没给宽高时退回 800×600', () => {
    const app = new App({} as never);

    const json = app.toJSON();

    expect([json.width, json.height]).toEqual([800, 600]);

    app.dispose();
  });
});

describe('ImageShape：图源到位之后自动重建', () => {
  it('loader 回报之后 shape.source 变成图片、needUpdate 置脏', () => {
    const created: { onload: (() => void) | null; src: string }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        crossOrigin = '';
        src = '';
        constructor() {
          created.push(this as unknown as { onload: (() => void) | null; src: string });
        }
      },
    );

    imageLoader.clear();
    const shape = new ImageShape();
    const src = 'shape-' + Math.random();
    shape.from(src, 0, 0, 10, 10);
    shape.needUpdate = false;

    // Image 的就绪回调在 loader 里挂着，手动触发
    created[created.length - 1].onload!();

    expect(shape.source).not.toBeNull();
    expect(shape.needUpdate).toBe(true);

    imageLoader.clear();
  });
});

describe('imageLoader：加载完成的三个副作用', () => {
  it('onload 之后 source 就位、ready 置真、监听器各跑一次', () => {
    const created: { onload: (() => void) | null; src: string }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        crossOrigin = '';
        src = '';
        constructor() {
          created.push(this as unknown as { onload: (() => void) | null; src: string });
        }
      },
    );

    imageLoader.clear();
    const onChange = vi.fn();
    const unsubscribe = imageLoader.subscribe(onChange);
    const ready = vi.fn();

    const src = 'probe-' + Math.random();
    expect(imageLoader.has(src)).toBe(false);
    imageLoader.load(src, ready);
    expect(imageLoader.get(src)).toBeNull();

    created[created.length - 1].onload!();

    expect(imageLoader.has(src)).toBe(true);
    expect(imageLoader.get(src)).not.toBeNull();
    expect(ready).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledTimes(1);

    // 已就绪之后再加监听器不会再被排队
    const late = vi.fn();
    imageLoader.load(src, late);
    expect(late).not.toHaveBeenCalled();

    unsubscribe();
    imageLoader.clear();
  });
});
