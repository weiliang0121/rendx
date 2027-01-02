import type { ChartStreamEvent } from '@weiliang0121/rendx-chart-plugin';

export const LIVE_PATH = '/api/rendx-live';
export const INTERVAL_MS = 1200;

export interface LiveFrame {
  protocolVersion: 1;
  viewId: 'orders';
  turnId: string;
  seq: number;
  baseRevision: number;
  payload: ChartStreamEvent;
}

type Week = typeof import('./protocol').orders;

// 周三先收到 App 订单，最后才收到 Web 补报。两次更新用同一个 day 作行键。
export function* orderFrames(turnId: string, rows: Week): Generator<LiveFrame> {
  const id = 'orders';
  let seq = 0;
  function frame(payload: ChartStreamEvent): LiveFrame {
    const baseRevision = seq;
    return { protocolVersion: 1, viewId: id, turnId, seq: ++seq, baseRevision, payload };
  }
  const pending = rows[2];
  const row = ({ day, total, App }: Week[number], partial = false) => ({ day, count: partial ? App : total, status: partial ? '待补报' : '已到齐' });
  yield frame({
    op: 'create',
    id,
    spec: {
      key: 'day',
      data: [row(rows[0])],
      mark: 'bar',
      channels: {
        x: { field: 'day', scale: { type: 'band', domain: rows.map((item) => item.day), paddingInner: 0.52, paddingOuter: 0.26 } },
        y: { field: 'count', baseline: 0, scale: { type: 'linear', domain: [0, 160] } },
        color: 'status',
      },
      guides: [
        { type: 'grid', axis: 'y', tick: { interval: 40 }, dash: [3, 3] },
        { type: 'axis', axis: 'y', line: { hidden: true }, tickLength: 0, tick: { interval: 40 }, label: { offset: 10 } },
        { type: 'axis', axis: 'x', tickLength: 0, label: { offset: 10 } },
      ],
      tooltip: { width: 128, lineHeight: 18 },
      accessibility: { label: '每日订单量，单位为单', keyboard: true },
    },
  });
  const upsert = (item: ReturnType<typeof row>) => frame({ op: 'patch', id, patch: { upsert: [item] } });
  for (const item of rows.slice(1)) yield upsert(row(item, item === pending));
  yield upsert(row(pending));
  yield frame({ op: 'done', id });
}
