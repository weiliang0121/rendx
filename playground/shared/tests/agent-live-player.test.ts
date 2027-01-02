// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLivePlayer } from '../../agent/src/live-player';
import { readProgress, saveProgress } from '../../agent/src/live-progress';
import { INTERVAL_MS, orderFrames } from '../../agent/src/live-source';
import { localTurn, TurnExpired } from '../../agent/src/live-transport';
import { orders } from '../../agent/src/protocol';

import type { Phase } from '../../agent/src/live-player';
import type { LiveTurn } from '../../agent/src/live-transport';

const frames = [...orderFrames(crypto.randomUUID(), orders)];
const sequences = frames.map((frame) => frame.seq);
const lines = frames.map((frame) => JSON.stringify(frame) + '\n');
const bytes = (start = 0, end?: number) => new TextEncoder().encode(lines.slice(start, end).join(''));
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function createTurn(id = frames[0].turnId) {
  const read = vi.fn<LiveTurn['read']>(async (after, _, write) => write(bytes(after)));
  const close = vi.fn<LiveTurn['close']>().mockResolvedValue(undefined);
  return { id, startedAt: Date.now(), source: 'CAPiX' as const, read, close };
}

function observe(open: () => Promise<LiveTurn>) {
  const phases: Phase[] = [];
  const commits: number[] = [];
  const player = createLivePlayer(
    {
      measure: () => ({ width: 640, height: 300 }),
      onCommit: (frame) => commits.push(frame.seq),
      onStatus: (phase) => phases.push(phase),
    },
    open,
  );
  return { player, phases, commits };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('实时订单图播放与续传', () => {
  it('连接提前结束时丢弃半行，从最后成功的序号续传，旧请求迟到的字节无效', async () => {
    const turn = createTurn();
    turn.read.mockImplementationOnce(async (_, __, write) => {
      write(bytes(0, 3).subarray(0, -1));
    });
    turn.read.mockImplementationOnce(async (after, _, write) => {
      const previousWrite = turn.read.mock.calls[0][2];
      previousWrite(bytes(2, 3).subarray(0, 5));
      write(bytes(after));
    });
    const { player, phases, commits } = observe(async () => turn);
    const playing = player.start();
    await vi.advanceTimersByTimeAsync(1000);
    await playing;
    expect(turn.read.mock.calls.map(([after]) => after)).toEqual([0, 2]);
    expect(phases).toEqual(['opening', 'running', 'retrying', 'running', 'done']);
    expect(commits).toEqual(sequences);
  });

  it('网络连续失败只自动续接一次，此后可手动继续', async () => {
    const turn = createTurn();
    const offline = new Error('网络中断');
    turn.read.mockRejectedValueOnce(offline).mockRejectedValueOnce(offline);
    const { player, phases } = observe(async () => turn);
    const playing = player.start();
    await vi.advanceTimersByTimeAsync(60000);
    await playing;
    expect(turn.read).toHaveBeenCalledTimes(2);
    expect(phases).toEqual(['opening', 'running', 'retrying', 'running', 'paused']);
    await player.resume();
    expect(phases.at(-1)).toBe('done');
  });

  it('主动断开不会自动续接，恢复时丢弃旧连接在新半行之间写入的内容', async () => {
    const turn = createTurn();
    turn.read.mockImplementationOnce(async (_, __, write) => {
      write(bytes(0, 1));
      await delay(4000);
      write(bytes(1, 2));
    });
    turn.read.mockImplementationOnce(async (after, _, write) => {
      const rest = bytes(after);
      write(rest.subarray(0, 5));
      await delay(3000);
      write(rest.subarray(5));
    });
    const { player, phases, commits } = observe(async () => turn);
    const first = player.start();
    await vi.advanceTimersByTimeAsync(0);
    player.pause();
    await vi.advanceTimersByTimeAsync(2000);
    expect(turn.read).toHaveBeenCalledTimes(1);
    expect(turn.read.mock.calls[0][1].aborted).toBe(true);
    expect(turn.close).not.toHaveBeenCalled();
    const resumed = player.resume();
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all([first, resumed]);
    expect(turn.read.mock.calls[1][0]).toBe(1);
    expect(phases).toEqual(['opening', 'running', 'paused', 'running', 'done']);
    expect(commits).toEqual(sequences);
  });

  it('等待自动重连期间取消会关闭轮次，阻止后续接收', async () => {
    const turn = createTurn();
    turn.read.mockImplementationOnce(async (_, __, write) => write(bytes(0, 1)));
    const { player, phases, commits } = observe(async () => turn);
    const playing = player.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(phases.at(-1)).toBe('retrying');
    player.cancel();
    await vi.advanceTimersByTimeAsync(10000);
    await playing;
    await player.resume();
    expect(turn.read).toHaveBeenCalledTimes(1);
    expect(turn.close).toHaveBeenCalledTimes(1);
    expect(phases.at(-1)).toBe('cancelled');
    expect(commits).toEqual([1]);
  });

  it.each(['取消', '重新开始'])('开轮期间%s，迟到的旧轮次仅关闭一次，不读取且不覆盖当前状态', async (action) => {
    const stale = createTurn('stale');
    const current = createTurn();
    const open = vi
      .fn<() => Promise<LiveTurn>>()
      .mockImplementationOnce(async () => {
        await delay(500);
        return stale;
      })
      .mockResolvedValue(current);
    const { player, phases, commits } = observe(open);
    const opening = player.start();
    if (action === '取消') player.cancel();
    else await player.start();
    await vi.advanceTimersByTimeAsync(1000);
    await opening;
    expect(stale.close).toHaveBeenCalledTimes(1);
    expect(stale.read).not.toHaveBeenCalled();
    expect(current.close).not.toHaveBeenCalled();
    expect(phases.at(-1)).toBe(action === '取消' ? 'cancelled' : 'done');
    expect(commits).toEqual(action === '取消' ? [] : sequences);
  });

  it('播放中重启会中止读取并关闭旧轮次，新轮次从零开始且不受旧请求失败影响', async () => {
    const previous = createTurn('previous');
    const current = createTurn();
    previous.read.mockImplementationOnce(async (_, __, write) => {
      write(new TextEncoder().encode(JSON.stringify({ ...frames[0], turnId: previous.id }) + '\n'));
      await delay(500);
      throw new Error('旧轮次连接中断');
    });
    const open = vi.fn<() => Promise<LiveTurn>>().mockResolvedValueOnce(previous).mockResolvedValue(current);
    const { player, phases, commits } = observe(open);
    const playing = player.start();
    await vi.advanceTimersByTimeAsync(0);
    await player.start();
    await vi.advanceTimersByTimeAsync(2000);
    await playing;
    expect(previous.read.mock.calls[0][1].aborted).toBe(true);
    expect(previous.close).toHaveBeenCalledTimes(1);
    expect(current.read.mock.calls[0][0]).toBe(0);
    expect(commits).toEqual([1, ...sequences]);
    expect(phases).toEqual(['opening', 'running', 'opening', 'running', 'done']);
  });

  it.each(['已过期', '坏事件'])('遇到%s直接失败，不循环重连', async (reason) => {
    const turn = createTurn();
    turn.read.mockImplementation(async (_, __, write) => {
      if (reason === '已过期') throw new TurnExpired('轮次已过期');
      write(bytes(0, 1));
      write(bytes(2, 3));
    });
    const { player, phases, commits } = observe(async () => turn);
    const playing = player.start();
    await vi.advanceTimersByTimeAsync(60000);
    await playing;
    expect(turn.read).toHaveBeenCalledTimes(1);
    expect(turn.close).toHaveBeenCalledTimes(reason === '已过期' ? 0 : 1);
    expect(phases).toEqual(['opening', 'running', 'failed']);
    expect(commits).toEqual(reason === '已过期' ? [] : [1]);
  });

  it('静态站点以开轮时间为准，恢复后立即追上断开期间的进度，后续事件按原节奏抵达', async () => {
    const { player, phases, commits } = observe(async () => localTurn());
    const playing = player.start();
    await vi.advanceTimersByTimeAsync(INTERVAL_MS);
    player.pause();
    await playing;
    await vi.advanceTimersByTimeAsync(3 * INTERVAL_MS);
    expect(commits).toEqual([1, 2]);
    const resumed = player.resume();
    expect(commits).toEqual([1, 2, 3, 4, 5]);
    await vi.advanceTimersByTimeAsync(INTERVAL_MS - 1);
    expect(commits).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(1);
    expect(commits.at(-1)).toBe(6);
    await vi.runAllTimersAsync();
    await resumed;
    expect(commits).toEqual(sequences);
    expect(phases).toEqual(['opening', 'running', 'paused', 'running', 'done']);
  });
});

describe('同一标签页恢复流式订单', () => {
  let raw: string | null;
  const blocked = () => {
    throw new Error('存储不可用');
  };
  beforeEach(() => {
    raw = null;
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: () => raw,
        setItem: (_: string, value: string) => {
          raw = value;
        },
        removeItem: () => {
          raw = null;
        },
      },
    });
  });

  it('刷新仅断开旧订阅，略过未完成的半行，用同一轮次从已确认的序号续接', async () => {
    const turn = createTurn();
    turn.read.mockImplementationOnce(async (_, __, write) => {
      write(bytes(0, 3).subarray(0, -1));
      await delay(500);
      write(bytes(2));
    });
    const open = vi.fn(async () => turn);
    const first = observe(open);
    const playing = first.player.restore();
    await vi.advanceTimersByTimeAsync(0);
    first.player.dispose();
    expect(turn.close).not.toHaveBeenCalled();
    expect(turn.read.mock.calls[0][1].aborted).toBe(true);
    expect(JSON.parse(raw!)).toEqual({ id: turn.id, startedAt: turn.startedAt, source: turn.source, seq: 2, phase: 'running' });
    const fetch = vi.fn(async () => new Response(lines.slice(2).join('')));
    vi.stubGlobal('fetch', fetch);
    const second = observe(open);
    await second.player.restore();
    await vi.runAllTimersAsync();
    await playing;
    expect(first.commits).toEqual([1, 2]);
    expect(second.commits).toEqual(sequences);
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/rendx-live/' + turn.id + '?after=2', { signal: expect.any(AbortSignal) });
    expect(open).toHaveBeenCalledTimes(1);
    expect(readProgress()?.phase).toBe('done');
  });

  it('静态模拟刷新后沿用开轮时刻，手动断开和完成都只回放已提交的数据', async () => {
    const open = vi.fn(async () => localTurn());
    const first = observe(open);
    const playing = first.player.restore();
    await vi.advanceTimersByTimeAsync(INTERVAL_MS);
    first.player.dispose();
    await playing;
    await vi.advanceTimersByTimeAsync(2 * INTERVAL_MS);
    const second = observe(open);
    const resumed = second.player.restore();
    expect(second.commits).toEqual([1, 2, 3, 4]);
    second.player.pause();
    second.player.dispose();
    await resumed;
    await vi.advanceTimersByTimeAsync(9 * INTERVAL_MS);
    const paused = observe(open);
    await paused.player.restore();
    expect(paused.phases).toEqual(['paused']);
    expect(paused.commits).toEqual(second.commits);
    await paused.player.resume();
    expect(paused.commits).toEqual(sequences);
    const done = observe(open);
    await done.player.restore();
    expect(done.commits).toEqual(sequences);
    expect(done.phases).toEqual(['done']);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('拒绝与固定样例不符的事件，刷新不会将未确认的内容显示为已收到', async () => {
    const turn = createTurn();
    turn.read.mockImplementationOnce(async (_, __, write) => {
      write(bytes(0, 1));
      write(new TextEncoder().encode(lines[1].replace('112', '120')));
    });
    const open = vi.fn(async () => turn);
    await observe(open).player.start();
    const restored = observe(open);
    await restored.player.restore();
    expect(restored.commits).toEqual([1]);
    expect(restored.phases).toEqual(['failed']);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('损坏、非法轮次、未知字段、游标与状态矛盾或时间越界时忽略记录', () => {
    const valid = { id: frames[0].turnId, startedAt: Date.now(), source: 'CAPiX', phase: 'running', seq: 1 };
    for (const change of [{ id: '../orders' }, { id: [valid.id] }, { source: 'unknown' }, { url: '/' }, { phase: 'stale' }, { phase: 'done' }, { seq: -1 }, { seq: 1.5 }, { seq: 9 }, { seq: 10, phase: 'done' }, { startedAt: Date.now() + 1 }, { startedAt: 0 }]) {
      raw = JSON.stringify({ ...valid, ...change });
      expect(readProgress()).toBeUndefined();
    }
    for (raw of ['{', 'null', ' '.repeat(256) + JSON.stringify(valid)]) expect(readProgress()).toBeUndefined();
  });

  it('存储不可访问或写满时可继续播放，并尽量移除旧记录', async () => {
    const turn = createTurn();
    raw = '旧记录';
    Object.defineProperty(window.sessionStorage, 'setItem', { value: blocked });
    saveProgress({ id: turn.id, startedAt: turn.startedAt, source: turn.source, seq: 1, phase: 'paused' });
    expect(raw).toBeNull();
    Object.defineProperty(window, 'sessionStorage', { get: blocked });
    const { player, commits } = observe(async () => turn);
    await player.restore();
    expect(commits).toEqual(sequences);
  });
});
