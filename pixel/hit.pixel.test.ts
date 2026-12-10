import { afterEach, describe, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';

import { RED, cleanup, mountApp, near, snapshot } from './helpers';

afterEach(cleanup);

const SIZE = 300;
const PI = Math.PI;

/**
 * 命中检测与画面逐点对账：画上去的地方点得中，没画的地方点不中。
 * 半透明的像素（抗锯齿的边缘）两边都说得通，跳过。
 */
async function expectHitMatchesPixels(make: () => Node) {
  const app = mountApp({ width: SIZE, height: SIZE });
  const node = make();
  app.scene.add(node);
  app.render();
  const shot = await snapshot(app);

  let painted = 0;
  const wrong: string[] = [];
  for (let y = 3; y < SIZE; y += 6) {
    for (let x = 3; x < SIZE; x += 6) {
      const alpha = shot.at(x, y)[3];
      if (alpha !== 0 && alpha !== 255) continue;
      // 取像素中心：整数坐标正好压在像素边界上，贴边的那一格两边都算得通
      const hit = app.scene.pick([x + 0.5, y + 0.5]) === node;
      if (alpha === 255) painted++;
      if (hit !== (alpha === 255)) wrong.push(`(${x},${y}) 画了=${alpha === 255} 命中=${hit}`);
    }
  }
  expect(painted, '采样点里没有一个落在图形上').toBeGreaterThan(5);
  expect(wrong).toEqual([]);
}

describe('命中检测与画面一致', () => {
  it('旋转 + 缩放过的矩形', async () => {
    await expectHitMatchesPixels(() => {
      const node = Node.create('rect', { fill: '#f00' });
      node.shape.from(-60, -30, 120, 60);
      node.translate(150, 150);
      node.rotate(PI / 5);
      node.scale(1.4, 0.8);
      return node;
    });
  });

  it('大半圈的粗圆弧（描边命中）', async () => {
    await expectHitMatchesPixels(() => {
      const node = Node.create('arc', { stroke: '#f00', strokeWidth: 24 });
      node.shape.from(90, PI / 4, (7 * PI) / 4, 1);
      node.translate(150, 150);
      return node;
    });
  });

  it('越过数据点的平滑曲线（填充命中）', async () => {
    await expectHitMatchesPixels(() => {
      const node = Node.create('polygon', { fill: '#f00' });
      node.shape.options('catmull-rom', true);
      node.shape.from([
        [60, 80],
        [240, 60],
        [200, 230],
        [70, 210],
      ]);
      return node;
    });
  });

  it('带尖角的折线路径：斜接外凸的部分也点得中', async () => {
    await expectHitMatchesPixels(() => {
      const node = Node.create('path', { stroke: '#f00', strokeWidth: 16, fill: 'none' });
      node.shape.from('M40 220L150 60L260 220');
      return node;
    });
  });
});

describe('视口裁剪不丢看得见的东西', () => {
  it('几何在画布外、描边伸进画布的节点仍然要画', async () => {
    const app = mountApp({ width: SIZE, height: SIZE });
    const node = Node.create('rect', { fill: 'none', stroke: '#f00', strokeWidth: 40 });
    node.shape.from(-100, 50, 90, 200); // 右边缘 x = -10，描边外沿到 x = 10
    app.scene.add(node);
    app.render();

    expect(near((await snapshot(app)).at(4, 150), RED)).toBe(true);
  });

  it('拖回画布里的节点重新出现（包围盒缓存跟着矩阵走）', async () => {
    const app = mountApp({ width: SIZE, height: SIZE });
    const node = Node.create('rect', { fill: '#f00' });
    node.shape.from(0, 0, 50, 50);
    node.translate(-500, -500);
    app.scene.add(node);
    app.render();

    node.translate(100, 100);
    app.render();
    expect(near((await snapshot(app)).at(125, 125), RED)).toBe(true);
    expect(app.scene.pick([125, 125])).toBe(node);

    app.scene.translate(60, 0);
    app.render();
    expect(near((await snapshot(app)).at(185, 125), RED)).toBe(true);
    expect(app.scene.pick([185, 125])).toBe(node);
    expect(app.scene.pick([110, 125])).toBeUndefined();
  });
});
