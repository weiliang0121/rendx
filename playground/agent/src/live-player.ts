import { readProgress, saveProgress } from './live-progress';
import { createLiveReceiver } from './live-receiver';
import { orderFrames } from './live-source';
import { localTurn, openLiveTurn, remoteTurn, TurnExpired, wait } from './live-transport';
import { orders } from './protocol';

import type { LiveProgress } from './live-progress';
import type { LiveTurn } from './live-transport';

export type Phase = 'opening' | 'running' | 'retrying' | 'paused' | 'done' | 'cancelled' | 'failed';

interface PlayerOptions {
  measure(): { width: number; height: number };
  onCommit: Parameters<typeof createLiveReceiver>[0]['onCommit'];
  onStatus(phase: Phase, message: string, source?: LiveTurn['source']): void;
}

const DONE = '本周订单已逐日核对，周三的 Web 订单已补齐。';
const CANCELLED = '本轮已取消，保留最后收到的图表。';
const EXPIRED = '服务已重启或本轮已过期。已保留收到的数据，请重新开始。';

export function createLivePlayer(options: PlayerOptions, open = openLiveTurn) {
  let receiver: ReturnType<typeof createLiveReceiver> | undefined;
  let turn: LiveTurn | undefined;
  let connection: AbortController | undefined;
  let generation = 0;
  let disposed = false;
  let progress: LiveProgress | undefined;

  function checkpoint(phase: LiveProgress['phase']) {
    if (!progress) return;
    progress.phase = phase;
    saveProgress(progress);
  }

  function attach(next: LiveTurn, saved?: LiveProgress) {
    turn = next;
    const { id, source, startedAt } = next;
    const frames = [...orderFrames(id, orders)];
    progress = saved ?? { id, source, startedAt, seq: 0, phase: 'running' };
    receiver = createLiveReceiver({
      turnId: id,
      size: options.measure(),
      expected: frames,
      onCommit(frame, session) {
        options.onCommit(frame, session);
        if (!progress || frame.seq <= progress.seq) return;
        progress.seq = frame.seq;
        checkpoint(frame.payload.op === 'done' ? 'done' : 'running');
      },
    });
    if (saved) {
      const encoder = new TextEncoder();
      for (const frame of frames.slice(0, saved.seq)) receiver.write(encoder.encode(JSON.stringify(frame) + '\n'));
    }
  }

  function detach() {
    connection?.abort();
    connection = undefined;
    receiver?.disconnect();
  }

  // 刷新只断开订阅，由服务端的 TTL 回收无人续接的轮次。
  function release(close = true) {
    generation++;
    detach();
    receiver?.cancel();
    receiver = undefined;
    const closing = turn;
    turn = undefined;
    progress = undefined;
    if (close) return closing?.close();
  }

  async function connect() {
    if (connection || !turn || !receiver || receiver.done) return;
    checkpoint('running');
    const current = receiver;
    const source = turn;
    connection = new AbortController();
    const { signal } = connection;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) return;
      options.onStatus('running', current.seq ? '从第 ' + (current.seq + 1) + ' 条事件继续接收。' : '按天接收订单，周三的 Web 订单会在最后补齐。', source.source);
      let invalid = false;
      let reading = true;
      try {
        await source.read(current.seq, signal, (bytes) => {
          // 旧请求即使在重连后才返回，也不能向新连接写入半行或消息。
          if (!reading || signal.aborted) return;
          invalid = true;
          current.write(bytes);
          invalid = false;
        });
        reading = false;
        if (signal.aborted) return;
        if (!current.done) throw new Error('连接提前结束。');
        connection = undefined;
        options.onStatus('done', DONE);
        return;
      } catch (error) {
        reading = false;
        if (signal.aborted) return;
        current.disconnect();
        if (error instanceof TurnExpired || invalid) {
          const expired = error instanceof TurnExpired;
          checkpoint(expired ? 'expired' : 'failed');
          void release(!expired)?.catch(() => {});
          options.onStatus('failed', expired ? EXPIRED : error instanceof Error ? error.message : '无法应用图表事件。');
          return;
        }
        if (attempt) {
          connection = undefined;
          checkpoint('paused');
          options.onStatus('paused', '连接中断，已保留已接收的数据。可以手动继续。');
          return;
        }
        options.onStatus('retrying', '连接中断，正在尝试续接。');
        await wait(700, signal).catch(() => {});
      }
    }
  }

  return {
    restore() {
      const saved = readProgress();
      if (!saved) return this.start();
      const { id, source, startedAt, phase } = saved;
      attach(source === 'CAPiX' ? remoteTurn(id, startedAt) : localTurn(id, startedAt), saved);
      if (phase === 'running') return connect();
      if (phase === 'paused') {
        options.onStatus('paused', '已恢复断开时的记录。继续接收可补齐后续事件。', source);
        return;
      }
      if (phase !== 'done') release(false);
      if (phase === 'done' || phase === 'cancelled') options.onStatus(phase, phase === 'done' ? DONE : CANCELLED, source);
      else options.onStatus('failed', phase === 'expired' ? EXPIRED : '本轮未完成，已保留收到的数据，请重新开始。', source);
    },
    async start() {
      void release()?.catch(() => {});
      saveProgress();
      const token = generation;
      options.onStatus('opening', '正在创建新一轮。');
      try {
        const next = await open();
        if (generation !== token) {
          if (!disposed) await next.close();
          return;
        }
        attach(next);
        await connect();
      } catch (error) {
        if (generation === token) options.onStatus('failed', error instanceof Error ? error.message : '无法启动演示。');
      }
    },
    pause() {
      if (!connection) return;
      detach();
      checkpoint('paused');
      options.onStatus('paused', '已断开接收，数据仍在生成。继续时会补齐缺少的事件。');
    },
    resume: connect,
    cancel() {
      checkpoint('cancelled');
      const closing = release();
      const token = generation;
      options.onStatus('cancelled', CANCELLED);
      void closing?.catch(() => {
        if (generation === token) options.onStatus('cancelled', '本页已停止接收，服务端取消尚未确认。');
      });
    },
    dispose() {
      disposed = true;
      release(false);
    },
  };
}
