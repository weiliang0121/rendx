import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { SvgRenderer } from '../src/main';

/**
 * 保留模式：一帧 = clear() → 绘制 → flush()。DOM 跨帧复用，只写差异。
 *
 * 这里不看「画得对不对」（那是 pixel/ 里真实浏览器的事），只看 DOM 的去留与写入次数。
 */
describe('SvgRenderer — 跨帧复用 DOM', () => {
  let renderer: SvgRenderer;

  beforeEach(() => {
    renderer = new SvgRenderer({ width: 200, height: 200 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** 画一帧：每个条目是一个节点（save → setTransform → 绘制 → restore），与引擎的调用顺序一致 */
  function frame(nodes: { tag?: 'rect' | 'circle'; x: number; attrs?: Record<string, unknown> }[], flush = true) {
    renderer.clear();
    for (const { tag = 'rect', x, attrs = { fill: 'red' } } of nodes) {
      renderer.save();
      renderer.setTransform(1, 0, 0, 1, x, 0);
      renderer.setAttributes(attrs);
      if (tag === 'rect') renderer.rect(0, 0, 10, 10);
      else renderer.circle(0, 0, 5);
      renderer.restore();
    }
    if (flush) renderer.flush();
  }

  const shapes = () => Array.from(renderer.el.querySelectorAll('rect, circle'));

  it('场景没变的一帧：元素还是那几个，一次 DOM 写入都没有', () => {
    frame([{ x: 0 }, { x: 20 }, { x: 40 }]);
    const before = shapes();

    const set = vi.spyOn(Element.prototype, 'setAttribute');
    const remove = vi.spyOn(Element.prototype, 'removeAttribute');
    const insert = vi.spyOn(Node.prototype, 'insertBefore');
    frame([{ x: 0 }, { x: 20 }, { x: 40 }]);

    expect(shapes()).toEqual(before);
    expect(shapes().every((el, i) => el === before[i])).toBe(true);
    expect(set).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
  });

  it('只有一个节点动了：只写那一个 transform', () => {
    frame([{ x: 0 }, { x: 20 }, { x: 40 }]);

    const set = vi.spyOn(Element.prototype, 'setAttribute');
    frame([{ x: 0 }, { x: 25 }, { x: 40 }]);

    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith('transform', 'matrix(1 0 0 1 25 0)');
  });

  it('节点变少：多出来的元素在 flush 时摘掉', () => {
    frame([{ x: 0 }, { x: 20 }, { x: 40 }]);
    frame([{ x: 0 }]);

    expect(shapes()).toHaveLength(1);
  });

  it('没调 flush 也会收尾：clear() 排的微任务兜底', async () => {
    frame([{ x: 0 }, { x: 20 }, { x: 40 }]);
    frame([{ x: 0 }], false);
    expect(shapes()).toHaveLength(3);

    await Promise.resolve();

    expect(shapes()).toHaveLength(1);
  });

  it('clear() 之后直接 flush()：画面清空，但根 <g> 还在，接着能画', () => {
    frame([{ x: 0 }, { x: 20 }]);

    renderer.clear();
    renderer.flush();
    expect(shapes()).toHaveLength(0);

    renderer.rect(0, 0, 10, 10);
    expect(shapes()).toHaveLength(1);
  });

  it('同一个位置换了图形种类：换成新标签的元素，旧的不留', () => {
    frame([{ x: 0 }, { x: 20 }]);
    frame([{ tag: 'circle', x: 0 }, { x: 20 }]);

    expect(shapes().map((el) => el.localName)).toEqual(['circle', 'rect']);
  });

  it('上一帧有、这一帧没有的属性被摘掉', () => {
    frame([{ x: 0, attrs: { fill: 'red', stroke: 'blue', strokeWidth: 2 } }]);
    expect(shapes()[0].getAttribute('stroke-width')).toBe('2');

    frame([{ x: 0, attrs: { fill: 'green' } }]);

    const el = shapes()[0];
    expect(el.getAttribute('fill')).toBe('green');
    expect(el.hasAttribute('stroke')).toBe(false);
    expect(el.hasAttribute('stroke-width')).toBe(false);
  });

  it('这一帧没设 transform 的 <g>，上一帧留下的 transform 被摘掉', () => {
    frame([{ x: 30 }]);
    const g = shapes()[0].parentElement!;
    expect(g.getAttribute('transform')).toBe('matrix(1 0 0 1 30 0)');

    renderer.clear();
    renderer.save();
    renderer.setAttributes({ fill: 'red' });
    renderer.rect(0, 0, 10, 10);
    renderer.restore();
    renderer.flush();

    expect(shapes()[0].parentElement).toBe(g);
    expect(g.hasAttribute('transform')).toBe(false);
  });

  it('文本内容变了才写', () => {
    const draw = (text: string) => {
      renderer.clear();
      renderer.setAttributes({ fill: 'red' });
      renderer.text(text, 0, 0);
      renderer.flush();
    };
    draw('a');
    const el = renderer.el.querySelector('text')!;

    draw('b');

    expect(renderer.el.querySelector('text')).toBe(el);
    expect(el.textContent).toBe('b');
  });
});

describe('SvgRenderer — 定义跨帧保留', () => {
  let renderer: SvgRenderer;
  const gradient = (color: string) => ({
    id: 'g',
    type: 'linear' as const,
    direction: [0, 0, 1, 0],
    stops: [
      [0, color],
      [1, '#fff'],
    ] as [number, string][],
  });

  beforeEach(() => {
    renderer = new SvgRenderer({ width: 200, height: 200 });
  });

  it('同名渐变和裁剪各自复用，其他实例、外部引用和调用方属性不受影响', () => {
    const attrs = { fill: 'url(#g)', stroke: 'url(#g)', clipPath: 'url(#g)' };
    const draw = (r: SvgRenderer) => {
      r.clear();
      for (let i = 0; i < 2; i++) {
        r.gradient(gradient('#000'));
        r.clipPath({ id: 'g', path: 'M0 0H10V10Z' });
        r.setAttributes(attrs);
        r.rect(0, 0, 10, 10);
      }
      r.setAttributes({ fill: 'url(#external)', clipPath: 'url(#external)' });
      r.circle(0, 0, 10);
      r.flush();
      const defs = r.el.querySelectorAll('defs > *');
      expect(defs).toHaveLength(2);
      for (const el of r.el.querySelectorAll('rect')) {
        expect(el.getAttribute('fill')).toBe(`url(#${defs[0].id})`);
        expect(el.getAttribute('stroke')).toBe(`url(#${defs[0].id})`);
        expect(el.getAttribute('clip-path')).toBe(`url(#${defs[1].id})`);
      }
      const external = r.el.querySelector('circle')!;
      expect(external.getAttribute('fill')).toBe('url(#external)');
      expect(external.getAttribute('clip-path')).toBe('url(#external)');
      return [defs[0].id, defs[1].id];
    };
    const ids = draw(renderer);
    expect(draw(renderer)).toEqual(ids);
    expect(new Set([...ids, ...draw(new SvgRenderer())]).size).toBe(4);
    expect(attrs).toEqual({ fill: 'url(#g)', stroke: 'url(#g)', clipPath: 'url(#g)' });
  });

  it('渐变没变：还是同一个元素；同一帧里 N 个节点引用只留一份', () => {
    renderer.clear();
    for (let i = 0; i < 5; i++) renderer.gradient(gradient('#000'));
    renderer.flush();
    const el = renderer.el.querySelector('defs linearGradient');
    expect(renderer.el.querySelectorAll('defs linearGradient')).toHaveLength(1);

    renderer.clear();
    renderer.gradient(gradient('#000'));
    renderer.flush();

    expect(renderer.el.querySelector('defs linearGradient')).toBe(el);
  });

  it('渐变变了：换成新的定义，旧的不留', () => {
    renderer.clear();
    renderer.gradient(gradient('#000'));
    renderer.flush();

    renderer.clear();
    renderer.gradient(gradient('#f00'));
    renderer.flush();

    const defs = renderer.el.querySelectorAll('defs linearGradient');
    expect(defs).toHaveLength(1);
    expect(defs[0].querySelector('stop')!.getAttribute('stop-color')).toBe('#f00');
  });

  it('裁剪路径变了：元素不换，只改 d', () => {
    renderer.clear();
    renderer.clipPath({ id: 'c', path: 'M0 0H10V10Z' });
    renderer.flush();
    const el = renderer.el.querySelector('defs clipPath');

    renderer.clear();
    renderer.clipPath({ id: 'c', path: 'M0 0H20V20Z' });
    renderer.flush();

    expect(renderer.el.querySelector('defs clipPath')).toBe(el);
    expect(el!.querySelector('path')!.getAttribute('d')).toBe('M0 0H20V20Z');
  });

  it('这一帧没人引用的定义被摘掉', () => {
    renderer.clear();
    renderer.clipPath({ id: 'c', path: 'M0 0H10V10Z' });
    renderer.gradient(gradient('#000'));
    renderer.flush();

    renderer.clear();
    renderer.flush();

    expect(renderer.el.querySelector('defs')!.children).toHaveLength(0);
  });

  it('清空后直接绘制新图形，不再引用上一帧的渐变和裁剪', () => {
    renderer.clear();
    renderer.gradient(gradient('#000'));
    renderer.clipPath({ id: 'c', path: 'M0 0H10V10Z' });
    renderer.setAttributes({ fill: 'url(#g)', clipPath: 'url(#c)' });
    renderer.rect(0, 0, 10, 10);
    renderer.flush();
    const rect = renderer.el.querySelector('rect')!;
    expect(rect.hasAttribute('fill')).toBe(true);
    expect(rect.hasAttribute('clip-path')).toBe(true);

    renderer.clear();
    renderer.rect(0, 0, 10, 10);
    renderer.flush();
    expect(renderer.el.querySelector('rect')).toBe(rect);
    expect(renderer.el.querySelector('defs > *')).toBeNull();
    expect(rect.hasAttribute('fill')).toBe(false);
    expect(rect.hasAttribute('clip-path')).toBe(false);
  });
});
