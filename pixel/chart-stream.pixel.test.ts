import { afterEach, describe, expect, it } from 'vitest';

import { createChartStream } from '@weiliang0121/rendx-chart-plugin';
import { EMPTY, RED, cleanup, mountApp, snapshot } from './helpers';

import type { ChartStreamEvent } from '@weiliang0121/rendx-chart-plugin';

afterEach(cleanup);

describe.each(['canvas', 'svg'] as const)('%s 流式绘图', (renderer) => {
  it('收到完整数据行即可见，半行不覆盖原图，取消后下一轮能接着画', async () => {
    const size = { width: 200, height: 100 };
    const app = mountApp({ ...size, renderer });
    const id = '订单';
    const spec = {
      key: 'day',
      data: [],
      channels: { x: { field: 'day', scale: { type: 'band', domain: ['一', '二'] } }, y: { field: 'n', scale: { type: 'linear', domain: [0, 100] } } },
      mark: { type: 'bar', options: { fill: 'red' } },
    } as const;
    const line = (event: ChartStreamEvent) => JSON.stringify(event) + '\n';
    const create = line({ op: 'create', id, spec });
    const add = (day: string, n: number) => line({ op: 'patch', id, patch: { upsert: [{ day, n }] } });
    const onError = ({ message }: { message: string }) => {
      throw new Error(message);
    };
    const stream = createChartStream({
      size,
      onError,
      onChange(session, op) {
        if (op === 'create') app.use(session.chart);
        app.render();
      },
    });

    const next = add('二', 80);
    const bytes = new TextEncoder();
    let source!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        source = controller;
      },
    });
    const reader = new Response(body).body!.getReader();
    try {
      source.enqueue(bytes.encode(create + add('一', 50) + next.slice(0, -2)));
      stream.write((await reader.read()).value!);
      expect(stream.status).toBe('active');
      const first = await snapshot(app);
      expect(first.at(50, 75)).toEqual(RED);
      expect(first.at(150, 75)).toEqual(EMPTY);

      source.enqueue(bytes.encode(next.slice(-2) + add('一', 10).trimEnd()));
      stream.write((await reader.read()).value!);
      expect((await snapshot(app)).at(150, 75)).toEqual(RED);
      stream.cancel();
      const original = stream.session!.chart.nodes.get('一');
      const continuation = createChartStream({ session: stream.session, onError, onChange: () => app.render() });
      continuation.write(add('二', 10) + line({ op: 'done', id }));
      expect(continuation.status).toBe('done');
      expect(continuation.session!.chart.nodes.get('一')).toBe(original);
      const last = await snapshot(app);
      expect(last.at(50, 75)).toEqual(RED);
      expect(last.at(150, 75)).toEqual(EMPTY);
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
  });
});
