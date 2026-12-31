import { describe, expect, it, vi } from 'vitest';

import { createArchive } from '../../agent/src/archive';
import { orderChart } from '../../agent/src/protocol';
import { isSession } from '../../agent/src/session';

import type { Session } from '../../agent/src/session';

function storage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (index) => Array.from(data.keys())[index] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
    clear: () => data.clear(),
  };
}

function session(id: string, updatedAt = 1): Session {
  return { version: 1, id, createdAt: 1, updatedAt, initial: { answer: id }, events: [], skill: true };
}

describe('Agent 本地会话', () => {
  it('接受等待中的提问，拒绝孤立答复、越界图表引用和损坏的系列', () => {
    const view = { source: 'daily' as const, chart: orderChart('daily', ['周一'], 'bar'), selection: [] };
    const current = session('questions');
    const ask = { type: 'ask' as const, text: '周一', at: 2, skill: true };
    const answer = { type: 'answer' as const, at: 3, status: 'ok' as const, text: '78 单', modelText: '', trace: { model: 'test', skill: true }, elapsedMs: 20, view, activate: true };
    expect(isSession({ ...current, events: [ask] })).toBe(true);
    expect(isSession({ ...current, events: [answer] })).toBe(false);
    expect(isSession({ ...current, events: [ask, ask] })).toBe(false);
    expect(isSession({ ...current, events: [ask, answer, { type: 'table', at: 4, figure: 1, open: true }] })).toBe(false);
    expect(isSession({ ...current, events: [ask, answer, { type: 'select', at: 4, figure: 0, labels: ['周二'] }] })).toBe(false);
    expect(isSession({ ...current, events: [ask, answer, { type: 'select', at: 4, figure: 0, labels: ['周一'] }] })).toBe(true);
    view.chart.series[0].values = [];
    expect(isSession({ ...current, events: [ask, answer] })).toBe(false);
  });
  it('刷新恢复当前会话，新标签页按时间列出并独立切换', () => {
    const local = storage();
    const tab = storage();
    const first = createArchive(local, tab);
    const second = createArchive(local, storage());
    first.save(session('a'));
    first.save(session('b', 2));
    expect(createArchive(local, tab).current()).toEqual(session('b', 2));
    expect(second.current()).toBeUndefined();
    expect(second.list()).toEqual([session('b', 2), session('a')]);
    expect(second.open('a')).toEqual(session('a'));
    expect(second.open('missing')).toBeUndefined();
    expect(second.current()?.id).toBe('a');
    first.reset();
    expect(first.current()).toBeUndefined();
    first.remove('b');
    expect(second.current()?.id).toBe('a');
    expect(first.list()).toEqual([session('a')]);
    second.remove('a');
    expect(second.current()).toBeUndefined();
    expect(local.length).toBe(0);
  });

  it('其他标签页已写入后，浏览列表不会让旧副本覆盖或删除新内容', () => {
    const local = storage();
    const writer = createArchive(local, storage());
    const reader = createArchive(local, storage());
    const original = session('a');
    writer.save(original);
    reader.open('a');
    const updated = { ...original, skill: false };
    writer.save(updated);
    expect(reader.list()).toEqual([updated]);
    expect(() => reader.save(original)).toThrow('其他标签页更新');
    expect(() => reader.remove('a')).toThrow('其他标签页更新');
    expect(reader.open('a')).toEqual(updated);
    reader.save({ ...updated, updatedAt: 2 });
    expect(writer.open('a')?.updatedAt).toBe(2);
  });

  it('删除后，旧页面与发起删除的页面都不能通过延迟保存恢复会话', () => {
    const local = storage();
    const writer = createArchive(local, storage());
    const reader = createArchive(local, storage());
    const original = session('a');
    writer.save(original);
    reader.open('a');
    writer.remove('a');
    expect(reader.current()).toBeUndefined();
    for (const page of [reader, writer]) expect(() => page.save(original)).toThrow('已在其他标签页删除');
    expect(reader.list()).toEqual([]);
  });

  it('跳过无效 JSON、无效会话、ID 不符和其他应用的本地数据', () => {
    const local = storage();
    const archive = createArchive(local, storage());
    archive.save(session('good'));
    const prefix = local.key(0)!.slice(0, -'good'.length);
    local.setItem(prefix + 'broken', '{');
    local.setItem(prefix + 'old', '{}');
    local.setItem(prefix + 'wrong-key', JSON.stringify(session('good')));
    local.setItem('unrelated', JSON.stringify(session('other')));
    expect(archive.list()).toEqual([session('good')]);
    expect(archive.open('broken')).toBeUndefined();
    expect(archive.current()).toEqual(session('good'));
  });

  it('空间不足时保留原记录与指针，容量恢复后可重试', () => {
    const local = storage();
    const archive = createArchive(local, storage());
    archive.save(session('a'));
    const failure = vi.spyOn(local, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => archive.save(session('b'))).toThrow('空间不足');
    expect(archive.current()).toEqual(session('a'));
    failure.mockRestore();
    archive.save(session('b'));
    expect(archive.current()).toEqual(session('b'));
  });

  it('切换指针失败时继续保护旧编辑副本，恢复后可以重新打开', () => {
    const local = storage();
    const tab = storage();
    const writer = createArchive(local, storage());
    const reader = createArchive(local, tab);
    writer.save(session('a'));
    reader.open('a');
    writer.save(session('a', 2));
    const failure = vi.spyOn(tab, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => reader.open('a')).toThrow('本地存储不可用');
    expect(() => reader.save(session('a'))).toThrow('其他标签页更新');
    failure.mockRestore();
    expect(reader.open('a')).toEqual(session('a', 2));
  });
});
