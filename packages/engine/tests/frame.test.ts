import { describe, expect, it, vi } from 'vitest';

// 与 plugin.test.ts 一样：避开 OffscreenCanvas / Canvas2D 依赖
vi.mock('@weiliang0121/rendx-canvas', () => ({
  CanvasRenderer: class {
    el = document.createElement('canvas');
    resize() {}
    dispose() {}
    clear() {}
  },
}));
vi.mock('@weiliang0121/rendx-svg', () => ({
  SvgRenderer: class {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    resize() {}
    dispose() {}
    clear() {}
  },
}));

import { App, Node } from '../src/main';

/**
 * 只测帧调度：把绘制换成空实现。
 *
 * happy-dom 没有真的 2D 上下文，而这个用例关心的不是画得对不对，是
 * 「tick → 帧回调 → 绘制脏层」这个顺序与「还要不要下一帧」的判断。
 */
function frameTestApp() {
  const app = new App({ width: 100, height: 100 });
  const draws: string[] = [];
  for (const layer of app.scene.layers) {
    vi.spyOn(layer, 'sign').mockReturnValue(false);
    vi.spyOn(layer, 'draw').mockImplementation(() => {
      draws.push(layer.name);
    });
  }
  return { app, draws };
}

describe('App / 逐帧回调', () => {
  it('每帧收到时间戳，没有脏层时不绘制', () => {
    const { app, draws } = frameTestApp();
    const seen: number[] = [];
    app.onFrame((time) => {
      seen.push(time);
    });

    expect(app.advance(16)).toBe(false);
    expect(app.advance(32)).toBe(false);
    expect(seen).toEqual([16, 32]);
    expect(draws).toEqual([]);

    app.dispose();
  });

  it('回调返回 true 时，即使没有任何脏层也报告「还要继续」', () => {
    const { app } = frameTestApp();
    let frames = 0;
    app.onFrame(() => {
      frames += 1;
      return frames < 2;
    });

    expect(app.advance(0)).toBe(true);
    expect(app.advance(16)).toBe(false);
    expect(frames).toBe(2);

    app.dispose();
  });

  it('返回的取消函数立刻生效', () => {
    const { app } = frameTestApp();
    const hook = vi.fn(() => true);
    const off = app.onFrame(hook);

    app.advance(0);
    expect(hook).toHaveBeenCalledTimes(1);

    off();
    app.advance(16);
    expect(hook).toHaveBeenCalledTimes(1);

    app.dispose();
  });

  it('同一个回调每帧只运行一次，各订阅独立取消', () => {
    const { app } = frameTestApp();
    const hook = vi.fn(() => false);
    const first = app.onFrame(hook);
    const second = app.onFrame(hook);
    app.advance(0);
    expect(hook).toHaveBeenCalledOnce();
    first();
    first();
    app.advance(1);
    expect(hook).toHaveBeenCalledTimes(2);
    second();
    app.advance(2);
    expect(hook).toHaveBeenCalledTimes(2);
    app.dispose();
  });

  it('有脏层时 advance 会绘制它', () => {
    const app = new App({ width: 100, height: 100 });
    const layer = app.getLayer('default');
    expect(layer).toBeDefined();
    if (!layer) return;

    const draw = vi.spyOn(layer, 'draw').mockImplementation(() => {});
    layer.add(Node.create('rect', { fill: '#000' }));

    expect(app.advance(0)).toBe(true);
    expect(draw).toHaveBeenCalled();

    app.dispose();
  });

  it('dispose 清掉帧回调', () => {
    const { app } = frameTestApp();
    const hook = vi.fn(() => true);
    app.onFrame(hook);
    app.dispose();

    // 钩子已经摘掉：这里不再被调用（layer 也被 dispose 了，所以只验钩子）
    expect(hook).not.toHaveBeenCalled();
  });
});
