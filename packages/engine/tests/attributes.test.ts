import { describe, it, expect } from 'vitest';

import { Attributes } from '../src/core/attributes';

describe('Attributes 裁剪', () => {
  it('clip 把 id 写成 url 引用', () => {
    const attrs = new Attributes();
    attrs.clip({ id: 'c1', path: 'M0 0 L10 0 L10 10 Z' });
    expect(attrs.clipPath?.id).toBe('c1');
    expect(attrs.values.clipPath).toBe('url(#c1)');
  });

  it('unclip 把引用和值一起清掉', () => {
    const attrs = new Attributes();
    attrs.clip({ id: 'c1', path: 'M0 0 L10 0 L10 10 Z' });
    attrs.unclip();
    expect(attrs.clipPath).toBeUndefined();
    // 只清 clipPath 字段会留下悬空的 url(#c1)，下一次 draw 仍会照着它裁
    expect('clipPath' in attrs.values).toBe(false);
  });

  it('本来没裁剪时 unclip 是空操作，不白标一次脏', () => {
    const attrs = new Attributes();
    attrs.needUpdate = false;
    attrs.unclip();
    expect(attrs.needUpdate).toBe(false);
  });

  it('unclip 之后还能重新挂另一个裁剪', () => {
    const attrs = new Attributes();
    attrs.clip({ id: 'c1', path: 'M0 0 L10 0 L10 10 Z' });
    attrs.unclip();
    attrs.clip({ id: 'c2', path: 'M0 0 L20 0 L20 20 Z' });
    expect(attrs.clipPath?.id).toBe('c2');
    expect(attrs.values.clipPath).toBe('url(#c2)');
  });
});
