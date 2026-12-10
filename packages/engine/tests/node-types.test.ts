import { describe, expect, it } from 'vitest';

import { Node } from '../src/scene/node';

/**
 * `Node.create()` 的类型契约。断言写在 `@ts-expect-error` 上，由 `pnpm typecheck` 把关：
 * 哪天签名退回 `string` / `any`，这些标注会变成「未使用的 expect-error」而报错。
 */
describe('Node.create：形状名与 from() 参数在编译期检查', () => {
  it('形状名拼错过不了编译，运行时也会抛', () => {
    // @ts-expect-error 'circel' 不是已知的形状名
    expect(() => Node.create('circel')).toThrow('Unknown shape type');
  });

  it('from() 的参数个数与类型跟着形状走', () => {
    const circle = Node.create('circle');
    // @ts-expect-error circle 需要 cx, cy, r 三个参数
    circle.shape.from(1, 2);
    // @ts-expect-error r 是数字
    circle.shape.from(1, 2, '3');
    circle.shape.from(1, 2, 3);

    const text = Node.create('text');
    // @ts-expect-error text 的第一个参数是字符串
    text.shape.from(0, 0, 'label');

    expect(circle.shape.r).toBe(3);
  });

  it('带具体形状的节点仍然可以当普通 Node 用', () => {
    const nodes: Node[] = [Node.create('rect'), Node.create('path')];
    expect(nodes.map((n) => n.shapeType)).toEqual(['rect', 'path']);
  });
});
