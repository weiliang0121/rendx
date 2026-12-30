import { afterEach, describe, expect, it, vi } from 'vitest';

// 避开 OffscreenCanvas / Canvas2D 依赖：这里测的是 App 的编排，不是绘制结果
vi.mock('@weiliang0121/rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    resize() {}
    dispose() {}
    clear() {}
  },
}));
vi.mock('@weiliang0121/rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    resize() {}
    dispose() {}
    clear() {}
  },
}));

const { App, Node } = await import('../src/main');
const { imageLoader } = await import('../src/core/image-loader');

/**
 * App 的对外编排：层名、挂载、光标、rAF 链、导出与快照。
 *
 * 这些入口在真实页面里天天用，但都很薄，单测容易只覆盖「成功那一条」。
 * 这里把「重复调用」「装配不全」「插件参与快照」这些分支走掉。
 */

const makeApp = (cfg: Record<string, unknown> = {}) => new App({ width: 100, height: 60, ...cfg });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App：层名的装配', () => {
  it('cfg.layers 里写 default 不会建成第二个 default 层', () => {
    const app = makeApp({ layers: ['default', 'extra'] });

    expect(app.scene.getLayer('default')!.layerIndex).toBe(0);
    expect(app.scene.getLayer('extra')!.layerIndex).toBe(2);
    expect(app.scene.layers.filter((l) => l.layerName === 'default')).toHaveLength(1);

    app.dispose();
  });

  it('addLayer 重名时抛错', () => {
    const app = makeApp();

    expect(() => app.addLayer('default', 9)).toThrow('already exists');

    app.dispose();
  });

  it('addLayer 在已挂载时把 canvas 插到事件层之前', () => {
    const app = makeApp();
    const host = document.createElement('div');
    app.mount(host);

    const layer = app.addLayer('top', 40);

    expect(host.querySelectorAll('canvas')).toHaveLength(app.scene.layers.length);
    expect(layer.renderer.el.parentElement).toBe(host.firstElementChild);

    app.dispose();
    expect(host.childElementCount).toBe(0);
  });
});

describe('App：mount 的幂等与容器尺寸', () => {
  it('mount 两次只建一个容器', () => {
    const app = makeApp();
    const host = document.createElement('div');

    app.mount(host);
    app.mount(host);

    expect(host.childElementCount).toBe(1);

    app.dispose();
  });

  it('容器尺寸取自 cfg', () => {
    const app = makeApp({ width: 320, height: 240 });
    const host = document.createElement('div');
    app.mount(host);

    const wrapper = host.firstElementChild as HTMLElement;
    expect([wrapper.style.width, wrapper.style.height]).toEqual(['320px', '240px']);

    app.dispose();
  });
});

describe('App：光标', () => {
  it('挂载后 setCursor / resetCursor 改的是容器样式', () => {
    const app = makeApp();
    const host = document.createElement('div');
    app.mount(host);
    const wrapper = host.firstElementChild as HTMLElement;

    app.setCursor('grabbing');
    expect(wrapper.style.cursor).toBe('grabbing');

    app.resetCursor();
    expect(wrapper.style.cursor).toBe('');

    app.dispose();
  });

  it('没挂载时调用是空操作，不抛', () => {
    const app = makeApp();

    expect(() => app.setCursor('pointer')).not.toThrow();
    expect(() => app.resetCursor()).not.toThrow();

    app.dispose();
  });
});

describe('App：rAF 链', () => {
  it('帧内清场后只保留清场时新请求的帧', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const app = makeApp();
    const off = app.onFrame(() => {
      off();
      app.clear();
      app.requestRender();
    });
    app.requestRender();
    frames[0](16);
    expect(frames).toHaveLength(2);
    frames[1](32);
    expect(frames).toHaveLength(2);
    app.dispose();
  });

  it('在帧钩子中销毁后不再绘制或预约后续帧', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const app = makeApp();
    const draw = vi.spyOn(app.getLayer('default')!, 'draw');
    app.onFrame(() => {
      app.dispose();
      return true;
    });
    app.requestRender();
    frames[0](16);
    app.requestRender();
    expect(frames).toHaveLength(1);
    expect(draw).not.toHaveBeenCalled();
  });

  it('requestRender 只排一个帧，帧内又会重新排（还有脏层时）', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => {});

    const app = makeApp();
    const advance = vi.spyOn(app, 'advance').mockReturnValueOnce(true).mockReturnValue(false);

    app.requestRender();
    app.requestRender();
    expect(frames).toHaveLength(1);

    // 手动驱动这一帧：advance 说「还要继续」，于是再排一帧
    frames[0](16);
    expect(advance).toHaveBeenCalledWith(16);
    expect(frames).toHaveLength(2);

    // 这一帧说「不用了」，rAF id 复位
    frames[1](32);
    expect(frames).toHaveLength(2);

    app.dispose();
  });

  it('clear() 取消已排的帧', () => {
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', () => 7);
    vi.stubGlobal('cancelAnimationFrame', cancel);

    const app = makeApp();
    app.requestRender();
    app.clear();

    expect(cancel).toHaveBeenCalledWith(7);

    app.dispose();
  });
});

describe('App：自定义渲染后端', () => {
  it('每个层各拿各的后端实例，不共用同一个元素', () => {
    const made: { el: HTMLCanvasElement }[] = [];
    const factory = () => {
      const backend = { el: document.createElement('canvas'), resize() {}, dispose() {}, clear() {} };
      made.push(backend);
      return backend as never;
    };
    const app = new App({ width: 100, height: 100, renderer: factory, layers: ['top'] });

    const els = app.scene.layers.map((l) => l.renderer.el);
    expect(new Set(els).size).toBe(els.length);
    expect(made).toHaveLength(app.scene.layers.length);

    app.dispose();
  });

  it('resize 不改调用方传进来的配置对象', () => {
    const cfg = { width: 100, height: 100 };
    const app = new App(cfg);
    app.resize(300, 200);

    expect(cfg).toEqual({ width: 100, height: 100 });
    expect(app.cfg.width).toBe(300);

    app.dispose();
  });
});

describe('App：图片加载完成后自动续帧', () => {
  /** 用假的 Image 触发一次「加载完成」 */
  function loadOne() {
    const created: { onload: (() => void) | null }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        crossOrigin = '';
        src = '';
        constructor() {
          created.push(this);
        }
      },
    );
    imageLoader.load('probe-' + Math.random());
    created[created.length - 1].onload!();
    vi.unstubAllGlobals();
  }

  it('页面上有两个 App 时，图片加载完两个都重画', () => {
    const first = makeApp();
    const second = makeApp();
    const a = vi.spyOn(first, 'requestRender').mockImplementation(() => {});
    const b = vi.spyOn(second, 'requestRender').mockImplementation(() => {});

    loadOne();

    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);

    first.dispose();
    second.dispose();
  });

  it('dispose 之后不再收到通知', () => {
    const app = makeApp();
    const spy = vi.spyOn(app, 'requestRender').mockImplementation(() => {});
    app.dispose();

    loadOne();

    expect(spy).not.toHaveBeenCalled();
  });
});

describe('App：restoreFromJSON 的层对账', () => {
  const emptyLayer = (name: string, index: number) => ({ name, index, children: [] });

  it('快照里没有的用户层被移除；多出来的层新建并插进容器（事件层之前）', () => {
    const host = document.createElement('div');
    const app = new App({ width: 100, height: 60, layers: ['extra'] });
    app.mount(host);
    const kept = app.getLayer('default');

    app.restoreFromJSON({ version: 1, width: 100, height: 60, layers: [emptyLayer('default', 0), emptyLayer('added', 3)] });

    expect(app.getLayer('extra')).toBeUndefined();
    expect(app.getLayer('default')).toBe(kept);
    const added = app.getLayer('added')!;
    expect(added.layerIndex).toBe(3);
    const eventEl = app.getLayer('__event__')!.renderer.el;
    const order = Array.from(app.container!.children);
    expect(order).toContain(added.renderer.el);
    expect(order.indexOf(added.renderer.el)).toBeLessThan(order.indexOf(eventEl));

    app.dispose();
  });

  it('同名但层级变了的层按快照重建', () => {
    const app = new App({ width: 100, height: 60, layers: ['extra'] });
    const before = app.getLayer('extra');

    app.restoreFromJSON({ version: 1, width: 100, height: 60, layers: [emptyLayer('default', 0), emptyLayer('extra', 7)] });

    expect(app.getLayer('extra')).not.toBe(before);
    expect(app.getLayer('extra')!.layerIndex).toBe(7);

    app.dispose();
  });

  it('快照里出现插件声明的层名时不碰它：那一层归插件管', () => {
    const app = makeApp();
    app.use({ name: 'p', layers: [{ name: 'p:overlay', zIndex: 5 }], install: () => {} });
    const layer = app.getLayer('p:overlay')!;
    const pooled = Node.create('rect');
    layer.add(pooled);

    app.restoreFromJSON({ version: 1, width: 100, height: 60, layers: [emptyLayer('default', 0), emptyLayer('p:overlay', 5)] });

    expect(app.getLayer('p:overlay')).toBe(layer);
    expect(layer.children).toEqual([pooled]);

    app.dispose();
  });
});

describe('imageLoader：失败与丢弃', () => {
  function stubImage() {
    const created: { onload: (() => void) | null; onerror: (() => void) | null }[] = [];
    vi.stubGlobal(
      'Image',
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        crossOrigin = '';
        src = '';
        constructor() {
          created.push(this);
        }
      },
    );
    return created;
  }

  it('加载失败：报一句、记成 failed、放掉等的人；同一个地址不重复请求', () => {
    const created = stubImage();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ready = vi.fn();
    const src = 'broken-' + Math.random();

    imageLoader.load(src, ready);
    created[0].onerror!();

    expect(imageLoader.failed(src)).toBe(true);
    expect(imageLoader.has(src)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain(src);

    imageLoader.load(src, ready);
    expect(created).toHaveLength(1);
    expect(ready).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    warn.mockRestore();
  });

  it('delete 之后同一个地址会重新请求（失败的地址靠它重试）', () => {
    const created = stubImage();
    const src = 'retry-' + Math.random();
    expect(imageLoader.failed(src)).toBe(false);

    imageLoader.load(src);
    expect(imageLoader.delete(src)).toBe(true);
    imageLoader.load(src);

    expect(created).toHaveLength(2);
    expect(imageLoader.delete('never-loaded')).toBe(false);

    vi.unstubAllGlobals();
  });
});

describe('App：toCanvas 的边界', () => {
  it('没有可导出的层时抛错', () => {
    const app = makeApp();
    // 只留事件层（它不参与导出）
    for (const layer of app.scene.layers.filter((l) => !l.isEventLayer)) {
      app.scene.removeLayer(layer.layerName);
    }

    expect(() => app.toCanvas()).toThrow('没有可导出的渲染层');

    app.dispose();
  });

  it('层尺寸不一致时按目标尺寸缩放贴图', () => {
    const app = makeApp();
    const draws: unknown[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: (...args: unknown[]) => draws.push(args),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(app, 'render').mockImplementation(() => {});

    // 两个层，位图尺寸不同：大尺寸的那层要被缩放贴到目标画布上
    const second = app.addLayer('second', 20);
    const first = app.scene.getLayer('default')!;
    (first.renderer.el as HTMLCanvasElement).width = 100;
    (first.renderer.el as HTMLCanvasElement).height = 60;
    (second.renderer.el as HTMLCanvasElement).width = 200;
    (second.renderer.el as HTMLCanvasElement).height = 120;

    app.toCanvas();

    // 尺寸相同的一次是 3 参数，不同的一次是 9 参数
    expect(draws.some((args) => args.length === 9)).toBe(true);

    vi.restoreAllMocks();
    app.dispose();
  });

  it('SVG 后端的层给出明确错误，而不是导出一张空图', () => {
    const app = makeApp();
    // 把第一层的 el 换成没有 getContext 的元素（SVG 就是这样）
    Object.defineProperty(app.scene.layers.find((l) => !l.isEventLayer)!.renderer, 'el', {
      value: document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    });

    expect(() => app.toCanvas()).toThrow('只能导出 canvas 后端的层');

    app.dispose();
  });
});

describe('App：快照里的插件', () => {
  it('toJSON 带上插件的 serialize()，restore 时回灌给 deserialize()', () => {
    const app = makeApp();
    const state: Record<string, unknown> = { mode: 'light' };
    const restored: unknown[] = [];
    app.use({
      name: 'fake',
      install: () => {},
      serialize: () => state,
      deserialize: (data) => {
        restored.push(data);
      },
    });

    const json = app.toJSON();
    expect(json.plugins).toEqual({ fake: state });

    app.restoreFromJSON(json);
    expect(restored).toEqual([state]);

    app.dispose();
  });

  it('插件没有 serialize 时快照里不放这个键', () => {
    const app = makeApp();
    app.use({ name: 'quiet', install: () => {} });

    expect(app.toJSON().plugins).toBeUndefined();

    app.dispose();
  });

  it('恢复时插件没注册、或快照里没有它的数据，都不抛', () => {
    const app = makeApp();
    const seen: unknown[] = [];
    app.use({ name: 'a', install: () => {} });
    app.use({
      name: 'b',
      install: () => {},
      deserialize: (d) => seen.push(d),
    });

    app.restoreFromJSON({ version: 1, width: 100, height: 60, layers: [], plugins: { unknown: { x: 1 } } });

    expect(seen).toEqual([]);

    app.dispose();
  });

  it('插件声明过的层不进快照（它们由插件自己重建）', () => {
    const app = makeApp();
    app.use({
      name: 'own',
      install: () => {},
      layers: [{ name: 'mine', zIndex: 10 }],
    });
    const mine = app.scene.getLayer('mine');
    if (mine) mine.add(Node.create('rect', { fill: 'red' }));

    const json = app.toJSON();

    expect(json.layers.map((l) => l.name)).not.toContain('mine');
    expect(json.layers.map((l) => l.name)).not.toContain('__event__');

    app.dispose();
  });
});
