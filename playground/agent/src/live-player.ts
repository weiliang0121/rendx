import { createLiveReceiver } from './live-receiver';
import { openLiveTurn, TurnExpired, wait } from './live-transport';

import type { LiveTurn } from './live-transport';

export type Phase = 'opening' | 'running' | 'retrying' | 'paused' | 'done' | 'cancelled' | 'failed';

interface PlayerOptions {
  measure(): { width: number; height: number };
  onCommit: Parameters<typeof createLiveReceiver>[0]['onCommit'];
  onStatus(phase: Phase, message: string, source?: LiveTurn['source']): void;
}

export function createLivePlayer(options: PlayerOptions, open = openLiveTurn) {
  let receiver: ReturnType<typeof createLiveReceiver> | undefined;
  let turn: LiveTurn | undefined;
  let connection: AbortController | undefined;
  let generation = 0;

  function detach() {
    connection?.abort();
    connection = undefined;
    receiver?.disconnect();
  }

  // 网络断开保留轮次。只有取消、重开或退出才停止生产端。
  function release() {
    generation++;
    detach();
    receiver?.cancel();
    receiver = undefined;
    const closing = turn;
    turn = undefined;
    return closing?.close();
  }

  async function connect() {
    if (connection || !turn || !receiver || receiver.done) return;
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
        options.onStatus('done', '本周订单已逐日核对，周三的 Web 订单已补齐。');
        return;
      } catch (error) {
        reading = false;
        if (signal.aborted) return;
        current.disconnect();
        if (error instanceof TurnExpired || invalid) {
          void release()?.catch(() => {});
          options.onStatus('failed', error instanceof Error ? error.message : '无法应用图表事件。');
          return;
        }
        if (attempt) {
          connection = undefined;
          options.onStatus('paused', '连接中断，已保留已接收的数据。可以手动继续。');
          return;
        }
        options.onStatus('retrying', '连接中断，正在尝试续接。');
        await wait(700, signal).catch(() => {});
      }
    }
  }

  return {
    async start() {
      void release()?.catch(() => {});
      const token = generation;
      options.onStatus('opening', '正在创建新一轮。');
      try {
        const next = await open();
        if (generation !== token) {
          await next.close();
          return;
        }
        turn = next;
        receiver = createLiveReceiver({ turnId: next.id, size: options.measure(), onCommit: options.onCommit });
        await connect();
      } catch (error) {
        if (generation === token) options.onStatus('failed', error instanceof Error ? error.message : '无法启动演示。');
      }
    },
    pause() {
      if (!connection) return;
      detach();
      options.onStatus('paused', '已断开接收，数据仍在生成。继续时会补齐缺少的事件。');
    },
    resume: connect,
    cancel() {
      const closing = release();
      const token = generation;
      options.onStatus('cancelled', '本轮已取消，保留最后收到的图表。');
      void closing?.catch(() => {
        if (generation === token) options.onStatus('cancelled', '本页已停止接收，服务端取消尚未确认。');
      });
    },
    dispose() {
      void release()?.catch(() => {});
    },
  };
}
