import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';

import { createLiveService } from './live.mjs';

async function serve(t, generate, ttlMs) {
  const service = createLiveService({ generate, ttlMs });
  const server = createServer({ highWaterMark: 4096 }, service.handle);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    service.dispose();
    server.close();
    server.closeAllConnections();
    await once(server, 'close');
  });
  const request = (path = '', method = 'GET', body) => globalThis.fetch(`http://127.0.0.1:${server.address().port}/${path}`, { method, body, signal: t.signal });
  async function start() {
    const response = await request('', 'POST');
    assert.equal(response.status, 201);
    const { turnId } = await response.json();
    assert.match(turnId, /^[a-f0-9-]{36}$/);
    return turnId;
  }
  return { start, request, dispose: service.dispose };
}

function frame(turnId, seq, op) {
  return { protocolVersion: 1, viewId: 'orders', turnId, seq, baseRevision: seq - 1, payload: { id: 'orders', op } };
}

async function read(response) {
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/x-ndjson; charset=utf-8$/);
  const text = await response.text();
  if (!text) return [];
  assert.ok(text.endsWith('\n'));
  return text
    .trimEnd()
    .split('\n')
    .map((line) => JSON.parse(line));
}

test('断开 HTTP 后继续生成，重连只补发未确认帧并接收实时末帧', { timeout: 5000 }, async (t) => {
  const begin = Promise.withResolvers();
  const next = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const published = Promise.withResolvers();
  let calls = 0;
  const { request, start } = await serve(t, async function* (id, signal) {
    calls++;
    await begin.promise;
    yield frame(id, 1, 'create');
    await next.promise;
    assert.equal(signal.aborted, false);
    yield frame(id, 2, 'patch');
    published.resolve();
    await finish.promise;
    yield frame(id, 3, 'done');
  });
  const id = await start();
  const original = await request(`${id}?after=0`);
  begin.resolve();
  const reader = original.body.getReader();
  const decoder = new globalThis.TextDecoder();
  let first = '';
  while (!first.endsWith('\n')) {
    const chunk = await reader.read();
    assert.equal(chunk.done, false);
    first += decoder.decode(chunk.value, { stream: true });
  }
  assert.deepEqual(JSON.parse(first), frame(id, 1, 'create'));
  await reader.cancel();
  next.resolve();
  await published.promise;
  const resumed = await request(`${id}?after=1`);
  const other = await request(`${id}?after=2`);
  finish.resolve();
  const done = frame(id, 3, 'done');
  assert.deepEqual(await read(resumed), [frame(id, 2, 'patch'), done]);
  assert.deepEqual(await read(other), [done]);
  assert.deepEqual(await read(await request(`${id}?after=0`)), [frame(id, 1, 'create'), frame(id, 2, 'patch'), done]);
  assert.deepEqual(await read(await request(`${id}?after=3`)), []);
  assert.equal(calls, 1);
});

test('并行轮次隔离，取消中止生成和所有订阅，迟到帧不能复活轮次', { timeout: 5000 }, async (t) => {
  const signals = new Map();
  const proceed = Promise.withResolvers();
  const { request, start } = await serve(t, async function* (id, signal) {
    signals.set(id, signal);
    yield frame(id, 1, 'create');
    await proceed.promise;
    yield frame(id, 2, 'done');
  });
  const [a, b] = await Promise.all([start(), start()]);
  assert.notEqual(a, b);
  const first = await request(`${a}?after=0`);
  const second = await request(`${a}?after=1`);
  assert.equal((await request(a, 'DELETE')).status, 204);
  assert.deepEqual(await read(first), [frame(a, 1, 'create')]);
  assert.deepEqual(await read(second), []);
  assert.equal(signals.get(a).aborted, true);
  assert.equal(signals.get(b).aborted, false);
  proceed.resolve();
  assert.deepEqual(await read(await request(`${b}?after=1`)), [frame(b, 2, 'done')]);
  assert.equal((await request(`${a}?after=0`)).status, 404);
  assert.equal((await request(a, 'DELETE')).status, 404);
});

test('异步失败、缺失末帧、末帧后异常或续写都不能交付 done', { timeout: 5000 }, async (t) => {
  for (const mode of ['failed', 'truncated', 'late error', 'extra']) {
    const proceed = Promise.withResolvers();
    const { request, start } = await serve(t, async function* (id) {
      yield frame(id, 1, 'create');
      await proceed.promise;
      if (mode === 'truncated') return;
      if (mode !== 'failed') yield frame(id, 2, 'done');
      if (mode === 'extra') yield frame(id, 3, 'patch');
      else throw new Error('private');
    });
    const id = await start();
    const stream = await request(`${id}?after=0`);
    proceed.resolve();
    assert.deepEqual(await read(stream), [frame(id, 1, 'create')]);
    const retry = await request(`${id}?after=1`);
    assert.equal(retry.status, 500);
    assert.equal(await retry.text(), '');
  }
});

test('订阅端拒绝跳号、错轮次、错误操作、超长行及超限队列', { timeout: 5000 }, async (t) => {
  for (const invalid of ['gap', 'identity', 'operation', 'line', 'count', 'bytes']) {
    const { start, request } = await serve(t, async function* (id) {
      yield frame(id, 1, 'create');
      const count = invalid === 'count' ? 129 : invalid === 'bytes' ? 22 : 3;
      for (let i = 2; i < count; i++) {
        const event = frame(id, i, 'patch');
        if (invalid === 'identity') event.turnId = 'other';
        if (invalid === 'operation') event.payload.op = 'create';
        if (invalid === 'line') event.payload.text = '单'.repeat(24000);
        if (invalid === 'bytes') event.payload.text = '单'.repeat(20000);
        yield event;
      }
      yield frame(id, invalid === 'gap' ? count + 1 : count, 'done');
    });
    assert.equal((await request(`${await start()}?after=0`)).status, 500);
  }
});

test('回放跨越写缓冲区的 128 帧，慢连接恢复写入后仍按原序交付', { timeout: 5000 }, async (t) => {
  const { start, request } = await serve(t, async function* (id) {
    yield frame(id, 1, 'create');
    for (let i = 2; i < 128; i++) {
      const event = frame(id, i, 'patch');
      event.payload.text = '单'.repeat(2000);
      yield event;
    }
    yield frame(id, 128, 'done');
  });
  const id = await start();
  const frames = await read(await request(`${id}?after=0`));
  assert.deepEqual(
    frames.map(({ seq }) => seq),
    Array.from({ length: 128 }, (_, i) => i + 1),
  );
  assert.deepEqual(frames.at(-1), frame(id, 128, 'done'));
});

test('校验请求、游标和资源上限，释放服务时关闭挂起的请求', { timeout: 5000 }, async (t) => {
  const { start, request, dispose } = await serve(t, async function* (id, signal) {
    yield frame(id, 1, 'create');
    await once(signal, 'abort');
  });
  assert.equal((await request('', 'POST', 'data')).status, 400);
  assert.equal((await request('', 'GET')).status, 405);
  const id = await start();
  assert.equal((await request(`${id}?after=0`, 'DELETE')).status, 400);
  for (const query of ['', '?after=', '?after=-1', '?after=1.5', '?after=1e0', '?after=0&after=1', '?after=0?after=1', '?after=9007199254740992']) {
    assert.equal((await request(id + query)).status, 400);
  }
  assert.equal((await request(`${id}?after=2`)).status, 409);
  const streams = await Promise.all(Array.from({ length: 8 }, () => request(`${id}?after=1`)));
  assert.equal((await request(`${id}?after=1`)).status, 429);
  for (let i = 1; i < 32; i++) await start();
  assert.equal((await request('', 'POST')).status, 429);
  dispose();
  dispose();
  for (const stream of streams) assert.deepEqual(await read(stream), []);
  assert.equal((await request('', 'POST')).status, 503);
});

test('过期时关闭活跃流、终止 Runner 并释放已完成轮次的历史', { timeout: 5000 }, async (t) => {
  let aborted = false;
  let active = false;
  const { start, request } = await serve(
    t,
    async function* (id, signal) {
      yield frame(id, 1, 'create');
      if (active) {
        await once(signal, 'abort');
        aborted = true;
      } else yield frame(id, 2, 'done');
    },
    150,
  );
  const completed = await start();
  assert.equal((await read(await request(`${completed}?after=0`))).length, 2);
  active = true;
  const running = await start();
  assert.deepEqual(await read(await request(`${running}?after=0`)), [frame(running, 1, 'create')]);
  assert.equal(aborted, true);
  for (const id of [completed, running]) assert.equal((await request(`${id}?after=0`)).status, 404);
});
