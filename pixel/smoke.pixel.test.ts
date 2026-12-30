import { afterEach, describe, expect, it } from 'vitest';
import { Node } from '@weiliang0121/rendx-engine';

import { BLUE, EMPTY, RED, cleanup, mountApp, near, snapshot } from './helpers';

afterEach(cleanup);

describe.each(['canvas', 'svg'] as const)('%s 后端：基本绘制', (renderer) => {
  it('矩形落在它该在的位置，外面是空的', async () => {
    const app = mountApp({ renderer });
    const rect = Node.create('rect', { fill: '#ff0000' });
    rect.shape.from(20, 20, 60, 60);
    app.scene.add(rect);
    app.render();

    const shot = await snapshot(app);
    expect(near(shot.at(50, 50), RED)).toBe(true);
    expect(near(shot.at(150, 150), EMPTY)).toBe(true);
  });

  it('后加的节点压在先加的之上；平移走的是世界矩阵', async () => {
    const app = mountApp({ renderer });
    const a = Node.create('rect', { fill: '#ff0000' });
    a.shape.from(0, 0, 100, 100);
    const b = Node.create('rect', { fill: '#0000ff' });
    b.shape.from(0, 0, 40, 40);
    b.translate(40, 40);
    app.scene.add(a);
    app.scene.add(b);
    app.render();

    const shot = await snapshot(app);
    expect(near(shot.at(20, 20), RED)).toBe(true);
    expect(near(shot.at(60, 60), BLUE)).toBe(true);
  });
});
