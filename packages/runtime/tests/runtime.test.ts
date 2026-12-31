// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { createFigureRuntime, replayFigures } from '../src/main';

import type { FigureEvent } from '../src/main';

const origin = { figure: 0, revision: 0 };

describe('FigureRuntime', () => {
  it('预览不分配图号，后台追加和切换焦点均不改变已有版本', () => {
    const runtime = createFigureRuntime<string>();
    const event = { type: 'append', state: '气温', activate: false } as const;
    const preview = runtime.preview(event);
    expect(preview).toEqual({ ok: true, snapshot: { target: origin, state: '气温' } });
    expect(runtime.size).toBe(0);
    expect(runtime.get(0)).toBeUndefined();
    expect(runtime.apply(event)).toEqual(preview);
    expect(runtime.active).toBeUndefined();

    runtime.apply({ type: 'append', state: '降水' });
    expect(runtime.active?.target).toEqual({ figure: 1, revision: 0 });
    const focus = { type: 'focus', figure: 0 } as const;
    expect(runtime.preview(focus)).toEqual(preview);
    expect(runtime.active?.state).toBe('降水');
    expect(runtime.apply(focus)).toEqual(preview);
    expect(runtime.active?.target).toEqual(origin);
    expect(runtime.size).toBe(2);
  });

  it('两个请求基于同一版本预览，先提交的结果保留，晚到的请求不能覆盖', () => {
    const runtime = createFigureRuntime<number>();
    runtime.apply({ type: 'append', state: 23 });
    const late = { type: 'update', target: origin, state: 24 } as const;
    const first = { ...late, state: 25 };
    expect(runtime.preview(late)).toEqual({ ok: true, snapshot: { target: { figure: 0, revision: 1 }, state: 24 } });
    const preview = runtime.preview(first);
    expect(runtime.active).toEqual({ target: origin, state: 23 });
    expect(runtime.apply(first)).toEqual(preview);
    expect(runtime.preview(late)).toEqual({ ok: false, reason: 'stale' });
    expect(runtime.apply(late)).toEqual({ ok: false, reason: 'stale' });
    expect(runtime.active).toEqual({ target: { figure: 0, revision: 1 }, state: 25 });
  });

  it('前台请求在焦点移走后失效，后台更新只递增目标图的版本', () => {
    const runtime = createFigureRuntime<string>();
    runtime.apply({ type: 'append', state: '气温' });
    const update = { type: 'update', target: origin, state: '最高气温' } as const;
    expect(runtime.preview({ ...update, requireActive: true }).ok).toBe(true);
    runtime.apply({ type: 'append', state: '降水' });
    expect(runtime.apply({ ...update, requireActive: true })).toEqual({ ok: false, reason: 'inactive' });
    expect(runtime.get(0)).toEqual({ target: origin, state: '气温' });
    runtime.apply({ ...update, activate: false });
    expect(runtime.active).toEqual({ target: { figure: 1, revision: 0 }, state: '降水' });
    const target = { figure: 0, revision: 1 };
    expect(runtime.get(0)).toEqual({ target, state: '最高气温' });
    runtime.apply({ type: 'update', target, state: '最低气温' });
    expect(runtime.active).toEqual({ target: { figure: 0, revision: 2 }, state: '最低气温' });
  });

  it('隔离浅冻结输入与重复引用，更新后仍能读取递归冻结的旧快照', () => {
    const row = { temperature: 18, rain: null, measured: true, note: undefined };
    const state = Object.freeze({ rows: [row, row] });
    const runtime = createFigureRuntime<typeof state>();
    runtime.apply({ type: 'append', state });
    const previous = runtime.active!;
    row.temperature = 30;
    state.rows.pop();
    const next = runtime.apply({ type: 'update', target: previous.target, state });
    row.temperature = 40;

    const original = { temperature: 18, rain: null, measured: true };
    expect(previous.state.rows).toStrictEqual([original, original]);
    expect(previous.state.rows[0]).toBe(previous.state.rows[1]);
    for (const value of [previous, previous.target, previous.state, previous.state.rows, previous.state.rows[0]]) expect(Object.isFrozen(value)).toBe(true);
    expect(next).toEqual({ ok: true, snapshot: runtime.active });
    expect(runtime.active?.state.rows[0].temperature).toBe(30);
    expect(Object.isFrozen(runtime.active?.state.rows[0])).toBe(true);
  });

  it('拒绝非 JSON 状态和循环引用，保留特殊数据键且不执行访问器', () => {
    const runtime = createFigureRuntime<unknown>();
    const cycle: unknown[] = [];
    cycle.push(cycle);
    const get = vi.fn(() => 1);
    const accessor = Object.defineProperty({}, 'reading', { enumerable: true, get });
    for (const state of [undefined, Infinity, NaN, 1n, Symbol(), () => 1, new Date(), [undefined], Array(1), cycle, accessor, { reading: -Infinity }]) {
      expect(runtime.apply({ type: 'append', state })).toEqual({ ok: false, reason: 'invalid' });
    }
    expect(get).not.toHaveBeenCalled();
    expect(runtime.size).toBe(0);
    const state = { ['__proto__']: { reading: 21 } };
    runtime.apply({ type: 'append', state });
    expect(runtime.active).toStrictEqual({ target: origin, state });
  });

  it('区分非法事件与不存在的图号，拒绝时保留图数、焦点和状态', () => {
    const runtime = createFigureRuntime<number>();
    runtime.apply({ type: 'append', state: 21 });
    const update = { type: 'update', state: 22, target: origin };
    const malformed: unknown[] = [null, {}, { type: 'remove' }, { type: 'focus', figure: -1 }, { ...update, target: null }, { ...update, activate: 0 }, { ...update, requireActive: 'true' }];
    for (const target of [{ figure: 0 }, { figure: '0', revision: 0 }, { figure: 0.5, revision: 0 }, { figure: 0, revision: -1 }, { figure: 0, revision: 2 ** 53 }]) malformed.push({ ...update, target });
    for (const event of malformed) expect(runtime.apply(event as FigureEvent<number>)).toEqual({ ok: false, reason: 'invalid' });
    expect(runtime.apply({ type: 'focus', figure: 1 })).toEqual({ ok: false, reason: 'missing' });
    expect(runtime.apply({ type: 'update', target: { figure: 1, revision: 0 }, state: 22 })).toEqual({ ok: false, reason: 'missing' });
    expect(runtime.size).toBe(1);
    expect(runtime.active).toEqual({ target: origin, state: 21 });
  });

  it('校验器必须同步确认，抛错后仍能按原版本继续提交', () => {
    const validate = vi.fn(() => true);
    const runtime = createFigureRuntime<number>({ validate });
    runtime.apply({ type: 'append', state: 20 });
    const update = { type: 'update', target: origin, state: 21 } as const;
    validate.mockReturnValueOnce(Promise.resolve(false) as unknown as boolean);
    expect(runtime.apply(update)).toEqual({ ok: false, reason: 'invalid' });
    validate.mockImplementationOnce(() => {
      throw new Error('校验中断');
    });
    expect(() => runtime.apply(update)).toThrow('校验中断');
    expect(runtime.active).toEqual({ target: origin, state: 20 });
    expect(runtime.apply(update).ok).toBe(true);
  });

  it('先验证状态，再检查目标图的更新兼容性，拒绝后可重用原版本', () => {
    const canUpdate = vi.fn((current: string, next: string) => current[0] === next[0]);
    const runtime = createFigureRuntime<string>({ validate: (state) => typeof state === 'string' && state.length > 0, canUpdate });
    expect(runtime.apply({ type: 'append', state: '' })).toEqual({ ok: false, reason: 'invalid' });
    runtime.apply({ type: 'append', state: '北站' });
    runtime.apply({ type: 'append', state: '南站' });
    const update = { type: 'update', target: origin, state: '南站气温' } as const;
    expect(runtime.apply({ ...update, state: '' })).toEqual({ ok: false, reason: 'invalid' });
    expect(canUpdate).not.toHaveBeenCalled();
    expect(runtime.preview(update)).toEqual({ ok: false, reason: 'incompatible' });
    expect(runtime.apply(update)).toEqual({ ok: false, reason: 'incompatible' });
    expect(canUpdate).toHaveBeenCalledWith('北站', '南站气温');
    expect(runtime.active?.state).toBe('南站');
    expect(runtime.get(0)).toEqual({ target: origin, state: '北站' });
    expect(runtime.apply({ ...update, state: '北站气温' }).ok).toBe(true);
  });

  it('校验回调无法在核对版本和提交之间插入另一笔更新', () => {
    const runtime = createFigureRuntime<number>({
      canUpdate() {
        expect(runtime.apply({ type: 'update', target: origin, state: 99 })).toEqual({ ok: false, reason: 'invalid' });
        return true;
      },
    });
    runtime.apply({ type: 'append', state: 18 });
    runtime.apply({ type: 'update', target: origin, state: 19 });
    expect(runtime.active).toEqual({ target: { figure: 0, revision: 1 }, state: 19 });
  });
});

describe('replayFigures', () => {
  it('从迭代器回放与逐次提交一致，回放结果可独立继续更新', () => {
    const events: FigureEvent<number>[] = [
      { type: 'append', state: 12 },
      { type: 'append', state: 16 },
      { type: 'update', target: origin, state: 15, activate: false },
      { type: 'focus', figure: 0 },
    ];
    const live = createFigureRuntime<number>();
    for (const event of events) expect(live.apply(event).ok).toBe(true);
    const replayed = replayFigures(events.values());
    expect(replayed.size).toBe(live.size);
    expect(replayed.active).toEqual(live.active);
    for (let i = 0; i < live.size; i++) expect(replayed.get(i)).toEqual(live.get(i));
    replayed.apply({ type: 'update', target: replayed.active!.target, state: 20 });
    expect(replayed.active?.state).toBe(20);
    expect(live.active?.state).toBe(15);
  });

  it('回放遵守宿主校验，遇到首个错误报告从零开始的索引及原因并停止读取', () => {
    function* events(): Iterable<FigureEvent<number>> {
      yield { type: 'append', state: 15 };
      yield { type: 'update', target: origin, state: 20 };
      yield { type: 'update', target: origin, state: 25 };
      throw new Error('不应读取后续事件');
    }
    expect(() => replayFigures(events())).toThrow(new RangeError('Figure event 2: stale'));
    expect(() => replayFigures(events(), { validate: (n) => Number(n) < 20 })).toThrow(new RangeError('Figure event 1: invalid'));
  });
});
