import { afterEach, describe, expect, it, vi } from 'vitest';

// 避开 OffscreenCanvas / Canvas2D 依赖：这里测的是生命周期契约与场景图的记账，不是绘制结果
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

const { App, Group, Node } = await import('../src/main');

/**
 * 生命周期契约：`clear()` 之后插件还在用，`dispose()` 之后就不在了。
 *
 * 这两者的差别在插件层看不见——插件只会发现自己手里那些常驻节点（选框、提示框、
 * 预览线）突然不在层上了。契约要是写反，症状是「不报错，但之后什么都画不出来」。
 */

const makeApp = (cfg: Record<string, unknown> = {}) => new App({ width: 100, height: 60, ...cfg });
const apps: InstanceType<typeof App>[] = [];

const track = (app: InstanceType<typeof App>) => {
  apps.push(app);
  return app;
};

afterEach(() => {
  for (const app of apps.splice(0)) app.dispose();
});

const rect = () => {
  const node = Node.create('rect');
  node.shape.from(0, 0, 10, 10);
  return node;
};

describe('插件安装和快照恢复', () => {
  const state = (key: string) => ({ key, description: key, initial: 1 });

  it('安装条件校验先于去重和资源申请，失败不触发 dispose', () => {
    const app = track(makeApp());
    const dispose = vi.fn();
    const plugin = {
      name: 'probe',
      layers: [{ name: 'owned' }],
      state: [state('temp')],
      validateInstall() {
        throw new Error('unavailable');
      },
      install: vi.fn(),
      dispose,
    };
    expect(() => app.use(plugin)).toThrow('unavailable');
    expect(app.getLayer('owned')).toBeUndefined();
    expect(app.getState('temp')).toBeUndefined();
    expect(plugin.install).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
    app.use({ name: plugin.name, install() {} });
    expect(() => app.use(plugin)).toThrow('unavailable');
  });

  it('按实例卸载，释放状态、帧钩子与交互，保留用户层和其他插件声明的层', async () => {
    const app = track(makeApp());
    const user = app.addLayer('user', 1);
    const frame = vi.fn();
    const notified = vi.fn();
    app.bus.on('state:temp', notified);
    const first = {
      name: 'first',
      state: [state('temp')],
      layers: [{ name: 'owned' }, { name: 'user' }, { name: 'shared' }],
      install() {
        app.setState('temp', 3);
        app.onFrame(frame);
        app.interaction.register('first', { priority: 15 });
        app.interaction.acquire('pointer-exclusive', 'first');
      },
      dispose: vi.fn(() => {
        expect(app.getState('temp')).toBe(3);
        expect(app.getLayer('owned')).toBeDefined();
      }),
    };
    const other = {
      name: 'other',
      layers: [{ name: 'shared' }],
      install() {
        app.onFrame(frame);
      },
    };
    app.use(first).use(other);
    const shared = app.getLayer('shared');
    expect(app.unuse(first).unuse(first)).toBe(app);
    expect(first.dispose).toHaveBeenCalledOnce();
    expect(app.getPlugin('first')).toBeUndefined();
    expect(app.getState('temp')).toBeUndefined();
    expect(app.interaction.getPriority('first')).toBe(0);
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(app.getLayer('owned')).toBeUndefined();
    expect(app.getLayer('shared')).toBe(shared);
    expect(app.getLayer('user')).toBe(user);
    expect(app.toJSON().layers.map((l) => l.name)).toEqual(['default', 'user']);
    await Promise.resolve();
    expect(notified).not.toHaveBeenCalled();
    app.advance(0);
    expect(frame).toHaveBeenCalledOnce();
    app.unuse(other);
    expect(app.getLayer('shared')).toBeUndefined();
    app.advance(1);
    expect(frame).toHaveBeenCalledOnce();
    const replacement = { name: 'first', install() {} };
    app.use(replacement).unuse(first);
    expect(app.getPlugin('first')).toBe(replacement);
  });

  it('卸载回调异常时仍完成资源释放，保留用户替换的同名层', () => {
    const app = track(makeApp());
    const plugin = {
      name: 'throws',
      layers: [{ name: 'owned' }, { name: 'replaced' }],
      state: [state('temp')],
      install() {},
      dispose() {
        throw new Error('dispose failed');
      },
    };
    app.use(plugin);
    app.scene.removeLayer('replaced');
    const replaced = app.addLayer('replaced', 12);
    expect(() => app.unuse(plugin)).toThrow('dispose failed');
    expect(app.getLayer('owned')).toBeUndefined();
    expect(app.getLayer('replaced')).toBe(replaced);
    expect(app.getState('temp')).toBeUndefined();
    expect(app.getPlugin('throws')).toBeUndefined();
  });

  it('先验证全部声明，冲突不留下半份状态', () => {
    const app = track(makeApp());
    app.use({ name: 'a', state: [state('shared')], install() {} });
    for (const key of ['shared', 'new']) {
      expect(() => app.use({ name: 'b', state: [state('new'), state(key)], install() {} })).toThrow(/already declared/);
      expect(app.getState('new')).toBeUndefined();
      expect(app.getState('shared')).toBe(1);
    }
  });

  it('安装失败可重试，回收新增资源并保留共享层与用户层', async () => {
    const app = track(makeApp());
    app.mount(document.createElement('div'));
    const user = app.addLayer('user', 1);
    app.use({ name: 'a', layers: [{ name: 'shared' }], install() {} });
    const shared = app.getLayer('shared');
    const dispose = vi.fn();
    const notified = vi.fn();
    const frame = vi.fn();
    app.bus.on('state:temporary', notified);
    const decl = { name: 'b', state: [state('temporary')], layers: [{ name: 'shared' }, { name: 'user' }, { name: 'owned' }] };
    expect(() =>
      app.use({
        ...decl,
        install(a) {
          a.setState('temporary', 3);
          a.interaction.register('b', { channels: ['test'] });
          a.interaction.acquire('test', 'b');
          a.onFrame(frame);
          throw new Error('setup failed');
        },
        dispose,
      }),
    ).toThrow('setup failed');
    expect(dispose).toHaveBeenCalledOnce();
    expect(app.getPlugin('b')).toBeUndefined();
    expect(app.getLayer('user')).toBe(user);
    expect(app.getLayer('shared')).toBe(shared);
    expect(app.getLayer('owned')).toBeUndefined();
    expect(app.toJSON().layers.map((l) => l.name)).toEqual(['default', 'user']);
    expect(app.interaction.isLocked('test')).toBe(false);
    expect(() => app.setState('temporary', 1)).toThrow();
    const install = vi.fn();
    app.use({ ...decl, install });
    await Promise.resolve();
    app.advance(0);
    expect(notified).not.toHaveBeenCalled();
    expect(frame).not.toHaveBeenCalled();
    expect(install).toHaveBeenCalledOnce();
    expect(app.getState('temporary')).toBe(1);
  });

  it('清理回调抛错不掩盖安装异常，也不妨碍后续清理与重试', ({ onTestFinished }) => {
    const app = track(makeApp());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const cause = new Error('install failed');
    const frame = vi.fn();
    const spec = { name: 'failed', state: [state('temporary')], layers: [{ name: 'first' }, { name: 'second' }] };
    app.interaction.events.on('interaction:released', () => {
      throw new Error('release failed');
    });
    expect(() =>
      app.use({
        ...spec,
        install(a) {
          a.interaction.register('failed', { priority: 15 });
          a.interaction.registerTraitProvider('failed', () => ({ stale: true }));
          a.interaction.acquire('pointer-exclusive', 'failed');
          a.interaction.acquire('keyboard-exclusive', 'failed');
          a.onFrame(frame);
          throw cause;
        },
        dispose() {
          throw new Error('dispose failed');
        },
      }),
    ).toThrow(cause);
    expect(warn).toHaveBeenCalled();
    expect(app.interaction.getPriority('failed')).toBe(0);
    expect(app.interaction.queryTrait({}, 'stale')).toBeUndefined();
    expect(app.interaction.getOwner('pointer-exclusive')).toBeNull();
    expect(app.interaction.getOwner('keyboard-exclusive')).toBeNull();
    expect(app.getLayer('first')).toBeUndefined();
    expect(app.getLayer('second')).toBeUndefined();
    expect(app.getState('temporary')).toBeUndefined();
    expect(app.getPlugin('failed')).toBeUndefined();
    app.advance(0);
    expect(frame).not.toHaveBeenCalled();
    const install = vi.fn();
    app.use({ ...spec, install });
    expect(install).toHaveBeenCalledOnce();
  });

  it('外层安装失败只撤回自己的订阅，内层复用同一个帧回调和层仍可工作', () => {
    const app = track(makeApp());
    const frame = vi.fn();
    const layers = [{ name: 'shared' }];
    let unsubscribe: () => void;
    expect(() =>
      app.use({
        name: 'outer',
        layers,
        install(a) {
          a.onFrame(frame);
          a.use({
            name: 'inner',
            layers,
            install(b) {
              unsubscribe = b.onFrame(frame);
            },
          });
          throw new Error('outer failed');
        },
      }),
    ).toThrow('outer failed');
    expect(app.getPlugin('inner')).toBeDefined();
    expect(app.getLayer('shared')).toBeDefined();
    app.advance(0);
    expect(frame).toHaveBeenCalledOnce();
    unsubscribe!();
    app.advance(1);
    expect(frame).toHaveBeenCalledOnce();
  });

  it('恢复前可访问旧节点，所有插件反序列化后再绑定新引用', () => {
    const app = track(makeApp());
    const n = rect();
    app.scene.add(n);
    const calls: string[] = [];
    app.use({
      name: 'consumer',
      install() {},
      beforeRestore() {
        expect(n.parent).toBe(app.getLayer('default'));
        calls.push('before');
      },
      afterRestore() {
        expect(n.parent).toBeNull();
        calls.push('after');
      },
    });
    app.use({
      name: 'provider',
      install() {},
      serialize: () => ({}),
      deserialize() {
        calls.push('deserialize');
      },
    });
    const snapshot = app.toJSON();
    expect(() => app.restoreFromJSON({ ...snapshot, version: 0 as 1 })).toThrow();
    expect(calls).toEqual([]);
    app.restoreFromJSON(snapshot);
    expect(calls).toEqual(['before', 'deserialize', 'after']);
  });
});

describe('App.clear()：通知插件', () => {
  it('先清空各层，再逐个调 plugin.clear()——插件在回调里看到的是空层', () => {
    const app = track(makeApp());
    const seen: number[] = [];

    app.use({
      name: 'probe',
      install(a) {
        a.scene.add(rect());
      },
      clear() {
        // 层已经清完了：这时候还去改层里的节点，就是往一个空层里加，不会有任何效果
        seen.push(app.getLayer('default')!.children.length);
      },
    });

    expect(app.getLayer('default')!.children).toHaveLength(1);
    app.clear();

    expect(seen).toEqual([0]);
    expect(app.getLayer('default')!.children).toHaveLength(0);
  });

  it('插件可以在这里重建自己的常驻节点，重建立刻生效', () => {
    const app = track(makeApp());
    const node = rect();
    node.setName('pool');

    const plugin = {
      name: 'pooler',
      install(a: typeof app) {
        a.getLayer('default')!.add(node);
      },
      clear() {
        // 层被清空后，重建一个同名节点——名字索引也必须跟着重建
        const fresh = rect();
        fresh.setName('pool');
        app.getLayer('default')!.add(fresh);
      },
    };
    app.use(plugin);

    app.clear();

    const layer = app.getLayer('default')!;
    expect(layer.children).toHaveLength(1);
    expect(layer.find('pool')).not.toBe(node);
  });

  it('没有 clear 的插件照样装、照样清（clear 是可选的）', () => {
    const app = track(makeApp());
    app.use({ name: 'plain', install() {} });
    app.scene.add(rect());

    expect(() => app.clear()).not.toThrow();
    expect(app.getLayer('default')!.children).toHaveLength(0);
  });

  it('每次 clear 都通知插件一次，包括清空空场景', () => {
    const app = track(makeApp());
    const spy = vi.fn();
    app.use({ name: 'counter', install() {}, clear: spy });

    app.clear();
    app.clear();

    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('App.dispose()：不经过 clear()', () => {
  it('插件清理失败仍释放其余资源，重复销毁不再通知', () => {
    const app = track(makeApp().mount(document.createElement('div')));
    const dispose = vi.fn();
    const failure = new Error('dispose failed');
    app.use({
      name: 'first',
      install() {},
      dispose() {
        throw failure;
      },
    });
    app.use({ name: 'second', install() {}, dispose });
    expect(() => app.dispose()).toThrow(failure);
    expect(app.container).toBeNull();
    expect(app.mounted).toBe(false);
    expect(app.getPlugin('first')).toBeUndefined();
    app.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });

  it('插件只收到 dispose，不会被要求先重建一遍', () => {
    const app = track(makeApp());
    const calls: string[] = [];
    app.use({
      name: 'probe',
      install() {},
      clear: () => calls.push('clear'),
      dispose: () => calls.push('dispose'),
    });

    app.dispose();

    // 反过来的话，拆的过程中插件会先把节点建好、再一起扔掉
    expect(calls).toEqual(['dispose']);
  });

  it('dispose 之后层里的节点确实被摘掉了', () => {
    const app = track(makeApp());
    const node = rect();
    app.scene.add(node);

    app.dispose();

    expect(node.parent).toBeNull();
  });
});

describe('Graphics.add / unshift：重名抛错不留半挂状态', () => {
  it('add：抛错后 children / parent / 名称索引都保持原样', () => {
    const parent = new Group();
    const first = rect();
    first.setName('x');
    parent.add(first);

    const dup = rect();
    dup.setName('x');

    expect(() => parent.add(dup)).toThrow(/already used/);
    // 抛错前就插进 children 的话，调用方以为没加成，画面上却多了一个，
    // 而 find('x') 仍然指向旧节点——两份状态都不对
    expect(parent.children).toEqual([first]);
    expect(dup.parent).toBeNull();
    expect(parent.find('x')).toBe(first);
  });

  it('unshift：同一条规矩', () => {
    const parent = new Group();
    const first = rect();
    first.setName('y');
    parent.add(first);

    const dup = rect();
    dup.setName('y');

    expect(() => parent.unshift(dup)).toThrow(/already used/);
    expect(parent.children).toEqual([first]);
    expect(dup.parent).toBeNull();
    expect(parent.find('y')).toBe(first);
  });

  it('带 index 插入时同样先查重名', () => {
    const parent = new Group();
    const first = rect();
    first.setName('z');
    parent.add(first);
    const other = rect();
    other.setName('w');
    parent.add(other);

    const dup = rect();
    dup.setName('z');

    expect(() => parent.add(dup, 1)).toThrow(/already used/);
    expect(parent.children).toEqual([first, other]);
  });

  it('同名节点重复加回同一个父级不算重名（自己与自己不冲突）', () => {
    const parent = new Group();
    const node = rect();
    node.setName('self');
    parent.add(node);

    expect(() => parent.add(node)).not.toThrow();
    expect(parent.children).toEqual([node]);
    expect(parent.find('self')).toBe(node);
  });

  it('没有名字的节点想加几个就加几个', () => {
    const parent = new Group();
    parent.add(rect());
    expect(() => parent.add(rect())).not.toThrow();
    expect(parent.children).toHaveLength(2);
  });
});

describe('Scene.viewMatrix：视口矩阵', () => {
  it('挂载前是单位阵', () => {
    const app = track(makeApp());
    expect(app.scene.viewMatrix).toEqual([1, 0, 0, 1, 0, 0]);
  });

  it('挂载后等于 renderer 的 viewMatrix：viewport 缩小一半就是 2 倍', () => {
    const app = track(makeApp({ width: 100, height: 60, viewport: [0, 0, 50, 30] }));
    app.mount(document.createElement('div'));

    // 场景单位 → 画布像素：1 个单位在屏幕上占 2 个像素
    const m = app.scene.viewMatrix;
    expect([m[0], m[1], m[2], m[3]]).toEqual([2, 0, 0, 2]);
    // 偏移是 -x*sx：x=0 得到的是 -0，断言时把它抹平
    expect([m[4] || 0, m[5] || 0]).toEqual([0, 0]);
    expect(app.getLayer('default')!.renderer.viewMatrix[0]).toBe(2);
  });

  it('返回的是副本：改它不会污染 Scene', () => {
    const app = track(makeApp({ viewport: [0, 0, 50, 30] }));
    app.mount(document.createElement('div'));

    const m = app.scene.viewMatrix;
    m[0] = 99;

    expect(app.scene.viewMatrix[0]).toBe(2);
  });

  it('resize 之后跟着 renderer 更新', () => {
    const app = track(makeApp({ viewport: [0, 0, 50, 30] }));
    app.mount(document.createElement('div'));
    expect(app.scene.viewMatrix[0]).toBe(2);

    // 画布变大、视口不变 → 1 个场景单位占的像素更多
    app.resize(200, 120);

    expect(app.scene.viewMatrix[0]).toBe(4);
  });
});
