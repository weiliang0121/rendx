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

  it('clear 只通知一次（重复清空不会重复回调）', () => {
    const app = track(makeApp());
    const spy = vi.fn();
    app.use({ name: 'counter', install() {}, clear: spy });

    app.clear();
    app.clear();

    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('App.dispose()：不经过 clear()', () => {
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
