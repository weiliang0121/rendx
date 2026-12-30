import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { SvgRenderer } from '@weiliang0121/rendx-svg';
import { App, Group, Node } from '../src/main';
import type { Plugin } from '../src/main';

function setup(lazyLayers = true) {
  const factory = vi.fn((size: { width: number; height: number }) => new SvgRenderer(size));
  const app = new App({ width: 160, height: 90, lazyLayers, renderer: factory, layers: ['extra'] });
  const host = document.createElement('div');
  onTestFinished(() => app.dispose());
  return { app, host, factory, layer: app.getLayer('default')!, extra: app.getLayer('extra')! };
}

function rect() {
  const n = Node.create('rect', { fill: 'red' });
  n.shape.from(10, 10, 20, 20);
  return n;
}

describe('App.lazyLayers', () => {
  it('未指定尺寸也按默认视口裁剪，内容移入时才分配画布', () => {
    const app = new App({ renderer: 'svg', lazyLayers: true });
    onTestFinished(() => app.dispose());
    const layer = app.getLayer('default')!;
    const node = rect().translate(800, 0);
    layer.add(node);
    app.render();
    expect(layer.hasRenderer).toBe(false);
    node.translate(0, 0);
    app.render();
    expect(layer.hasRenderer).toBe(true);
    expect(layer.renderer.el.querySelector('rect')).not.toBeNull();
  });

  it('默认仍按层创建渲染器', () => {
    const { app, factory, host } = setup(false);
    expect(factory).toHaveBeenCalledTimes(3);
    app.mount(host);
    expect(host.querySelectorAll('svg')).toHaveLength(3);
  });

  it('空层只保留场景结构，挂载、空组、隐藏、清除和调整尺寸都不创建后端', () => {
    const { app, layer, host, factory } = setup();
    app.mount(host);
    layer.add(new Group());
    const node = rect();
    node.visible = false;
    layer.add(node);
    app.render();
    expect(layer.hasRenderer).toBe(false);
    expect(app.scene.pick([12, 12])).toBeUndefined();
    app.resize(320, 180);
    app.render();
    app.clear();
    expect(app.toJSON().layers.map((l) => l.name)).toEqual(['default', 'extra']);
    expect(factory).toHaveBeenCalledTimes(1);
    layer.add(rect());
    app.render();
    expect(factory).toHaveBeenLastCalledWith({ width: 320, height: 180 });
    expect(layer.hasRenderer).toBe(true);
    expect(host.querySelector('rect')).not.toBeNull();
    const renderer = layer.renderer;
    app.clear();
    expect(layer.renderer).toBe(renderer);
    expect(host.querySelector('rect')).toBeNull();
    expect(factory).toHaveBeenCalledTimes(2);
  });

  it('按逻辑顺序插入晚创建的层，同索引也保持注册顺序，事件层置顶', () => {
    const { app, host, layer, extra } = setup();
    extra.add(rect());
    app.render();
    app.mount(host);
    const peer = app.addLayer('peer', 1);
    const early = app.addLayer('early', -3);
    const renderer = peer.renderer;
    expect(renderer.el.parentNode).toBe(app.container);
    early.add(rect());
    layer.add(rect());
    app.render();
    expect([...app.container!.children]).toEqual([early.renderer.el, layer.renderer.el, extra.renderer.el, renderer.el, app.observer.renderer.el]);
    expect(renderer.el.style.pointerEvents).toBe('none');
    expect(renderer.el.style.zIndex).toBe('1');
    expect(app.scene.pick([12, 12])).toBe(extra.children[0]);
  });

  it('快照只描述内容，新建应用与就地恢复都按接收方的分配策略绘制', () => {
    const { app, host } = setup();
    app.addLayer('restored', 9).add(rect());
    const json = app.toJSON();
    const copy = App.fromJSON(json, { renderer: 'svg', lazyLayers: true });
    onTestFinished(() => copy.dispose());
    expect(copy.getLayer('restored')!.hasRenderer).toBe(false);
    copy.render();
    expect(copy.getLayer('restored')!.hasRenderer).toBe(true);
    expect(copy.getLayer('default')!.hasRenderer).toBe(false);
    app.mount(host);
    app.scene.removeLayer('restored');
    app.restoreFromJSON(json);
    expect(host.querySelectorAll('svg')).toHaveLength(1);
    app.render();
    expect(host.querySelectorAll('svg')).toHaveLength(2);
    expect(host.querySelectorAll('rect')).toHaveLength(1);
  });

  it('共享、卸载和安装回滚都不会唤醒未使用的图层', () => {
    const { app, host, factory } = setup();
    app.mount(host);
    const plugin = (name: string): Plugin => ({ name, layers: [{ name: 'shared' }], install() {} });
    const a = plugin('a');
    const b = plugin('b');
    app.use(a).use(b);
    const layer = app.getLayer('shared')!;
    app.unuse(a);
    expect(app.getLayer('shared')).toBe(layer);
    app.unuse(b);
    expect(app.getLayer('shared')).toBeUndefined();
    expect(() => layer.renderer).toThrow(/disposed/);
    expect(() =>
      app.use({
        ...plugin('bad'),
        install() {
          throw new Error('oops');
        },
      }),
    ).toThrow('oops');
    expect(app.getLayer('shared')).toBeUndefined();
    expect(factory).toHaveBeenCalledTimes(1);
  });
});
