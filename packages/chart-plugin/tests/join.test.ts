import { describe, expect, it } from 'vitest';

import { Join } from '../src/main';

describe('join / 三态', () => {
  it('首次比对全部进 enter', () => {
    const join = new Join<string>();
    const result = join.compare(['a', 'b', 'c'], () => true);

    expect(result.enter).toEqual(['a', 'b', 'c']);
    expect(result.update).toEqual([]);
    expect(result.park).toEqual([]);
    expect(result.remove).toEqual([]);
    expect(join.keys).toEqual(['a', 'b', 'c']);
    expect(join.indexOf('b')).toBe(1);
  });

  it('key 不变时只 update，不重建', () => {
    const join = new Join<string>();
    join.compare(['a', 'b'], () => true);
    const result = join.compare(['a', 'b'], () => true);

    expect(result.enter).toEqual([]);
    expect(result.update).toEqual(['a', 'b']);
    expect(result.reenter).toEqual([]);
  });

  it('数据还在但不在列表里 → park（出窗）', () => {
    const join = new Join<string>();
    join.compare(['a', 'b', 'c'], () => true);
    const result = join.compare(['b', 'c'], () => true);

    expect(result.park).toEqual(['a']);
    expect(result.remove).toEqual([]);
    expect(join.isParked('a')).toBe(true);
    expect(join.activeCount).toBe(2);
    expect(join.parkedCount).toBe(1);
  });

  it('数据已经不在 → remove（真删除）', () => {
    const join = new Join<string>();
    join.compare(['a', 'b'], () => true);
    const result = join.compare(['a'], () => false);

    expect(result.remove).toEqual(['b']);
    expect(result.park).toEqual([]);
  });

  it('池里回来的 key 走 reenter，不是 enter', () => {
    const join = new Join<string>();
    join.compare(['a', 'b'], () => true);
    join.compare(['b'], () => true); // a 进池
    const result = join.compare(['a', 'b'], () => true);

    expect(result.reenter).toEqual(['a']);
    expect(result.enter).toEqual([]);
    expect(join.activeCount).toBe(2);
    expect(join.parkedCount).toBe(0);
  });

  it('乱序不产生 enter / exit，只换绘制顺序', () => {
    const join = new Join<string>();
    join.compare(['a', 'b', 'c'], () => true);
    const result = join.compare(['c', 'a', 'b'], () => true);

    expect(result.enter).toEqual([]);
    expect(result.reenter).toEqual([]);
    expect(result.park).toEqual([]);
    expect(result.remove).toEqual([]);
    expect(result.update).toEqual(['c', 'a', 'b']);
    expect(join.indexOf('c')).toBe(0);
  });
});

describe('join / 身份', () => {
  it('重复 key 只保留首次出现，其余进 duplicate', () => {
    const join = new Join<string>();
    const result = join.compare(['a', 'b', 'a'], () => true);

    expect(result.keys).toEqual(['a', 'b']);
    expect(result.duplicate).toEqual(['a']);
    expect(result.enter).toEqual(['a', 'b']);
    expect(join.indexOf('a')).toBe(0);
  });

  it('内容相同的新对象不会被判成新行（身份来自 key 函数，不来自对象引用）', () => {
    const join = new Join<string>();
    const first = [{ id: 'a' }, { id: 'b' }];
    const second = [{ id: 'a' }, { id: 'b' }];
    join.compare(
      first.map((row) => row.id),
      () => true,
    );
    const result = join.compare(
      second.map((row) => row.id),
      () => true,
    );

    expect(result.enter).toEqual([]);
    expect(result.update).toEqual(['a', 'b']);
  });
});

describe('join / 池容量', () => {
  it('超过容量时按停放先后淘汰', () => {
    const join = new Join<string>({ maxParked: 1 });
    join.compare(['a', 'b'], () => true);
    const result = join.compare([], () => true);

    expect(result.park).toEqual(['a', 'b']);
    expect(result.remove).toEqual(['a']);
    expect(join.parkedCount).toBe(1);
    expect(join.isParked('b')).toBe(true);
  });

  it('重新停放会排到队尾，不会被优先淘汰', () => {
    const join = new Join<string>({ maxParked: 2 });
    join.compare(['a', 'b', 'c'], () => true);
    join.compare(['c'], () => true); // a、b 进池：顺序 [a, b]
    join.compare(['a', 'c'], () => true); // a 出池
    join.compare(['c'], () => true); // a 重新进池：顺序 [b, a]

    // c 也进池 → 超容，最老的 b 被淘汰（a 因为刚重新停放而保住）
    const result = join.compare(['d'], () => true);
    expect(result.remove).toEqual(['b']);
    expect(join.isParked('a')).toBe(true);
    expect(join.isParked('c')).toBe(true);
  });

  it('池内 key 的数据消失时同样要销毁', () => {
    const join = new Join<string>();
    join.compare(['a', 'b'], () => true);
    join.compare(['a'], () => true); // b 进池
    const result = join.compare(['a'], () => false);

    expect(result.remove).toEqual(['b']);
    expect(join.parkedCount).toBe(0);
  });

  it('setMaxParked 缩小容量后下一次比对才生效', () => {
    const join = new Join<string>({ maxParked: 10 });
    join.compare(['a', 'b'], () => true);
    join.compare([], () => true);
    expect(join.parkedCount).toBe(2);

    join.setMaxParked(0);
    const result = join.compare([], () => true);
    expect(result.remove).toEqual(['a', 'b']);
    expect(join.parkedCount).toBe(0);
  });
});

describe('join / 重置', () => {
  it('reset 清空三态与池', () => {
    const join = new Join<string>();
    join.compare(['a', 'b'], () => true);
    join.compare(['a'], () => true);
    join.reset();

    expect(join.keys).toEqual([]);
    expect(join.activeCount).toBe(0);
    expect(join.parkedCount).toBe(0);
    expect(join.last.enter).toEqual([]);
  });
});
