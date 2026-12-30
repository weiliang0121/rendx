import { afterEach, expect, it, vi } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';
import { renderChartCanvas, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';
import { BLUE, EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each(['canvas', 'svg'] as const)('%s 延迟层首次进入视口时挂到已有层下方，隐藏和清空不会残留', async (renderer) => {
  const app = mountApp({ renderer, lazyLayers: true, width: 100, height: 80 });
  const lower = app.getLayer('default')!;
  const top = app.addLayer('top', 5);
  lower.spatialIndex = true;
  lower.dirtyRect = true;
  const red = Node.create('rect', { fill: 'red' });
  red.shape.from(200, 20, 40, 40);
  const blue = Node.create('rect', { fill: 'blue' });
  blue.shape.from(30, 20, 20, 20);
  lower.add(red);
  top.add(blue);
  app.render();
  expect((await snapshot(app)).at(40, 30)).toEqual(BLUE);
  expect(app.scene.pick([210, 30])).toBe(red);
  expect(lower.hasRenderer).toBe(false);
  red.translate(-180, 0);
  app.render();
  expect([...app.container!.children]).toEqual([lower.renderer.el, top.renderer.el, app.observer.renderer.el]);
  const image = await snapshot(app);
  expect(image.at(25, 30)).toEqual(RED);
  expect(image.at(40, 30)).toEqual(BLUE);
  expect(app.scene.pick([40, 30])).toBe(blue);
  blue.visible = false;
  app.render();
  expect((await snapshot(app)).at(40, 30)).toEqual(RED);
  lower.remove(red);
  app.render();
  expect((await snapshot(app)).at(40, 30)).toEqual(EMPTY);
});

it('高 DPR 的空场景和非空场景按位图尺寸导出，空层不分配', () => {
  vi.stubGlobal('devicePixelRatio', 2);
  const app = mountApp({ renderer: 'canvas', width: 100, height: 80, layers: ['extra'], lazyLayers: true });
  const check = (color: number[]) => {
    const canvas = app.toCanvas();
    expect([canvas.width, canvas.height]).toEqual([200, 160]);
    expect([...canvas.getContext('2d')!.getImageData(120, 100, 1, 1).data]).toEqual(color);
    expect(app.getLayer('default')!.hasRenderer).toBe(false);
  };
  check(EMPTY);
  expect(app.container!.children).toHaveLength(1);
  const node = Node.create('rect', { fill: 'red' });
  node.shape.from(50, 40, 20, 20);
  app.getLayer('extra')!.add(node);
  check(RED);
  expect(app.container!.children).toHaveLength(2);
  app.clear();
  check(EMPTY);
});

it('无背景、无数据的静态图仍能导出空 SVG 和透明位图', () => {
  const spec = { plot: { width: 80, height: 40 }, data: [], channels: { x: 'x', y: 'y' } } as const;
  const svg = renderChartSVG(spec, { background: null });
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  expect(doc.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 80 40');
  expect(doc.querySelector('g')).toBeNull();
  const canvas = renderChartCanvas(spec, { background: null });
  expect([canvas.width, canvas.height]).toEqual([80 * devicePixelRatio, 40 * devicePixelRatio]);
  expect([...canvas.getContext('2d')!.getImageData(40, 20, 1, 1).data]).toEqual(EMPTY);
});
