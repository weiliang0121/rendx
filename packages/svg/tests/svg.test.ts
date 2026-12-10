import { describe, it, expect, beforeEach } from 'vitest';
import { SvgRenderer } from '../src/main';

describe('SvgRenderer', () => {
  let renderer: SvgRenderer;

  beforeEach(() => {
    renderer = new SvgRenderer({ width: 800, height: 600 });
  });

  describe('constructor', () => {
    it('creates an SVG element', () => {
      expect(renderer.el.tagName).toBe('svg');
      expect(renderer.el.namespaceURI).toBe('http://www.w3.org/2000/svg');
    });

    it('uses default size when not specified', () => {
      const r = new SvgRenderer();
      const size = r.getSize();
      expect(size.width).toBe(300);
      expect(size.height).toBe(150);
    });

    it('contains defs and g elements', () => {
      const defs = renderer.el.querySelector('defs');
      const g = renderer.el.querySelector('g');
      expect(defs).not.toBeNull();
      expect(g).not.toBeNull();
    });
  });

  describe('getSize', () => {
    it('returns the configured size', () => {
      const size = renderer.getSize();
      expect(size.width).toBe(800);
      expect(size.height).toBe(600);
    });
  });

  describe('resize', () => {
    it('updates SVG dimensions', () => {
      renderer.resize({ width: 1024, height: 768 });
      const size = renderer.getSize();
      expect(size.width).toBe(1024);
      expect(size.height).toBe(768);
    });
  });

  describe('dispose', () => {
    it('removes the SVG element', () => {
      const parent = document.createElement('div');
      parent.appendChild(renderer.el);
      renderer.dispose();
      expect(parent.children.length).toBe(0);
    });
  });

  describe('clear', () => {
    it('resets SVG content', () => {
      renderer.clear();
      // After clear, should have a fresh g element
      const g = renderer.el.querySelector('g g');
      expect(g).not.toBeNull();
    });
  });

  describe('save / restore', () => {
    it('creates nested g elements on save', () => {
      renderer.save();
      renderer.restore();
      // Should not throw
    });

    it('multiple save/restore cycles work', () => {
      renderer.save();
      renderer.save();
      renderer.restore();
      renderer.restore();
    });
  });

  describe('transform operations', () => {
    it('translate adds transform', () => {
      renderer.save(true);
      renderer.translate(10, 20);
      renderer.restore();
    });

    it('rotate adds transform', () => {
      renderer.save(true);
      renderer.rotate(Math.PI / 4);
      renderer.restore();
    });

    it('scale adds transform', () => {
      renderer.save(true);
      renderer.scale(2, 2);
      renderer.restore();
    });

    it('setTransform sets matrix', () => {
      renderer.save(true);
      renderer.setTransform(1, 0, 0, 1, 10, 20);
      renderer.restore();
    });
  });

  describe('setAttributes', () => {
    it('accepts attribute object', () => {
      expect(() => renderer.setAttributes({ fill: 'red', stroke: '#333' })).not.toThrow();
    });
  });

  describe('drawing methods', () => {
    it('rect creates SVG rect element', () => {
      renderer.setAttributes({ fill: 'red' });
      renderer.rect(10, 20, 100, 50);
      const rect = renderer.el.querySelector('rect');
      expect(rect).not.toBeNull();
      expect(rect!.getAttribute('width')).toBe('100');
      expect(rect!.getAttribute('x')).toBe('10');
    });

    it('circle creates SVG circle element', () => {
      renderer.setAttributes({ fill: 'blue' });
      renderer.circle(50, 60, 25);
      const circle = renderer.el.querySelector('circle');
      expect(circle).not.toBeNull();
      expect(circle!.getAttribute('cx')).toBe('50');
      expect(circle!.getAttribute('r')).toBe('25');
    });

    it('path creates SVG path element', () => {
      renderer.setAttributes({ fill: 'green' });
      renderer.path('M0 0 L100 0 L100 100 Z');
      const path = renderer.el.querySelector('path');
      expect(path).not.toBeNull();
      expect(path!.getAttribute('d')).toBe('M0 0 L100 0 L100 100 Z');
    });

    it('text creates SVG text element', () => {
      renderer.setAttributes({ fill: '#333' });
      renderer.text('Hello', 50, 50);
      const text = renderer.el.querySelector('text');
      expect(text).not.toBeNull();
    });

    it('line creates SVG line element', () => {
      renderer.setAttributes({ stroke: '#000' });
      renderer.line(0, 0, 100, 100);
      const line = renderer.el.querySelector('line');
      expect(line).not.toBeNull();
      expect(line!.getAttribute('x2')).toBe('100');
    });

    it('image：字符串源原样写进 href，并压平纵横比', () => {
      renderer.image('data:image/png;base64,AAAA', 10, 20, 30, 40);
      const img = renderer.el.querySelector('image')!;
      expect(img).not.toBeNull();
      expect(img.getAttribute('href')).toBe('data:image/png;base64,AAAA');
      expect(img.getAttribute('x')).toBe('10');
      expect(img.getAttribute('y')).toBe('20');
      expect(img.getAttribute('width')).toBe('30');
      expect(img.getAttribute('height')).toBe('40');
      // 引擎已经算好目标的宽高，SVG 不能再按原图比例缩一次
      expect(img.getAttribute('preserveAspectRatio')).toBe('none');
    });

    it('image：元素源取它的 src', () => {
      const source = document.createElement('img');
      source.src = 'https://example.com/a.png';
      renderer.image(source, 0, 0, 10, 10);
      expect(renderer.el.querySelector('image')!.getAttribute('href')).toBe(source.src);
    });

    it('image：元素源没有 src 时写空串，而不是 "undefined"', () => {
      renderer.image(document.createElement('img'), 0, 0, 10, 10);
      expect(renderer.el.querySelector('image')!.getAttribute('href')).toBe('');
    });

    it('image：canvas 这类没有 src 的源也写空串', () => {
      // CanvasImageSource 里只有 img / video 有 src；canvas、ImageBitmap 都没有，
      // 写成 "undefined" 会让浏览器去请求一个叫 undefined 的文件
      renderer.image(document.createElement('canvas'), 0, 0, 10, 10);
      expect(renderer.el.querySelector('image')!.getAttribute('href')).toBe('');
    });
  });

  describe('restore 的边界', () => {
    it('在根层 restore() 不会把根 g 弹掉', () => {
      renderer.clear();
      // clear 之后栈里只剩根 g；多按几次 restore 也不能让后续绘制无处可去
      renderer.restore();
      renderer.restore();
      renderer.rect(0, 0, 10, 10);

      const root = renderer.el.querySelector('g')!;
      expect(root.children.length).toBe(1);
      expect(root.children[0].querySelector('rect')).not.toBeNull();
    });
  });

  describe('gradient', () => {
    it('creates gradient definition', () => {
      renderer.gradient({
        id: 'test-grad',
        type: 'linear',
        direction: [0, 0, 1, 0],
        stops: [
          [0, '#000'],
          [1, '#fff'],
        ],
      });
      const grad = renderer.el.querySelector('defs linearGradient');
      expect(grad).not.toBeNull();
    });
  });

  describe('clipPath', () => {
    it('creates clipPath definition', () => {
      renderer.clipPath({ id: 'clip1', path: 'M0 0 L100 0 L100 100 Z' });
      const clip = renderer.el.querySelector('defs clipPath');
      expect(clip).not.toBeNull();
    });

    it('同一 id 只写一份 defs：draw() 是逐节点调过来的', () => {
      const clip = { id: 'shared', path: 'M0 0 L100 0 L100 100 Z' };
      for (let i = 0; i < 5; i++) renderer.clipPath(clip);
      expect(renderer.el.querySelectorAll('defs clipPath').length).toBe(1);
    });

    it('不同 id 各写一份', () => {
      renderer.clipPath({ id: 'a', path: 'M0 0 L10 0 L10 10 Z' });
      renderer.clipPath({ id: 'b', path: 'M0 0 L20 0 L20 20 Z' });
      expect(renderer.el.querySelectorAll('defs clipPath').length).toBe(2);
    });

    it('没有 id 的裁剪框照样写出来，且无法去重', () => {
      // id 是去重表的键；没有 id 就没有身份可言，只能每次都写
      renderer.clipPath({ id: '', path: 'M0 0 L10 0 L10 10 Z' });
      renderer.clipPath({ id: '', path: 'M0 0 L10 0 L10 10 Z' });
      expect(renderer.el.querySelectorAll('defs clipPath').length).toBe(2);
      expect(renderer.el.querySelector('defs clipPath')!.getAttribute('id')).toBe('');
    });

    it('clear 之后去重表重置，下一帧会重新写定义', () => {
      const clip = { id: 'shared', path: 'M0 0 L100 0 L100 100 Z' };
      renderer.clipPath(clip);
      renderer.clear();
      renderer.flush();
      expect(renderer.el.querySelectorAll('defs clipPath').length).toBe(0);
      renderer.clear();
      // 路径变了之后重写的是新路径，而不是被第一帧的去重表挡住
      clip.path = 'M0 0 L50 0 L50 50 Z';
      renderer.clipPath(clip);
      const path = renderer.el.querySelector('defs clipPath path');
      expect(renderer.el.querySelectorAll('defs clipPath').length).toBe(1);
      expect(path?.getAttribute('d')).toBe('M0 0 L50 0 L50 50 Z');
    });
  });
});
