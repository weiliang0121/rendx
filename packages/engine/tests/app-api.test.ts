import {afterEach, describe, expect, it, vi} from 'vitest';

// 避开 OffscreenCanvas / Canvas2D 依赖：这里测的是 App 的编排，不是绘制结果
vi.mock('rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    resize() {}
    dispose() {}
    clear() {}
  },
}));
vi.mock('rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    resize() {}
    dispose() {}
    clear() {}
  },
}));

const {App, Node} = await import('../src/main');
const {imageLoader} = await import('../src/core/image-loader');

/**
 * App 的对外编排：层名、挂载、光标、rAF 链、导出与快照。
 *
 * 这些入口在真实页面里天天用，但都很薄，单测容易只覆盖「成功那一条」。
 * 这里把「重复调用」「装配不全」「插件参与快照」这些分支走掉。
 */

const makeApp = (cfg: Record<string, unknown> = {}) => new App({width: 100, height: 60, ...cfg});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('App：层名的装配', () => {
  it('cfg.layers 里写 default 不会建成第二个 default 层', () => {
    const app = makeApp({layers: ['default', 'extra']});

    expect(app.scene.getLayer('default')!.layerIndex).toBe(0);
    expect(app.scene.getLayer('extra')!.layerIndex).toBe(2);
    expect(app.scene.layers.filter(l => l.layerName === 'default')).toHaveLength(1);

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
    const app = makeApp({width: 320, height: 240});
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

describe('App：图片加载完成后自动续帧', () => {
  it('imageLoader.onChange 指向 requestRender', () => {
    const app = makeApp();
    const spy = vi.spyOn(app, 'requestRender');

    imageLoader.onChange?.();

    expect(spy).toHaveBeenCalled();

    app.dispose();
  });
});

describe('App：toCanvas 的边界', () => {
  it('没有可导出的层时抛错', () => {
    const app = makeApp();
    // 只留事件层（它不参与导出）
    for (const layer of app.scene.layers.filter(l => !l.isEventLayer)) {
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
    expect(draws.some(args => args.length === 9)).toBe(true);

    vi.restoreAllMocks();
    app.dispose();
  });

  it('SVG 后端的层给出明确错误，而不是导出一张空图', () => {
    const app = makeApp();
    // 把第一层的 el 换成没有 getContext 的元素（SVG 就是这样）
    Object.defineProperty(app.scene.layers.find(l => !l.isEventLayer)!.renderer, 'el', {
      value: document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    });

    expect(() => app.toCanvas()).toThrow('只能导出 canvas 后端的层');

    app.dispose();
  });
});

describe('App：快照里的插件', () => {
  it('toJSON 带上插件的 serialize()，restore 时回灌给 deserialize()', () => {
    const app = makeApp();
    const state: Record<string, unknown> = {mode: 'light'};
    const restored: unknown[] = [];
    app.use({
      name: 'fake',
      install: () => {},
      serialize: () => state,
      deserialize: data => {
        restored.push(data);
      },
    });

    const json = app.toJSON();
    expect(json.plugins).toEqual({fake: state});

    app.restoreFromJSON(json);
    expect(restored).toEqual([state]);

    app.dispose();
  });

  it('插件没有 serialize 时快照里不放这个键', () => {
    const app = makeApp();
    app.use({name: 'quiet', install: () => {}});

    expect(app.toJSON().plugins).toBeUndefined();

    app.dispose();
  });

  it('恢复时插件没注册、或快照里没有它的数据，都不抛', () => {
    const app = makeApp();
    const seen: unknown[] = [];
    app.use({name: 'a', install: () => {}});
    app.use({
      name: 'b',
      install: () => {},
      deserialize: d => seen.push(d),
    });

    app.restoreFromJSON({version: 1, width: 100, height: 60, layers: [], plugins: {unknown: {x: 1}}});

    expect(seen).toEqual([]);

    app.dispose();
  });

  it('插件声明过的层不进快照（它们由插件自己重建）', () => {
    const app = makeApp();
    app.use({
      name: 'own',
      install: () => {},
      layers: [{name: 'mine', zIndex: 10}],
    });
    const mine = app.scene.getLayer('mine');
    if (mine) mine.add(Node.create('rect', {fill: 'red'}));

    const json = app.toJSON();

    expect(json.layers.map(l => l.name)).not.toContain('mine');
    expect(json.layers.map(l => l.name)).not.toContain('__event__');

    app.dispose();
  });
});
