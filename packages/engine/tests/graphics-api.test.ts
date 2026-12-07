import {describe, expect, it} from 'vitest';
import {Graphics} from '../src/core/graphics';
import {Group} from '../src/scene/group';
import {Node} from '../src/scene/node';

/**
 * 场景图里那些「只有一处调用、所以从没被单独测过」的公开方法。
 *
 * 它们全都出现在使用者会直接写的代码里（插件、playground、业务层）：
 * 重命名、批量显隐、把已有节点插到最前、递归查找、局部矩阵与世界矩阵、
 * 以及 tick/update 在 display=false 时必须让路——漏掉任何一条都不会报错，
 * 只会让画面对不上。
 */
describe('Graphics：重命名与名称索引', () => {
  it('setName 到相同的名字时不动索引', () => {
    const parent = new Graphics();
    const child = new Graphics().setName('a');
    parent.add(child);

    expect(child.setName('a')).toBe(child);
    expect(parent.find('a')).toBe(child);
  });

  it('改名后旧名字查不到、新名字查得到', () => {
    const parent = new Graphics();
    const child = new Graphics().setName('old');
    parent.add(child);

    child.setName('new');

    expect(parent.find('new')).toBe(child);
    expect(parent.find('old')).toBeNull();
  });

  it('改成已被别人占用的名字会抛错', () => {
    const parent = new Graphics();
    const a = new Graphics().setName('a');
    const b = new Graphics().setName('b');
    parent.add(a).add(b);

    expect(() => b.setName('a')).toThrow('already used');
  });
});

describe('Graphics：显隐的向下传播', () => {
  it('父节点设隐藏时子节点一起隐藏（bySelf=false）', () => {
    const parent = new Group();
    const child = Node.create('rect');
    parent.add(child);

    parent.setVisible(false);

    expect(child.visible).toBe(false);
  });

  it('子节点自己关过（autoVisible=false）之后，父节点不再覆盖它', () => {
    const parent = new Group();
    const child = Node.create('rect');
    parent.add(child);
    child.setVisible(false); // 自己关：autoVisible 变 false

    parent.setVisible(true, false);

    expect(child.visible).toBe(false);
  });
});

describe('Graphics：unshift 的位置与索引', () => {
  it('插到最前面，并且登记进名称索引', () => {
    const parent = new Graphics();
    const a = new Graphics().setName('a');
    const b = new Graphics().setName('b');
    parent.add(a);
    parent.unshift(b);

    expect(parent.children[0]).toBe(b);
    expect(parent.find('b')).toBe(b);
  });

  it('插入一个已有父节点的子节点时先从旧父节点摘掉', () => {
    const p1 = new Graphics();
    const p2 = new Graphics();
    const child = new Graphics().setName('c');
    p1.add(child);

    p2.unshift(child);

    expect(p1.children).toHaveLength(0);
    expect(child.parent).toBe(p2);
  });

  it('插入同名节点会抛错', () => {
    const parent = new Graphics();
    parent.add(new Graphics().setName('x'));
    const dup = new Graphics().setName('x');

    expect(() => parent.unshift(dup)).toThrow('already used');
  });
});

describe('Graphics：递归查找', () => {
  it('find(deep) 能找到孙子节点', () => {
    const root = new Graphics();
    const mid = new Group();
    const leaf = new Graphics().setName('leaf');
    root.add(mid);
    mid.add(leaf);

    expect(root.find('leaf')).toBeNull();
    expect(root.find('leaf', true)).toBe(leaf);
  });

  it('has(name, deep) 与 find 同义', () => {
    const root = new Graphics();
    root.add(new Graphics().setName('n'));

    expect(root.has('n')).toBe(true);
    expect(root.has('missing')).toBe(false);
  });

  it('query(deep) 按 class 递归收集', () => {
    const root = new Graphics();
    const mid = new Group();
    const leaf = new Graphics().setClassName('hot primary');
    root.add(mid);
    mid.add(leaf);

    expect(root.query('hot')).toHaveLength(0);
    expect(root.query('hot', true)).toEqual([leaf]);
  });
});

describe('Graphics：矩阵相关的读写', () => {
  it('getZIndex 返回「父级 ez + 自己 z」的累加值', () => {
    const parent = new Graphics();
    const child = new Graphics();
    parent.add(child);
    parent.z = 5;
    child.z = 7;
    // ez 在每帧的 update() 里重算，不是 z 的 setter 里
    parent.update();

    expect(child.getZIndex()).toBe(12);
  });

  it('运行时 setZ 之后 ez 立刻跟上（渲染队列要重排）', () => {
    const parent = new Graphics();
    const child = new Graphics();
    parent.add(child);
    parent.update();

    child.setZ(3);

    expect(child.getZIndex()).toBe(3);
  });

  it('setWorldMatrix 直接写入世界矩阵并标脏', () => {
    const g = new Graphics();

    g.setWorldMatrix([2, 0, 0, 2, 10, 20]);

    expect(Array.from(g.worldMatrix)).toEqual([2, 0, 0, 2, 10, 20]);
    expect(g.worldMatrixNeedUpdate).toBe(true);
  });

  it('translateXY 在旧值上累加，translate 则是覆盖', () => {
    const g = new Graphics();

    g.translate(10, 10);
    g.translateXY(5, -5);

    expect(Array.from(g.translation)).toEqual([15, 5]);

    g.translate(1, 1);
    expect(Array.from(g.translation)).toEqual([1, 1]);
  });
});

describe('Graphics：transform 存在时的属性同步', () => {
  it('useTransform 只建一次，返回值是节点本身（可链式）', () => {
    const g = new Graphics();
    const t = g.useTransform();

    expect(t).toBe(g);
    expect(g.useTransform()).toBe(g);
    // 第二次调用不会换掉已有的 transform 对象
    expect(g.transform).toBeInstanceOf(Object);
    const first = g.transform;
    g.useTransform();
    expect(g.transform).toBe(first);
  });

  it('translate / translateXY / rotate / scale 都写进 transform 的起始值', () => {
    const g = new Graphics();
    g.useTransform();

    g.translate(3, 4);
    expect([g.transform!.V.tx, g.transform!.V.ty]).toEqual([3, 4]);

    g.translateXY(1, 1);
    expect([g.transform!.V.tx, g.transform!.V.ty]).toEqual([4, 5]);

    g.rotate(0.5);
    expect(g.transform!.V.rotate).toBe(0.5);

    g.scale(2, 3);
    expect([g.transform!.V.sx, g.transform!.V.sy]).toEqual([2, 3]);
  });

  it('tick 时把 rotate / scale 也应用到节点上', () => {
    const g = new Graphics();
    g.useTransform();
    g.transform!.rotate(Math.PI);
    g.transform!.scale(2, 2);
    g.tick(0);

    expect(g.rotation).toBeCloseTo(Math.PI);
    expect(Array.from(g.scaling)).toEqual([2, 2]);
  });
});

describe('display = false 时让路', () => {
  it('tick 不动自己也不动子树', () => {
    const parent = new Graphics();
    const child = new Graphics();
    let childTicks = 0;
    child.tick = () => {
      childTicks += 1;
    };
    parent.add(child);
    parent.setDisplay(false);

    parent.tick(0);

    expect(childTicks).toBe(0);
  });

  it('update 不改矩阵', () => {
    const g = new Graphics();
    g.translate(10, 10);
    g.setDisplay(false);
    g.update();

    expect(Array.from(g.worldMatrix)).toEqual([1, 0, 0, 1, 0, 0]);
  });
});

describe('Node：可见性进入 hit 判定', () => {
  const makeRect = () => {
    const node = Node.create('rect', {fill: 'red'});
    node.shape.from(0, 0, 20, 20);
    node.update();
    return node;
  };

  it('可见节点在包围盒内命中', () => {
    const node = makeRect();

    expect(node.hit([10, 10])).toBe(node);
    expect(node.hit([100, 100])).toBeUndefined();
  });

  it('visible=false 的节点不再被命中', () => {
    const node = makeRect();
    node.setVisible(false);

    expect(node.hit([10, 10])).toBeUndefined();
  });

  it('display=false 的节点不再被命中', () => {
    const node = makeRect();
    node.setDisplay(false);

    expect(node.hit([10, 10])).toBeUndefined();
  });

  it('pointerEvents=false 的节点不再被命中', () => {
    const node = makeRect();
    node.pointerEvents = false;

    expect(node.hit([10, 10])).toBeUndefined();
  });

  it('display=false 时 Node.tick 不推进形状动画', () => {
    const node = Node.create('rect');
    let ticks = 0;
    node.shape.tick = () => {
      ticks += 1;
      return node.shape;
    };
    node.setDisplay(false);

    node.tick(0);

    expect(ticks).toBe(0);
  });
});

describe('Node：getWorldBBox 的四角变换', () => {
  it('平移 + 缩放后包围盒随之变化', () => {
    const node = Node.create('rect');
    node.shape.from(0, 0, 10, 10);
    node.translate(5, 5);
    node.scale(2, 2);
    node.update();

    const box = node.getWorldBBox()!;

    expect([box.x, box.y, box.width, box.height]).toEqual([5, 5, 20, 20]);
  });

  it('旋转 45° 后包围盒按四角重新取轴向范围', () => {
    const node = Node.create('rect');
    node.shape.from(0, 0, 10, 10);
    node.rotate(Math.PI / 4);
    node.update();

    const box = node.getWorldBBox()!;

    // 10×10 正方形转 45° 后的外接盒边长是 10√2
    expect(box.width).toBeCloseTo(Math.SQRT2 * 10, 5);
  });

  it('没有包围盒的节点返回 null', () => {
    const node = Node.create('rect');

    expect(node.getWorldBBox()).toBeNull();
  });
});
