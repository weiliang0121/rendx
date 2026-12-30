import { afterEach, describe, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';

import { cleanup, mountApp } from './helpers';

import type { App } from '@weiliang0121/rendx-engine';

afterEach(cleanup);

const SIZE = 400;
const ORIGIN = 200;

/** 画布上实际有颜色的像素范围 */
function paintedBounds(app: App) {
  const el = app.getLayer('default')!.renderer.el as HTMLCanvasElement;
  const { data, width, height } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  return { minX, minY, maxX: maxX + 1, maxY: maxY + 1 };
}

/**
 * 画一个节点，断言它的世界包围盒包住了真正画出来的像素。
 *
 * 包围盒是裁剪与命中的依据：比实际图形小，图形就会在还看得见的时候被视口裁剪丢掉，
 * 或者点在图形上却被判成没点中。只要求「包住」，不要求贴合。
 */
function expectBoxCoversPixels(node: Node, pad = 0) {
  const app = mountApp({ width: SIZE, height: SIZE });
  node.translate(ORIGIN, ORIGIN);
  app.scene.add(node);
  app.render();

  const painted = paintedBounds(app);
  expect(painted.minX, '什么都没画出来').toBeLessThan(Infinity);
  const box = node.getWorldBBox();
  expect(box, '没有包围盒').not.toBeNull();

  // 抗锯齿会向外渗 1px
  const tol = pad + 1;
  expect(box!.x).toBeLessThanOrEqual(painted.minX + tol);
  expect(box!.y).toBeLessThanOrEqual(painted.minY + tol);
  expect(box!.right).toBeGreaterThanOrEqual(painted.maxX - tol);
  expect(box!.bottom).toBeGreaterThanOrEqual(painted.maxY - tol);
}

const PI = Math.PI;

describe('包围盒包住画出来的像素', () => {
  it.each([
    ['第一象限', 0, PI / 2],
    ['跨过左侧', PI / 4, (7 * PI) / 4],
    ['从负角起', -PI / 2, PI / 2],
    ['大半圈', 0.1, 1.9 * PI],
    ['整圈', 0, 2 * PI],
    ['超过一圈的角度', 2.5 * PI, 3.5 * PI],
  ])('arc：%s', (_name, start, end) => {
    const node = Node.create('arc', { stroke: '#f00', strokeWidth: 2 });
    node.shape.from(100, start, end, 1);
    expectBoxCoversPixels(node, 1);
  });

  it.each([
    ['第一象限', 0, PI / 2],
    ['跨过左侧', PI / 4, (7 * PI) / 4],
    ['从负角起', -PI / 2, PI / 2],
    ['大半圈', 0.1, 1.9 * PI],
    ['超过一圈的角度', 2.5 * PI, 3.5 * PI],
  ])('sector：%s', (_name, start, end) => {
    const node = Node.create('sector', { fill: '#f00' });
    node.shape.from(100, start, end, 0.4, 1);
    expectBoxCoversPixels(node);
  });

  const zigzag: [number, number][] = [
    [-150, 0],
    [-90, -120],
    [-30, 110],
    [30, -100],
    [90, 120],
    [150, 0],
  ];

  it.each(['linear', 'natural', 'basis', 'bump-x', 'bump-y', 'monotone-x', 'step', 'cardinal', 'catmull-rom'])('curve：%s', (curve) => {
    // 圆角连接：尖角的斜接外凸属于描边几何，不归形状的包围盒管（裁剪与命中另按描边宽度留余量）
    const node = Node.create('curve', { stroke: '#f00', strokeWidth: 2, strokeLinejoin: 'round' });
    node.shape.options(curve, false);
    node.shape.from([zigzag]);
    expectBoxCoversPixels(node, 1);
  });

  it.each(['linear', 'natural', 'cardinal', 'catmull-rom'])('polygon：%s', (curve) => {
    const node = Node.create('polygon', { fill: '#f00' });
    node.shape.options(curve, true);
    node.shape.from([
      [-120, -80],
      [120, -100],
      [60, 130],
      [-140, 90],
    ]);
    expectBoxCoversPixels(node);
  });

  it.each(['linear', 'natural', 'catmull-rom'])('area：%s', (curve) => {
    const node = Node.create('area', { fill: '#f00' });
    node.shape.options(curve);
    node.shape.from([zigzag], [zigzag.map(([x]) => [x, 150] as [number, number])]);
    expectBoxCoversPixels(node);
  });

  it('path：贝塞尔与圆弧', () => {
    const node = Node.create('path', { fill: '#f00' });
    node.shape.from('M-100 0C-100 -150 100 -150 100 0A100 60 0 0 1 -100 0Z');
    expectBoxCoversPixels(node);
  });

  it('round：圆角矩形', () => {
    const node = Node.create('round', { fill: '#f00' });
    node.shape.options(20, 20);
    node.shape.from(-100, -60, 200, 120);
    expectBoxCoversPixels(node);
  });
});
