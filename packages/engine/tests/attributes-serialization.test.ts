import {afterEach, describe, expect, it, vi} from 'vitest';

vi.mock('rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    viewMatrix = [1, 0, 0, 1, 0, 0];
    resize() {}
    dispose() {}
    clear() {}
  },
}));
vi.mock('rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    viewMatrix = [1, 0, 0, 1, 0, 0];
    resize() {}
    dispose() {}
    clear() {}
  },
}));

import {Node as SceneNode} from '../src/scene/node';
import type {ClipPath, GradientOptions} from 'rendx-core';
import {BoundingBox} from 'rendx-bounding';

const {Attributes} = await import('../src/core/attributes');
const {AttributeTransform} = await import('../src/transforms/attributes');
const {GraphicsTransform} = await import('../src/transforms/graphics');
const {ClipBoxTransform} = await import('../src/transforms/clip');
const {ArcTransform} = await import('../src/transforms/shape/arc');
const {SectorTransform} = await import('../src/transforms/shape/sector');
const {serialize, deserialize} = await import('../src/serialization');
const {App, Group} = await import('../src/main');

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * 这两个类型在实现里都允许省掉 id（由 Attributes 补 uid），
 * 但公开类型把它们写成了必填。用例要的正是「省掉」这条路径，所以统一在这里放宽一次。
 */
const grad = (patch: Record<string, unknown> = {}) => ({type: 'linear', ...patch}) as unknown as GradientOptions;
const clipOf = (patch: Record<string, unknown> = {}) => ({path: 'M0 0', ...patch}) as unknown as ClipPath;

describe('Attributes：读写与合并', () => {
  it('get 按 key 取值', () => {
    const attrs = new Attributes().set('fill', 'red');

    expect(attrs.get('fill')).toBe('red');
    expect(attrs.get('stroke')).toBeUndefined();
  });

  it('merge 保留已有值、追加新值，也可以什么都不传', () => {
    const attrs = new Attributes().set('fill', 'red');

    attrs.merge({stroke: 'blue'});
    expect(attrs.values).toEqual({fill: 'red', stroke: 'blue'});

    attrs.merge(undefined as never);
    expect(attrs.values).toEqual({fill: 'red', stroke: 'blue'});
  });

  it('autoNeedUpdate = false 时 set / from / merge / gradient / clip 都不置脏', () => {
    const attrs = new Attributes();
    attrs.autoNeedUpdate = false;
    attrs.needUpdate = false;

    attrs.set('fill', 'red');
    attrs.merge({stroke: 'blue'});
    attrs.from({fill: 'green'});
    attrs.gradient(grad());
    attrs.clip(clipOf());

    expect(attrs.needUpdate).toBe(false);
  });

  it('gradient / clip 只在没给 id 时补上自己的 uid', () => {
    const attrs = new Attributes();

    attrs.gradient(grad());
    expect(attrs.gradientOptions!.id).toBe(attrs.uid);

    attrs.gradient(grad({id: 'given'}));
    expect(attrs.gradientOptions!.id).toBe('given');
    expect(attrs.values.fill).toBe('url(#given)');

    attrs.clip(clipOf());
    expect(attrs.clipPath!.id).toBe(attrs.uid);
  });

  it('update 把包围盒写进渐变的 region，已有 region 就不覆盖', () => {
    const attrs = new Attributes();
    attrs.gradient(grad());
    attrs.setBox(BoundingBox.fromRect(0, 0, 10, 20));

    attrs.update();
    expect(attrs.gradientOptions!.region).toEqual([0, 0, 10, 20]);

    attrs.setBox(BoundingBox.fromRect(5, 5, 50, 50));
    attrs.needUpdate = true;
    attrs.update();
    expect(attrs.gradientOptions!.region).toEqual([0, 0, 10, 20]);
  });

  it('没有包围盒或没有渐变时 update 不产生 region', () => {
    const attrs = new Attributes();
    attrs.gradient(grad());
    attrs.update();

    expect(attrs.gradientOptions!.region).toBeUndefined();
  });

  it('clear / dispose 把三件东西一起清掉', () => {
    const attrs = new Attributes();
    attrs.set('fill', 'red');
    attrs.gradient(grad());
    attrs.clip(clipOf());

    attrs.clear();
    expect(attrs.values).toEqual({});
    expect(attrs.gradientOptions).toBeUndefined();
    expect(attrs.clipPath).toBeUndefined();

    attrs.set('fill', 'red');
    attrs.dispose();
    expect(attrs.values).toEqual({});
  });
});

describe('Attributes：裁剪动画的四种状态', () => {
  const makeClip = (delay = 100, duration = 300) => {
    const attrs = new Attributes();
    attrs.useClipBoxTransform();
    attrs.clipBoxTransform!.delay(delay).duration(duration);
    attrs.clipBoxTransform!.box(BoundingBox.fromRect(0, 0, 100, 100));
    return attrs;
  };

  it('useClipBoxTransform 只建一次，并且自动挂上裁剪', () => {
    const attrs = new Attributes();
    attrs.useClipBoxTransform();
    const first = attrs.clipBoxTransform;

    expect(attrs.useClipBoxTransform()).toBe(attrs);
    expect(attrs.clipBoxTransform).toBe(first);
    expect(attrs.values.clipPath).toBe(`url(#${attrs.uid})`);
  });

  it('第一帧给零高裁剪（init），延迟期内转 waiting', () => {
    const attrs = makeClip();
    const clip = attrs.clipBoxTransform!;

    attrs.tick(0);
    expect(clip.status).toBe('init');
    expect(attrs.needUpdate).toBe(true);

    attrs.tick(50);
    expect(clip.status).toBe('waiting');
  });

  it('进入 running 后每帧都置脏', () => {
    const attrs = makeClip();
    const clip = attrs.clipBoxTransform!;
    attrs.tick(0);

    attrs.needUpdate = false;
    attrs.tick(250);

    expect(clip.status).toBe('running');
    expect(attrs.needUpdate).toBe(true);
  });

  it('播完之后状态走到 clear，裁剪被摘掉', () => {
    const attrs = makeClip();
    const clip = attrs.clipBoxTransform!;
    attrs.tick(0);
    attrs.tick(250); // running

    // 越过终点：running → clear
    attrs.tick(1000);
    expect(clip.status).toBe('clear');
    expect(attrs.clipPath).toBeUndefined();
    expect('clipPath' in attrs.values).toBe(false);

    // 再下一帧：clear → end
    attrs.tick(1200);
    expect(clip.status).toBe('end');
  });

  it('属性动画在 running 时置脏', () => {
    const attrs = new Attributes();
    attrs.set('opacity', 0);
    attrs.useTransform();
    expect(attrs.useTransform()).toBe(attrs);
    attrs.transform!.attr('opacity', 1);

    attrs.tick(0);
    attrs.needUpdate = false;
    attrs.tick(50);

    expect(attrs.needUpdate).toBe(true);
  });
});

describe('AttributeTransform：颜色插值的每个通道', () => {
  it('opacity / fill / fillOpacity / stroke / strokeOpacity 都按进度插值', () => {
    const V: Record<string, unknown> = {opacity: 0, fill: '#000000', fillOpacity: 0, stroke: '#000000', strokeOpacity: 0};
    const t = new AttributeTransform(V);
    t.attr('opacity', 1);
    t.attr('fill', '#ffffff');
    t.attr('fillOpacity', 1);
    t.attr('stroke', '#ff0000');
    t.attr('strokeOpacity', 1);

    t.interpolate(0);
    t.interpolate(1000);

    expect(V.opacity).toBe(1);
    expect(V.fillOpacity).toBe(1);
    expect(V.strokeOpacity).toBe(1);
    expect(V.fill).not.toBe('#000000');
    expect(V.stroke).not.toBe('#000000');
  });
});

describe('GraphicsTransform：第二次设置从上一段终点出发', () => {
  it('translate / rotate / scale 各连设两次', () => {
    const V = {tx: 0, ty: 0, sx: 1, sy: 1, rotate: 0};
    const t = new GraphicsTransform(V);

    t.translate(10, 10);
    t.translate(20, 20);
    expect(t.attrs.translate).toEqual([10, 10, 20, 20]);

    t.rotate(1);
    t.rotate(2);
    expect(t.attrs.rotate).toEqual([1, 2]);

    t.scale(2, 2);
    t.scale(3, 3);
    expect(t.attrs.scale).toEqual([2, 2, 3, 3]);
  });
});

describe('ArcTransform / SectorTransform：端点可反复改', () => {
  it('arc 的 endAngle 第二次设置保留起点', () => {
    const t = new ArcTransform({startAngle: 0, endAngle: 1});
    t.endAngle(2);
    t.endAngle(3);

    expect(t.attrs.endAngle).toEqual([1, 3]);
  });

  it('sector 的四个端点都支持覆盖', () => {
    const t = new SectorTransform({startAngle: 0, endAngle: 1, innerRadius: 0, outerRadius: 1});
    t.startAngle(1);
    t.startAngle(2);
    t.endAngle(1);
    t.endAngle(2);
    t.innerRadius(1);
    t.innerRadius(2);
    t.outerRadius(1);
    t.outerRadius(2);

    expect(t.attrs.startAngle).toEqual([0, 2]);
    expect(t.attrs.endAngle).toEqual([1, 2]);
    expect(t.attrs.innerRadius).toEqual([0, 2]);
    expect(t.attrs.outerRadius).toEqual([1, 2]);
  });
});

describe('ClipBoxTransform：还没给 box 时不动内部路径', () => {
  it('没有 box() 过就 interpolate 不抛，也不改 clipPath', () => {
    const clip = new ClipBoxTransform({id: 'k', path: ''});

    expect(() => clip.interpolate(0)).not.toThrow();
    expect(clip.clipPath.path).toBe('');
  });

  it('bt 方向的路径与 lr / tb / rl 不同', () => {
    const dirs = ['lr', 'rl', 'tb', 'bt'];
    const paths = dirs.map(dir => {
      const clip = new ClipBoxTransform({id: 'k', path: ''});
      clip.type = dir as 'lr';
      clip.box(BoundingBox.fromRect(0, 0, 10, 10));
      clip.interpolate(0);
      clip.interpolate(150);
      return clip.clipPath.path;
    });

    expect(new Set(paths).size).toBe(4);
  });
});

describe('序列化：一整个来回', () => {
  const makeApp = () => new App({width: 200, height: 100});

  it('渐变 / 裁剪 / options / data / 变换都能存下来并恢复', () => {
    const app = makeApp();
    const layer = app.scene.getLayer('default')!;

    const node = SceneNode.create('arc', {fill: 'red'});
    node.shape.from(10, 0, Math.PI, 1);
    node.shape.options(2);
    node.attrs.gradient(grad({stops: [[0, '#000']]}));
    node.attrs.clip(clipOf({path: 'M0 0 L10 0 L10 10 Z'}));
    node.setName('arc-node');
    node.setZ(3);
    node.translate(5, 6);
    node.rotate(0.5);
    node.scale(2, 2);
    node.data = {role: 'test'};
    layer.add(node);

    const json = app.toJSON();
    const re = deserialize(json, {})[0].children[0] as unknown as SceneNode;

    expect(re.shape.options).toBeDefined();
    expect(re.attrs.gradientOptions?.type).toBe('linear');
    expect(re.attrs.clipPath?.path).toBe('M0 0 L10 0 L10 10 Z');
    expect(re.name).toBe('arc-node');
    expect(re.z).toBe(3);
    expect(Array.from(re.translation)).toEqual([5, 6]);
    expect(re.rotation).toBeCloseTo(0.5);
    expect(Array.from(re.scaling)).toEqual([2, 2]);
    expect(re.data).toEqual({role: 'test'});

    app.dispose();
  });

  it('visible=false / display=false 会被恢复', () => {
    const app = makeApp();
    const node = SceneNode.create('rect', {fill: 'red'});
    node.shape.from(0, 0, 10, 10);
    node.setVisible(false);
    node.setDisplay(false);
    app.scene.getLayer('default')!.add(node);

    const json = app.toJSON();
    const re = deserialize(json, {})[0].children[0] as unknown as SceneNode;

    expect(re.visible).toBe(false);
    expect(re.display).toBe(false);

    app.dispose();
  });

  it('rectBuffer 与未知形状不进快照（它们的几何没法用参数复原）', () => {
    const app = makeApp();
    const layer = app.scene.getLayer('default')!;
    layer.add(SceneNode.create('rectBuffer', {fill: 'red'}));
    layer.add(SceneNode.create('rect', {fill: 'blue'}));

    const json = app.toJSON();

    expect(json.layers[0].children).toHaveLength(1);

    app.dispose();
  });

  it('组节点递归序列化，事件层被跳过', () => {
    const app = makeApp();
    const layer = app.scene.getLayer('default')!;
    const group = new Group();
    group.setName('g');
    const inner = SceneNode.create('rect', {fill: 'red'});
    inner.shape.from(0, 0, 5, 5);
    group.add(inner);
    layer.add(group);

    const json = app.toJSON();

    expect(json.layers.map(l => l.name)).not.toContain('__event__');
    const g = json.layers[0].children[0] as unknown as {children: unknown[]};
    expect(g.children).toHaveLength(1);

    app.dispose();
  });

  it('serialize() 直接传事件层时跳过它', () => {
    const app = makeApp();
    const eventLayer = app.scene.layers.find(l => l.isEventLayer)!;

    const json = serialize([eventLayer], 10, 10);

    expect(json.layers).toHaveLength(0);

    app.dispose();
  });

  it('层关掉裁剪时把 culling 记成 false', () => {
    const app = makeApp();
    const layer = app.scene.getLayer('default')!;
    layer.culling = false;

    const json = serialize([layer], 10, 10);

    expect((json.layers[0] as {culling?: boolean}).culling).toBe(false);

    app.dispose();
  });

  it('restoreFromJSON 重建层列表', () => {
    const app = makeApp();
    const node = SceneNode.create('rect', {fill: 'red'});
    node.shape.from(0, 0, 5, 5);
    app.scene.getLayer('default')!.add(node);
    const json = app.toJSON();

    app.restoreFromJSON(json);

    expect(app.scene.getLayer('default')!.children.length).toBeGreaterThan(0);

    app.dispose();
  });
});
