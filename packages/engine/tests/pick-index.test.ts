import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { App, Group, Node } from '../src/main';

function rect(x: number, y: number, width = 8, height = 8) {
  const node = Node.create('rect', { fill: 'red' });
  node.shape.from(x, y, width, height);
  return node;
}

function setup() {
  const app = new App({ renderer: 'svg', width: 100, height: 100 });
  onTestFinished(() => app.dispose());
  const layer = app.getLayer('default')!;
  // 让被测形状与远端节点分属不同格子。视口外的节点也必须能命中。
  for (let i = 0; i < 144; i++) layer.add(rect(200 + (i % 12) * 10, 200 + Math.floor(i / 12) * 10));
  return { app, layer, scene: app.scene };
}

describe('Layer.spatialIndex', () => {
  it('默认线性查找，开启后首次命中才构建，重复查询跳过远处节点，关闭后恢复', () => {
    const { app, layer, scene } = setup();
    const far = rect(500, 500);
    const hit = vi.spyOn(far, 'hit');
    const bounds = vi.spyOn(far, 'writeRenderBounds');
    layer.add(far);
    expect(layer.spatialIndex).toBe(false);
    app.render();
    expect(scene.pick([0, 0])).toBeUndefined();
    expect(hit).toHaveBeenCalledTimes(1);

    layer.spatialIndex = true;
    app.render();
    expect(bounds).not.toHaveBeenCalled();
    expect(scene.pick([0, 0])).toBeUndefined();
    expect(scene.pick([200, 200])).toBe(layer.children[0]);
    expect(hit).toHaveBeenCalledTimes(1);
    expect(bounds).toHaveBeenCalledTimes(1);
    expect(scene.pick([508, 508])).toBe(far);

    layer.spatialIndex = false;
    expect(scene.pick([0, 0])).toBeUndefined();
    expect(hit).toHaveBeenCalledTimes(3);
  });

  it('宽形状、空包围盒和普通节点按绘制顺序合并，仍做精确命中和交互检查', () => {
    const { app, layer, scene } = setup();
    layer.spatialIndex = true;
    const background = rect(-400, -400, 800, 800);
    const middle = rect(0, 0);
    const empty = rect(1, 0, 0, 8);
    const top = Node.create('circle', { fill: 'red' });
    top.shape.from(4, 4, 4);
    layer.add(background).add(middle).add(empty).add(top);
    app.render();

    expect(scene.pick([4, 4])).toBe(top);
    expect(scene.pick([1, 4])).toBe(top);
    expect(scene.pick([1, 0])).toBe(empty);
    expect(scene.pick([0, 0])).toBe(middle);
    top.setPointerEvents(false);
    expect(scene.pick([1, 4])).toBe(empty);
    empty.setVisible(false);
    expect(scene.pick([1, 4])).toBe(middle);
    middle.setDisplay(false);
    expect(scene.pick([1, 4])).toBe(background);
    expect(scene.pick([-400, -400])).toBe(background);
  });

  it('重排、跨层、移除和清空后遵守层级与队列顺序，提前查询不清除脏标记', () => {
    const { app, layer, scene } = setup();
    layer.spatialIndex = true;
    const a = rect(0, 0);
    const b = rect(0, 0);
    layer.add(a).add(b);
    app.render();
    expect(scene.pick([4, 4])).toBe(b);
    a.setZ(20);
    expect(scene.pick([4, 4])).toBe(a);
    expect(layer.dirty).toBe(true);
    const overlay = app.acquireLayer('overlay', 1);
    overlay.add(b);
    expect(scene.pick([4, 4])).toBe(b);
    overlay.remove(b);
    expect(scene.pick([4, 4])).toBe(a);
    layer.remove(a);
    expect(scene.pick([4, 4])).toBeUndefined();
    layer.clear();
    expect(scene.pick([205, 205])).toBeUndefined();
  });

  it('首次绘制前、修改几何、手动更新、祖先与场景变换后都与最新范围一致', () => {
    const { app, layer, scene } = setup();
    layer.spatialIndex = true;
    const group = new Group();
    const node = rect(0, 0);
    layer.add(group.add(node));
    expect(scene.pick([4, 4])).toBe(node);
    app.render();
    expect(scene.pick([4, 4])).toBe(node);
    node.shape.from(150, 0, 10, 10);
    app.render();
    expect(scene.pick([4, 4])).toBeUndefined();
    expect(scene.pick([156, 4])).toBe(node);
    node.translate(-300, 0);
    node.update();
    expect(scene.pick([-146, 4])).toBe(node);
    group.translate(0, 200);
    app.render();
    expect(scene.pick([-146, 204])).toBe(node);
    scene.translate(0, -500);
    app.render();
    expect(scene.pick([-146, -296])).toBe(node);
    group.scale(0, 0);
    app.render();
    expect(scene.pick([0, -300])).toBeUndefined();
  });

  it('快照恢复两项优化开关并替换已索引节点，缺少字段时恢复默认关闭', () => {
    const { app, layer, scene } = setup();
    const original = rect(0, 0).setName('original');
    layer.add(original);
    const legacy = app.toJSON();
    expect(legacy.layers[0]).not.toHaveProperty('spatialIndex');
    expect(legacy.layers[0]).not.toHaveProperty('dirtyRect');
    layer.spatialIndex = true;
    layer.dirtyRect = true;
    app.render();
    expect(scene.pick([4, 4])).toBe(original);
    const saved = app.toJSON();
    app.restoreFromJSON(legacy);
    expect(layer.spatialIndex).toBe(false);
    expect(layer.dirtyRect).toBe(false);
    app.restoreFromJSON(saved);
    app.render();
    expect(layer.spatialIndex).toBe(true);
    expect(layer.dirtyRect).toBe(true);
    expect(scene.pick([4, 4])).toBe(layer.find('original'));
    expect(scene.pick([4, 4])).not.toBe(original);
  });

  it('旋转、重叠与跨格边界的命中结果逐点对照线性查询', () => {
    const { app, layer, scene } = setup();
    const group = new Group().translate(-20, -15).rotate(Math.PI / 4);
    group.add(rect(-50, -20, 250, 40));
    group.add(rect(0, -150, 12, 300));
    layer.add(group).add(rect(70, -40, 50, 230));
    app.render();
    const points: [number, number][] = [];
    for (let x = -110; x <= 320; x += 10) {
      for (let y = -110; y <= 320; y += 10) points.push([x, y]);
    }
    const expected = points.map((p) => scene.pick(p)?.uid);
    layer.spatialIndex = true;
    expect(points.map((p) => scene.pick(p)?.uid)).toEqual(expected);
  });

  it('极大、非有限坐标与边界上逐点对照线性查询', () => {
    const { app, layer, scene } = setup();
    layer
      .add(rect(-1e100, -1e100, 2e100, 2e100))
      .add(rect(10, 0, Infinity, 5))
      .add(rect(-5, -5, 10, 10));
    app.render();
    const points: [number, number][] = [
      [-1e100, -1e100],
      [1e100, 1e100],
      [NaN, 0],
      [Infinity, 1],
      [12, 3],
      [5, 5],
      [205, 205],
    ];
    const expected = points.map((p) => scene.pick(p));
    layer.spatialIndex = true;
    points.forEach((p, i) => expect(scene.pick(p)).toBe(expected[i]));
  });
});

it.each([false, true])('祖先的 z 改变后，提前拾取不会固定下一帧的旧顺序（索引 %s）', (enabled) => {
  const { app, layer, scene } = setup();
  layer.spatialIndex = enabled;
  const group = new Group();
  const child = rect(0, 0);
  const sibling = rect(0, 0);
  layer.add(group.add(child)).add(sibling);
  app.render();
  expect(scene.pick([4, 4])).toBe(sibling);
  group.setZ(5);
  scene.pick([4, 4]);
  app.render();
  expect(scene.pick([4, 4])).toBe(child);
});
