import { describe, it, expect, vi, beforeEach } from 'vitest';

// 渐变造不出来时渲染器会不会往 defs 里塞 null —— 正常路径下 createSVGGradient
// 总是返回元素，只有把它换成「返回空」才走得到那条分支
vi.mock('@weiliang0121/rendx-gradient', () => ({
  createSVGGradient: vi.fn(() => undefined),
}));

import { createSVGGradient } from '@weiliang0121/rendx-gradient';

import { SvgRenderer } from '../src/main';

const mocked = vi.mocked(createSVGGradient);

describe('SvgRenderer — 渐变没造出来', () => {
  beforeEach(() => {
    mocked.mockClear();
  });

  it('createSVGGradient 返回空时不往 defs 里塞 null，也不抛错', () => {
    const renderer = new SvgRenderer({ width: 100, height: 100 });

    expect(() => renderer.gradient({ id: 'g1', type: 'linear', direction: [0, 0, 1, 0], stops: [[0, '#000']] })).not.toThrow();

    expect(mocked).toHaveBeenCalledOnce();
    // defs 里必须是干净的：null 进去会让后续 setAttribute / querySelector 抛错
    expect(renderer.el.querySelector('defs')!.children.length).toBe(0);
  });

  it('定义写不出来时，同一个 id 之后还能再试一次', () => {
    const renderer = new SvgRenderer({ width: 100, height: 100 });
    const options = { id: 'g2', type: 'linear' as const, direction: [0, 0, 1, 0], stops: [[0, '#000']] as [[number, string]] };

    renderer.gradient(options);
    mocked.mockImplementationOnce(() => undefined);
    renderer.gradient(options);

    expect(mocked).toHaveBeenCalledTimes(2);
  });
});
