import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { BoundingBox } from '@weiliang0121/rendx-bounding';

import { App, Node, TextShape } from '../src/main';
import type { TextMeasureFn } from '../src/main';

const measure: TextMeasureFn = (text, { fontSize = 10 }) => BoundingBox.fromRect(0, 0, Array.from(text).length * fontSize, fontSize);

function setup() {
  const app = new App({ renderer: 'svg', width: 180, height: 150 });
  onTestFinished(() => app.dispose());
  const layer = app.getLayer('default')!;
  const node = Node.create('text', { fill: 'black', fontSize: 10, textAnchor: 'middle', dominantBaseline: 'middle' });
  layer.add(node);
  const drawn = () => Array.from(layer.renderer.el.querySelectorAll('text'), (el) => [el.textContent, Number(el.getAttribute('x')), Number(el.getAttribute('y'))]);
  return { app, layer, node, drawn };
}

describe('TextShape 多行排版', () => {
  it('默认按原文绘制一次。无测量环境保留显式换行，空行占位，不推测宽度', () => {
    const { app, node, drawn } = setup();
    const text = '甲乙\r\n\n丙\r丁';
    node.shape.from(text, 20, 10);
    app.render();
    expect(drawn()).toEqual([[text, 20, 10]]);
    node.shape.options({ maxWidth: 1 });
    app.render();
    expect(drawn()).toEqual([
      ['甲乙', 20, 10],
      ['丙', 20, 34],
      ['丁', 20, 46],
    ]);
    expect(node.getWorldBBox()).toBeNull();
    expect(app.scene.pick([20, 34])).toBeUndefined();
    node.shape.options();
    app.render();
    expect(drawn()).toEqual([[text, 20, 10]]);
    expect(node.shape.layout).toBeUndefined();
  });

  it.each([false, true])('逐行拾取随变换、字号、行宽和测量函数变化，spatialIndex=%s', (indexed) => {
    const { app, layer, node, drawn } = setup();
    layer.spatialIndex = indexed;
    node.translate(10, 5);
    node.shape.measure = vi.fn(measure);
    node.shape.from('甲乙丙丁\n\n戊', 50, 10);
    node.shape.options({ maxWidth: 30, lineHeight: 22 });
    app.render();
    expect(drawn()).toEqual([
      ['甲乙丙', 50, 10],
      ['丁', 50, 32],
      ['戊', 50, 76],
    ]);
    expect(node.getWorldBBox()?.toArray()).toEqual([45, 10, 30, 76]);
    expect(app.scene.pick([48, 15])).toBe(node);
    expect(app.scene.pick([48, 37])).toBeUndefined();
    expect(app.scene.pick([60, 37])).toBe(node);
    expect(app.scene.pick([60, 26])).toBeUndefined();
    expect(app.scene.pick([60, 59])).toBeUndefined();
    expect(app.scene.pick([60, 81])).toBe(node);
    vi.mocked(node.shape.measure).mockClear();
    layer.setDirty(true);
    app.render();
    expect(node.shape.measure).not.toHaveBeenCalled();

    node.shape.options({ lineHeight: 22, maxWidth: 40 });
    app.render();
    expect(app.scene.pick([60, 81])).toBeUndefined();
    expect(app.scene.pick([60, 59])).toBe(node);
    node.attrs.merge({ fontSize: 20, textAnchor: 'end', dominantBaseline: 'hanging' });
    app.render();
    expect(node.getWorldBBox()?.toArray()).toEqual([20, 15, 40, 86]);
    expect(app.scene.pick([44, 95])).toBe(node);
    expect(app.scene.pick([62, 21])).toBeUndefined();

    node.shape.measure = () => null;
    app.render();
    expect(node.getWorldBBox()).toBeNull();
    expect(app.scene.pick([44, 95])).toBeUndefined();
    expect(drawn()).toEqual([
      ['甲乙丙丁', 50, 10],
      ['戊', 50, 54],
    ]);
    node.shape.measure = measure;
    node.shape.from('', 50, 10);
    app.render();
    expect(node.getWorldBBox()).toBeNull();
    expect(drawn()).toEqual([]);
  });

  it('优先在空格处折行，超长单词和超宽字素不会丢字或拆分组合字符', () => {
    const node = Node.create('text');
    node.shape.measure = measure;
    node.shape.options({ maxWidth: 40 });
    node.shape.from('Hi all\nABCDE\n👩‍🚀a\u0301b', 0, 20);
    node.update();
    expect(node.shape.layout?.lines.map((line) => line.text)).toEqual(['Hi', 'all', 'ABCD', 'E', '👩‍🚀', 'áb']);
    node.shape.options({ maxWidth: 1 });
    node.shape.from('👩‍🚀a\u0301b', 0, 20);
    node.update();
    expect(node.shape.layout?.lines.map((line) => line.text)).toEqual(['👩‍🚀', 'á', 'b']);
    expect(node.shape.boundingBox.toArray()).toEqual([0, 10, 30, 34]);
  });

  it('能放下的整行只测量一次，长段落不逐个测量所有前缀', () => {
    const shape = new TextShape();
    const spy = vi.fn(measure);
    shape.measure = spy;
    shape.options({ maxWidth: 5000 });
    shape.from('x'.repeat(500), 0, 0);
    shape.build();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockClear();
    shape.from('x'.repeat(1001), 0, 0);
    shape.build();
    expect(shape.layout?.lines.map((line) => line.text.length)).toEqual([500, 500, 1]);
    expect(spy.mock.calls.length).toBeLessThan(50);
  });

  it('无法测量某一行时避免误裁整段，其他行仍可拾取', () => {
    const { app, node, drawn } = setup();
    node.shape.measure = (text, attrs) => (text === '?' ? null : measure(text, attrs));
    node.shape.options({ lineHeight: 30 });
    node.shape.from('A\n?', 30, -10);
    app.render();
    expect(drawn()).toEqual([
      ['A', 30, -10],
      ['?', 30, 20],
    ]);
    expect(node.getWorldBBox()).toBeNull();
    expect(node.hit([30, -10])).toBe(node);
    expect(node.hit([30, 20])).toBeUndefined();
  });

  it('快照只保存原文和排版参数，恢复时按当前字体重新排版，兼容单行快照', () => {
    const { app, layer, node, drawn } = setup();
    const options = { maxWidth: 20, lineHeight: 15 };
    node.shape.options(options);
    node.shape.from('ABCD', 40, 20);
    node.shape.measure = () => BoundingBox.fromRect(0, 0, 10, 10);
    options.maxWidth = 100;
    const single = Node.create('text');
    single.shape.from('A\nB', 25, 55);
    layer.add(single);
    app.render();
    const snapshot = JSON.parse(JSON.stringify(app.toJSON()));
    expect(snapshot.layers[0].children[0]).toMatchObject({ args: ['ABCD', 40, 20], options: [{ maxWidth: 20, lineHeight: 15 }] });
    expect(snapshot.layers[0].children[1]).not.toHaveProperty('options');
    node.shape.options();
    const previous = TextShape.defaultMeasure;
    onTestFinished(() => {
      TextShape.defaultMeasure = previous;
    });
    TextShape.defaultMeasure = measure;
    app.restoreFromJSON(snapshot);
    app.render();
    expect(drawn()).toEqual([
      ['AB', 40, 20],
      ['CD', 40, 35],
      ['A\nB', 25, 55],
    ]);
    expect(app.scene.pick([40, 35])).toBe(layer.children[0]);
  });

  it.each([0, -1, Infinity, NaN])('拒绝非法行宽或行高 %s', (value) => {
    const shape = new TextShape();
    expect(() => shape.options({ maxWidth: value })).toThrow(/maxWidth/);
    expect(() => shape.options({ lineHeight: value })).toThrow(/lineHeight/);
  });
});
