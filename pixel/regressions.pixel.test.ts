import { afterEach, describe, expect, it } from 'vitest';
import { Group, Node } from '@weiliang0121/rendx-engine';

import { BLUE, EMPTY, RED, cleanup, mountApp, near, snapshot } from './helpers';

afterEach(cleanup);

const rect = (x: number, y: number, w: number, h: number, attrs: Record<string, unknown> = { fill: '#ff0000' }) => {
  const node = Node.create('rect', attrs);
  node.shape.from(x, y, w, h);
  return node;
};

const BACKENDS = ['canvas', 'svg'] as const;

describe('重绘：画面必须跟上场景', () => {
  it.each(BACKENDS)('%s：从层上摘掉节点后来一次命中检测，下一帧仍然要重画', async (renderer) => {
    const app = mountApp({ renderer });
    const a = rect(0, 0, 80, 80);
    const b = rect(100, 100, 80, 80, { fill: '#0000ff' });
    app.scene.add(a);
    app.scene.add(b);
    app.render();

    app.getLayer('default')!.remove(a);
    app.scene.pick([150, 150]); // 下一帧之前的一次 pointermove
    app.render();

    const shot = await snapshot(app);
    expect(shot.at(40, 40)).toEqual(EMPTY);
    expect(near(shot.at(140, 140), BLUE)).toBe(true);
  });

  it.each(BACKENDS)('%s：第二帧节点变少，上一帧多出来的不留在画面上', async (renderer) => {
    const app = mountApp({ renderer });
    const nodes = [rect(0, 0, 40, 40), rect(60, 0, 40, 40), rect(120, 0, 40, 40)];
    nodes.forEach((n) => app.scene.add(n));
    app.render();

    const layer = app.getLayer('default')!;
    layer.remove(nodes[1]);
    layer.remove(nodes[2]);
    app.render();

    const shot = await snapshot(app);
    expect(near(shot.at(20, 20), RED)).toBe(true);
    expect(shot.at(80, 20)).toEqual(EMPTY);
    expect(shot.at(140, 20)).toEqual(EMPTY);
  });

  it.each(BACKENDS)('%s：路径换了形状，画出来的是新路径', async (renderer) => {
    const app = mountApp({ renderer });
    const node = Node.create('path', { fill: '#ff0000' });
    node.shape.from('M0 0H50V50H0Z');
    app.scene.add(node);
    app.render();
    expect(near((await snapshot(app)).at(25, 25), RED)).toBe(true);

    node.shape.from('M100 100H150V150H100Z');
    app.render();
    const shot = await snapshot(app);
    expect(shot.at(25, 25)).toEqual(EMPTY);
    expect(near(shot.at(125, 125), RED)).toBe(true);
  });
});

describe('两个后端画出来要一样', () => {
  it.each(BACKENDS)('%s：opacity 与 fillOpacity 相乘，不是互相覆盖', async (renderer) => {
    const app = mountApp({ renderer });
    app.scene.add(rect(0, 0, 100, 100, { fill: '#ff0000', opacity: 0.5, fillOpacity: 0.5 }));
    app.render();

    // 0.5 × 0.5 = 0.25 → alpha ≈ 64
    const [, , , alpha] = (await snapshot(app)).at(50, 50);
    expect(Math.abs(alpha - 64)).toBeLessThanOrEqual(4);
  });

  it.each(BACKENDS)('%s：描边同样吃 opacity × strokeOpacity', async (renderer) => {
    const app = mountApp({ renderer });
    const line = Node.create('line', { stroke: '#ff0000', strokeWidth: 20, opacity: 0.5, strokeOpacity: 0.5 });
    line.shape.from(0, 50, 100, 50);
    app.scene.add(line);
    app.render();

    const [, , , alpha] = (await snapshot(app)).at(50, 50);
    expect(Math.abs(alpha - 64)).toBeLessThanOrEqual(4);
  });

  it.each(BACKENDS)('%s：裁剪只留下路径以内的部分', async (renderer) => {
    const app = mountApp({ renderer });
    const node = rect(0, 0, 100, 100);
    node.attrs.clip({ id: 'half', path: 'M0 0H50V100H0Z' });
    app.scene.add(node);
    app.render();

    const shot = await snapshot(app);
    expect(near(shot.at(25, 50), RED)).toBe(true);
    expect(shot.at(75, 50)).toEqual(EMPTY);

    node.attrs.unclip();
    app.render();
    expect(near((await snapshot(app)).at(75, 50), RED)).toBe(true);
  });

  it.each(BACKENDS)('%s：线性渐变从左到右由红变蓝', async (renderer) => {
    const app = mountApp({ renderer });
    const node = rect(0, 0, 100, 100);
    node.attrs.gradient({
      id: 'lr',
      type: 'linear',
      direction: [0, 0, 1, 0],
      stops: [
        [0, '#ff0000'],
        [1, '#0000ff'],
      ],
    });
    app.scene.add(node);
    app.render();

    const shot = await snapshot(app);
    const left = shot.at(5, 50);
    const right = shot.at(95, 50);
    expect(left[0]).toBeGreaterThan(200);
    expect(left[2]).toBeLessThan(50);
    expect(right[2]).toBeGreaterThan(200);
    expect(right[0]).toBeLessThan(50);
  });
});

describe('可见性沿父链求值', () => {
  it.each(BACKENDS)('%s：从隐藏的组移到可见的组，节点重新可见', async (renderer) => {
    const app = mountApp({ renderer });
    const hidden = new Group();
    hidden.setVisible(false);
    const shown = new Group();
    app.scene.add(hidden);
    app.scene.add(shown);

    const node = rect(0, 0, 80, 80);
    hidden.add(node);
    app.render();
    expect((await snapshot(app)).at(40, 40)).toEqual(EMPTY);

    shown.add(node);
    app.render();
    expect(near((await snapshot(app)).at(40, 40), RED)).toBe(true);
  });

  it.each(BACKENDS)('%s：组 display=false 时整棵子树不画，恢复后回来', async (renderer) => {
    const app = mountApp({ renderer });
    const group = new Group();
    group.add(rect(0, 0, 80, 80));
    app.scene.add(group);
    group.setDisplay(false);
    app.render();
    expect((await snapshot(app)).at(40, 40)).toEqual(EMPTY);

    group.setDisplay(true);
    app.render();
    expect(near((await snapshot(app)).at(40, 40), RED)).toBe(true);
  });
});
