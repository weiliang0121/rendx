import { describe, it, expect, vi, afterEach } from 'vitest';

// 与 frame.test.ts 一样：避开 OffscreenCanvas / Canvas2D 依赖
vi.mock('@weiliang0121/rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    resize() {}
    dispose() {}
    clear() {}
    // Renderer.draw 会按 command 调这些：绘制结果不在这里验证，只验证「什么时侯画」
    save() {}
    restore() {}
    setTransform() {}
    setAttributes() {}
    text() {}
    circle() {}
    rect() {}
    line() {}
    path() {}
    image() {}
  },
}));
vi.mock('@weiliang0121/rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    resize() {}
    dispose() {}
    clear() {}
    save() {}
    restore() {}
    setTransform() {}
    setAttributes() {}
    text() {}
    circle() {}
    rect() {}
    line() {}
    path() {}
    image() {}
  },
}));

import { App, Node, Group, Scene } from '../src/main';

import type { Plugin } from '../src/plugin';

/**
 * 「改了东西之后，什么时候重算、什么时候重画」这一层。
 *
 * 这些问题单独看都不报错——画面不会崩，只会停在旧值上，所以每条都从
 * 「外部可观察的结果」（worldMatrix / 渲染队列 / find() / 包围盒）出发断言。
 */
function makeApp(cfg: Record<string, unknown> = {}) {
  const app = new App({ width: 100, height: 100, ...cfg } as never);
  const draws: string[] = [];
  for (const layer of app.scene.layers) {
    const orig = layer.draw.bind(layer);
    vi.spyOn(layer, 'draw').mockImplementation(() => {
      draws.push(layer.layerName);
      orig();
    });
  }
  return { app, draws };
}

function addRect(container: { add: (n: Node) => unknown }, name = 'r') {
  const node = Node.create('rect', { fill: 'red' });
  node.setName(name);
  node.shape.from(0, 0, 40, 40);
  container.add(node);
  return node;
}

describe('Scene 变换的传播', () => {
  it('scene.translate() 之后 render()，节点的 worldMatrix 跟上', () => {
    const { app } = makeApp();
    const node = addRect(app.scene);
    app.render();
    expect(Array.from(node.worldMatrix)).toEqual([1, 0, 0, 1, 0, 0]);

    app.scene.translate(50, 30);
    app.render();
    expect(node.worldMatrix[4]).toBeCloseTo(50);
    expect(node.worldMatrix[5]).toBeCloseTo(30);

    app.dispose();
  });

  it('scene.scale() 走 advance()（rAF 那条路径）也传播', () => {
    const { app } = makeApp();
    const node = addRect(app.scene);
    app.render();

    app.scene.scale(2, 2);
    app.advance(16);
    expect(node.worldMatrix[0]).toBeCloseTo(2);
    expect(node.worldMatrix[3]).toBeCloseTo(2);

    app.dispose();
  });

  it('多层嵌套时每一级都重算', () => {
    const { app } = makeApp();
    const group = new Group();
    group.setName('g');
    group.translate(20, 0);
    app.scene.add(group);
    const node = addRect(group);
    app.render();
    expect(node.worldMatrix[4]).toBeCloseTo(20);

    app.scene.translate(0, 10);
    app.render();
    expect(node.worldMatrix[4]).toBeCloseTo(20);
    expect(node.worldMatrix[5]).toBeCloseTo(10);

    app.dispose();
  });

  it('挂到已渲染过的父级下，新节点仍能拿到父级变换', () => {
    const { app } = makeApp();
    const group = new Group();
    group.translate(30, 0);
    app.scene.add(group);
    app.render();

    // 父级的 worldMatrixNeedUpdate 此时已清空：父节点不变也得让新子节点算一次
    const node = addRect(group);
    app.render();
    expect(node.worldMatrix[4]).toBeCloseTo(30);

    app.dispose();
  });

  it('独立变换层不受 scene 变换影响', () => {
    const { app } = makeApp();
    const overlay = app.acquireLayer('overlay', 5);
    overlay.independentTransform = true;
    const node = addRect(overlay);
    app.render();

    app.scene.translate(10, 10);
    app.render();
    expect(node.worldMatrix[4]).toBeCloseTo(0);
    expect(node.worldMatrix[5]).toBeCloseTo(0);

    app.dispose();
  });
});

describe('viewport / setMatrix', () => {
  it('自定义 viewport 只乘一次（挂在 Scene 上，不重复挂在层上）', () => {
    const app = new App({ width: 100, height: 100, viewport: [0, 0, 50, 50] } as never);
    app.mount(document.createElement('div'));
    const node = addRect(app.scene);
    app.render();

    // viewport 50×50 铺到 100×100 → 缩放 2；层自身保持单位矩阵
    expect(Array.from(app.getLayer('default')!.matrix)).toEqual([1, 0, 0, 1, 0, 0]);
    expect(node.worldMatrix[0]).toBeCloseTo(2);
    expect(node.worldMatrix[3]).toBeCloseTo(2);

    app.dispose();
  });

  it('setMatrix() 不被 TRS 覆盖，后续 translate 叠在基准矩阵之上', () => {
    const scene = new Scene();
    scene.setMatrix([2, 0, 0, 2, 0, 0]);
    scene.updateMatrix();
    expect(scene.worldMatrix[0]).toBeCloseTo(2);

    scene.translate(10, 0);
    scene.updateMatrix();
    expect(scene.worldMatrix[0]).toBeCloseTo(2);
    expect(scene.worldMatrix[4]).toBeCloseTo(20);

    scene.dispose();
  });
});

describe('命中检测', () => {
  it('setVisible(false) 的节点不再被 pick 命中，恢复可见后又能', () => {
    const { app } = makeApp();
    const node = addRect(app.scene, 'a');
    app.render();
    expect(app.scene.pick([20, 20])?.name).toBe('a');

    node.setVisible(false);
    app.render();
    expect(app.scene.pick([20, 20])).toBeUndefined();

    node.setVisible(true);
    app.render();
    expect(app.scene.pick([20, 20])?.name).toBe('a');

    app.dispose();
  });
});

describe('resize', () => {
  it('静态场景 resize 后会请求重画，并真的重画', () => {
    const { app, draws } = makeApp();
    addRect(app.scene);
    app.render();
    draws.length = 0;

    const requestRender = vi.spyOn(app, 'requestRender');
    app.resize(200, 200);
    expect(requestRender).toHaveBeenCalled();
    expect(app.cfg.width).toBe(200);

    // resize 已经把位图清空，这一帧必须重画
    draws.length = 0;
    app.advance(0);
    expect(draws).toContain('default');

    app.dispose();
  });
});

describe('取队列不影响重画', () => {
  it('从层上直接摘掉节点后来一次 pick()，下一帧照样重画', () => {
    const { app, draws } = makeApp();
    const a = addRect(app.scene, 'a');
    addRect(app.scene, 'b');
    app.render();
    draws.length = 0;

    app.getLayer('default')!.remove(a);
    app.scene.pick([10, 10]);
    app.render();

    expect(draws).toEqual(['default']);
    expect(app.getLayer('default')!.getQueue()).toHaveLength(1);
  });

  it('getQueue() 本身不清 dirty', () => {
    const { app } = makeApp();
    addRect(app.scene);
    const layer = app.getLayer('default')!;
    expect(layer.dirty).toBe(true);

    layer.getQueue();

    expect(layer.dirty).toBe(true);
  });
});

describe('渲染队列', () => {
  it('运行时 setZ() 会让队列重排', () => {
    const { app } = makeApp();
    const a = addRect(app.scene, 'a');
    addRect(app.scene, 'b');
    app.render();

    const layer = app.getLayer('default')!;
    expect(layer.getQueue().map((n) => n.name)).toEqual(['a', 'b']);

    a.setZ(20);
    app.render();
    expect(layer.getQueue().map((n) => n.name)).toEqual(['b', 'a']);

    app.dispose();
  });
});

describe('nameMap（find / unshift / setName）', () => {
  it('unshift 进来的节点能被 find 到', () => {
    const { app } = makeApp();
    const layer = app.getLayer('default')!;
    const node = addRect(layer, 'c');
    layer.remove(node);
    layer.unshift(node);
    expect(layer.find('c')).toBe(node);
    app.dispose();
  });

  it('setName 之后旧名字查不到、新名字查得到', () => {
    const { app } = makeApp();
    const layer = app.getLayer('default')!;
    const node = addRect(layer, 'old');
    expect(layer.find('old')).toBe(node);

    node.setName('new');
    expect(layer.find('new')).toBe(node);
    expect(layer.find('old')).toBeNull();

    app.dispose();
  });

  it('改名撞上兄弟节点的名字会抛错，且不改动索引', () => {
    const { app } = makeApp();
    const layer = app.getLayer('default')!;
    const a = addRect(layer, 'a');
    const b = addRect(layer, 'b');

    expect(() => b.setName('a')).toThrow(/already used/);
    expect(layer.find('a')).toBe(a);
    expect(layer.find('b')).toBe(b);
    expect(b.name).toBe('b');

    app.dispose();
  });

  it('remove 之后名字释放，可以给别的节点用', () => {
    const { app } = makeApp();
    const layer = app.getLayer('default')!;
    const a = addRect(layer, 'x');
    layer.remove(a);
    const b = addRect(layer, 'x');
    expect(layer.find('x')).toBe(b);
    app.dispose();
  });
});

describe('形状参数变更后包围盒重建', () => {
  it('circle.from() 改半径后 bbox 跟着变', () => {
    const { app } = makeApp();
    const node = Node.create('circle', { fill: 'red' });
    node.shape.from(0, 0, 10);
    app.scene.add(node);
    app.render();
    expect(node.shape.boundingBox.width).toBeCloseTo(20);

    node.shape.from(0, 0, 50);
    app.render();
    expect(node.shape.boundingBox.width).toBeCloseTo(100);

    app.dispose();
  });

  it('rect.from() 改尺寸后 bbox 跟着变', () => {
    const { app } = makeApp();
    const node = Node.create('rect', { fill: 'red' });
    node.shape.from(0, 0, 10, 10);
    app.scene.add(node);
    app.render();
    expect(node.shape.boundingBox.width).toBeCloseTo(10);

    node.shape.from(0, 0, 100, 40);
    app.render();
    expect(node.shape.boundingBox.width).toBeCloseTo(100);
    expect(node.shape.boundingBox.height).toBeCloseTo(40);

    app.dispose();
  });
});

describe('导出与快照', () => {
  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  });

  it('toCanvas() 按源位图尺寸合成（devicePixelRatio 已乘在里面）', () => {
    const { app } = makeApp();
    const el = app.getLayer('default')!.renderer.el as HTMLCanvasElement;
    el.width = 200;
    el.height = 200;

    const drawImage = vi.fn();
    HTMLCanvasElement.prototype.getContext = function () {
      return { drawImage } as never;
    } as never;

    const canvas = app.toCanvas();
    expect(canvas.width).toBe(200);
    expect(canvas.height).toBe(200);
    // 只有一个渲染层（事件层跳过）
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(drawImage.mock.calls[0][1]).toBe(0);

    app.dispose();
  });

  it('SVG 后端调 toCanvas() 给出明确错误，而不是画出一张空图', () => {
    const app = new App({ width: 100, height: 100, renderer: 'svg' } as never);
    expect(() => app.toCanvas()).toThrow(/canvas/);
    app.dispose();
  });

  it('插件声明的层不进快照，恢复时也保留原对象', () => {
    const app = new App({ width: 100, height: 100 });
    const plugin: Plugin = {
      name: 'demo',
      layers: [{ name: 'demo-overlay', zIndex: 7 }],
      install() {},
    };
    app.use(plugin);
    const overlay = app.getLayer('demo-overlay')!;
    overlay.add(Node.create('rect', { fill: 'red' }));
    addRect(app.scene, 'plain');

    const json = app.toJSON();
    expect(json.layers.map((l) => l.name)).toEqual(['default']);

    app.restoreFromJSON(json);
    // 插件层没被移除重建；插件仍持有同一个 Layer
    expect(app.getLayer('demo-overlay')).toBe(overlay);
    // 普通层则被快照内容替换
    expect(app.getLayer('default')!.find('plain')).not.toBeNull();

    app.dispose();
  });
});
