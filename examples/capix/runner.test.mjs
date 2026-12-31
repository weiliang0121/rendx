import assert from 'node:assert/strict';
import test from 'node:test';

import { replayWithCapix } from './runner.mjs';

const view = {
  source: 'custom',
  chart: { title: '订单', unit: '单', mark: 'bar', labels: ['周一'], series: [{ name: '订单', values: [8] }] },
  selection: [],
};

function frame(step, figure = 0) {
  return { step, figure, active: figure, label: `图 ${figure + 1}`, view, table: false, relatedTable: false };
}

test('真实 Runner 按投影顺序传递每一帧，保留跨图、表格和视图状态', async () => {
  const session = { id: 'orders' };
  const frames = [frame(0), { ...frame(3, 1), table: true }, { ...frame(8), active: null, relatedTable: true, view: { ...view, selection: ['周一'] } }];
  const received = [];
  const result = await replayWithCapix(
    session,
    (input) => {
      assert.deepEqual(input, session);
      return frames;
    },
    (value) => received.push(value),
  );
  assert.deepEqual(received, frames);
  assert.deepEqual(result, { count: 3, lastStep: 8 });
});

test('空投影没有末步，单一第零步保留零值', async () => {
  assert.deepEqual(await replayWithCapix({}, () => [], assert.fail), { count: 0, lastStep: null });
  assert.deepEqual(
    await replayWithCapix(
      {},
      () => [frame(0)],
      () => {},
    ),
    { count: 1, lastStep: 0 },
  );
});

test('投影校验失败或步号无效时不向宿主发送帧', async () => {
  const invalid = new Error('invalid session');
  const received = [];
  const receive = (value) => received.push(value);
  await assert.rejects(
    replayWithCapix(
      {},
      () => {
        throw invalid;
      },
      receive,
    ),
    (error) => error === invalid,
  );
  for (const steps of [[2, 2], [2, 1], [-1], [0.5]]) {
    await assert.rejects(
      replayWithCapix({}, () => steps.map((step) => frame(step)), receive),
      /strictly increasing/,
    );
  }
  assert.deepEqual(received, []);
});

test('宿主接收失败时调用方取得原始异常，后续帧停止交付', async () => {
  const failure = new Error('host unavailable');
  const received = [];
  await assert.rejects(
    replayWithCapix(
      {},
      () => [frame(0), frame(2), frame(5)],
      (value) => {
        received.push(value.step);
        if (value.step === 2) throw failure;
      },
    ),
    (error) => error === failure,
  );
  assert.deepEqual(received, [0, 2]);
  await assert.rejects(
    replayWithCapix(
      {},
      () => [frame(0)],
      async () => {},
    ),
    /synchronously/,
  );
});

test('交付期间改动投影时可以检测到中间帧和末帧的丢失', async () => {
  for (const [removedIndex, error] of [
    [1, /out of order/],
    [2, /incomplete/],
  ]) {
    const frames = [frame(0), frame(3), frame(8)];
    const receive = (value) => {
      if (value.step === 0) frames.splice(removedIndex, 1);
    };
    await assert.rejects(
      replayWithCapix({}, () => frames, receive),
      error,
    );
  }
});
