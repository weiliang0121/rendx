// @vitest-environment node
import { describe, expect, expectTypeOf, it, vi } from 'vitest';

import { mountView } from '../src/main';

import type { MountedView, ViewAdapter, ViewConfig } from '../src/main';

const initial: ViewConfig<number> = { data: 18, size: { width: 120, height: 40 }, theme: 'light' };

describe('mountView', () => {
  it('从初值推断内联适配器的数据类型，忽略补丁中的 undefined', () => {
    const draw = vi.fn();
    const view = mountView(
      '北站',
      (_, config) => {
        expectTypeOf(config.data).toEqualTypeOf<number>();
        return {
          update(next, previous, patch) {
            draw(next.data.toFixed(), previous.theme, patch);
          },
          exportSVG: () => '<svg/>',
        };
      },
      { data: 18, size: initial.size, theme: 'light' },
    );
    expectTypeOf(view).toEqualTypeOf<MountedView<number>>();
    view.update({ data: undefined, theme: undefined });
    expect(draw).not.toHaveBeenCalled();
    view.update({ data: undefined, theme: 'dark' });
    expect(draw).toHaveBeenLastCalledWith('18', 'light', { theme: 'dark' });
    view.update({ data: 0, theme: undefined });
    expect(view.current).toMatchObject({ data: 0, theme: 'dark' });
    view.dispose();
  });

  it('两个气温标签独立更新与导出，销毁一个不影响另一个', () => {
    const adapter: ViewAdapter<{ station: string }, number> = (host, config) => {
      let current = config;
      return {
        update(next) {
          current = next;
        },
        exportSVG: () => `<svg width="${current.size.width}" class="${current.theme}"><text>${host.station} ${current.data}°C</text></svg>`,
      };
    };
    const north = mountView({ station: '北站' }, adapter, { ...initial, theme: 'light' });
    const south = mountView({ station: '南站' }, adapter, initial);
    expectTypeOf(north).toEqualTypeOf<MountedView<number>>();
    north.update({ data: 21, size: { width: 150, height: 40 }, theme: 'dark' });
    expect(north.exportSVG()).toBe('<svg width="150" class="dark"><text>北站 21°C</text></svg>');
    north.dispose();
    expect(() => north.exportSVG()).toThrow(/disposed/);
    expect(() => north.update({})).toThrow(/disposed/);
    expect(south.disposed).toBe(false);
    expect(south.exportSVG()).toBe('<svg width="120" class="light"><text>南站 18°C</text></svg>');
    south.dispose();
  });

  it('只冻结配置外层与尺寸，跳过无变化的更新，显式传入同一数据仍绘制', () => {
    const data = [18];
    const theme = { color: 'blue' };
    const size = { ...initial.size };
    const update = vi.fn();
    const adapter: ViewAdapter<string, number[], typeof theme> = () => ({ update, exportSVG: () => '<svg/>' });
    const view = mountView('南站', adapter, { data, size, theme });
    expectTypeOf(view).toEqualTypeOf<MountedView<number[], typeof theme>>();
    const previous = view.current;
    view.update({});
    view.update({ size: { ...size }, theme });
    expect(update).not.toHaveBeenCalled();
    expect(view.current).toBe(previous);
    size.width = 200;
    data.push(20);
    theme.color = 'green';
    view.update({ data });
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0][0]).toBe(view.current);
    expect(update.mock.calls[0][1]).toBe(previous);
    expect(update.mock.calls[0][2]).toStrictEqual({ data });
    view.update({ size, theme: { color: 'red' }, data: [22] });
    size.width = 100;
    expect(update).toHaveBeenCalledTimes(2);
    expect(view.current).toEqual({ data: [22], size: { width: 200, height: 40 }, theme: { color: 'red' } });
    expect(previous.size).toEqual(initial.size);
    expect(previous.data).toBe(data);
    expect(previous.theme).toBe(theme);
    for (const config of [previous, view.current]) {
      expect(Object.isFrozen(config)).toBe(true);
      expect(Object.isFrozen(config.size)).toBe(true);
    }
    view.dispose();
  });

  it.each([0, -1, NaN, Infinity])('在进入适配器前拒绝非法尺寸 %s', (dimension) => {
    const update = vi.fn();
    const adapter = vi.fn(() => ({ update, exportSVG: () => '<svg/>' }));
    expect(() => mountView('东站', adapter, { ...initial, size: { width: dimension, height: 40 } })).toThrow(RangeError);
    expect(adapter).not.toHaveBeenCalled();
    const view = mountView('东站', adapter, initial);
    expect(() => view.update({ size: { width: 120, height: dimension } })).toThrow(RangeError);
    expect(update).not.toHaveBeenCalled();
    view.update({ size: { width: 120, height: 40.5 } });
    expect(update).toHaveBeenCalledOnce();
    expect(update.mock.calls[0][2]).toStrictEqual({ size: { width: 120, height: 40.5 } });
    view.dispose();
  });

  it('更新与导出期间拒绝重入，失败后保留旧配置并允许重试', () => {
    function checkBusy() {
      expect(() => view.update({})).toThrow(/reentrant/i);
      expect(() => view.exportSVG()).toThrow(/reentrant/i);
      expect(() => view.dispose()).toThrow(/reentrant/i);
    }
    const adapter: ViewAdapter<string, number> = () => ({
      update(next, previous) {
        checkBusy();
        expect(view.current).toBe(previous);
        if (next.data === 0) throw new Error('draw');
      },
      exportSVG() {
        checkBusy();
        if (view.current.data === 18) throw new Error('export');
        return '<svg/>';
      },
    });
    const view = mountView('西站', adapter, initial);
    const previous = view.current;
    expect(() => view.update({ data: 0 })).toThrow('draw');
    expect(() => view.exportSVG()).toThrow('export');
    expect(view.current).toBe(previous);
    view.update({ data: 20 });
    expect(view.current.data).toBe(20);
    expect(view.exportSVG()).toBe('<svg/>');
    view.dispose();
  });

  it('先销毁实例，再逆序清理全部资源，重复销毁无副作用并保留首个错误', () => {
    const calls: string[] = [];
    const adapter: ViewAdapter<string, number> = (_host, _config, onDispose) => {
      onDispose(() => calls.push('mount'));
      return {
        update: () =>
          onDispose(() => {
            calls.push('update');
            throw new Error('cleanup');
          }),
        exportSVG: () => '<svg/>',
        dispose() {
          calls.push('dispose');
          throw new Error('dispose failed');
        },
      };
    };
    const view = mountView('北站', adapter, initial);
    view.update({ theme: 'dark' });
    expect(() => view.dispose()).toThrow('dispose failed');
    expect(view.disposed).toBe(true);
    view.dispose();
    expect(calls).toEqual(['dispose', 'update', 'mount']);
  });

  it('挂载中断时逆序释放已登记资源，清理异常不覆盖挂载错误', () => {
    const calls: string[] = [];
    const adapter: ViewAdapter<string, number> = (_host, _config, onDispose) => {
      onDispose(() => calls.push('buffer'));
      onDispose(() => {
        calls.push('listener');
        throw new Error('cleanup');
      });
      throw new Error('mount failed');
    };
    expect(() => mountView('南站', adapter, initial)).toThrow('mount failed');
    expect(calls).toEqual(['listener', 'buffer']);
  });
});
