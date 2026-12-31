import { INTERVAL_MS, LIVE_PATH, orderFrames } from './live-source';
import { orders } from './protocol';

export interface LiveTurn {
  id: string;
  startedAt: number;
  source: 'CAPiX' | '浏览器模拟';
  read(after: number, signal: AbortSignal, write: (chunk: Uint8Array) => void): Promise<void>;
  close(): Promise<void>;
}

export class TurnExpired extends Error {}

export function isTurnId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id);
}

export function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', cancel, { once: true });
  });
}

// 静态站点没有 Runner。按开轮时刻计算各帧的可用时间，恢复时立即补齐断开期间到达的帧。
export function localTurn(id: string = crypto.randomUUID(), startedAt = Date.now()): LiveTurn {
  const start = performance.now() - (Date.now() - startedAt);
  const encoder = new TextEncoder();
  return {
    id,
    startedAt,
    source: '浏览器模拟',
    async read(after, signal, write) {
      for (const frame of orderFrames(id, orders)) {
        if (frame.seq <= after) continue;
        const remaining = start + (frame.seq - 1) * INTERVAL_MS - performance.now();
        if (remaining > 0) await wait(remaining, signal);
        signal.throwIfAborted();
        write(encoder.encode(JSON.stringify(frame) + '\n'));
      }
    },
    async close() {},
  };
}

export async function openLiveTurn(): Promise<LiveTurn> {
  if (!import.meta.env.DEV) return localTurn();
  const response = await fetch(LIVE_PATH + '/', { method: 'POST' });
  if (response.status === 429) throw new Error('并行演示过多，请稍后重试。');
  if (!response.ok) throw new Error('无法启动本地演示。');
  const { local, turnId } = await response.json();
  if (local === true) return localTurn();
  return remoteTurn(turnId, Date.now());
}

export function remoteTurn(turnId: string, startedAt: number): LiveTurn {
  if (!isTurnId(turnId)) throw new Error('缺少有效轮次。');
  const url = LIVE_PATH + '/' + turnId;
  return {
    id: turnId,
    startedAt,
    source: 'CAPiX',
    async read(after, signal, write) {
      const res = await fetch(url + '?after=' + after, { signal });
      if (res.status === 404) throw new TurnExpired();
      if (!res.ok || !res.body) throw new Error('暂时无法继续接收。');
      const reader = res.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          signal.throwIfAborted();
          if (done) return;
          write(value);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    },
    async close() {
      const res = await fetch(url, { method: 'DELETE', keepalive: true });
      if (!res.ok && res.status !== 404) throw new Error('未能确认服务端已取消。');
    },
  };
}
