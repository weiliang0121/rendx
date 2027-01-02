import { Buffer } from 'node:buffer';
import { randomUUID } from 'node:crypto';
import { clearTimeout, setTimeout } from 'node:timers';

import { Resources, Runner } from '@weiliang0121/capix-runtime';
import { Scene } from '@weiliang0121/capix-structure';

const MAX_TURNS = 32;
const MAX_CLIENTS = 8;
const MAX_FRAMES = 128;
const MAX_LINE_BYTES = 64 * 1024;
const MAX_TURN_BYTES = 1024 * 1024;

const preserve = (value) => value;

function encode(frame, id, index) {
  const { turnId, viewId, protocolVersion, seq, baseRevision, payload } = frame;
  if (turnId !== id || protocolVersion !== 1 || viewId !== 'orders' || payload.id !== viewId) throw new Error('Unexpected live frame identity');
  if (seq !== index + 1 || baseRevision !== index || index >= MAX_FRAMES) throw new Error('Invalid live frame sequence');
  if (index === 0 ? payload.op !== 'create' : payload.op !== 'patch' && payload.op !== 'done') throw new Error('Invalid live operation');
  const line = Buffer.from(JSON.stringify(frame) + '\n');
  if (line.length - 1 > MAX_LINE_BYTES) throw new Error('Live frame too large');
  return line;
}

function publish(turn, line) {
  turn.lines.push(line);
  for (const flush of turn.clients.values()) flush();
}

async function run(turn, generate) {
  let bytes = 0;
  let done;
  let failure;
  const scene = new Scene({
    output: { delta: preserve, result: preserve },
    async run(work) {
      for await (const frame of generate(work.input, work.signal)) {
        work.signal.throwIfAborted();
        if (done) throw new Error('Frame after done');
        work.output.emit(frame);
        // CAPiX 隔离订阅异常，收到失败通知后停止读取生成器。
        if (failure) throw failure;
      }
      if (!done) throw new Error('Missing done frame');
      return turn.lines.length + 1;
    },
  });
  const runner = new Runner(scene, new Resources()).build();
  const unsubscribe = runner.output.subscribe({
    receive(event) {
      if (event.kind !== 'delta' || turn.state !== 'running') return;
      const line = encode(event.delta, turn.id, turn.lines.length);
      bytes += line.length;
      if (bytes > MAX_TURN_BYTES) throw new Error('Live turn too large');
      if (event.delta.payload.op === 'done') done = line;
      else publish(turn, line);
    },
    failed(error) {
      failure = error;
    },
  });
  turn.cancel = () => {
    unsubscribe();
    runner.cancel();
  };
  try {
    await runner.run(turn.id);
    // 生成器可能在 yield done 后抛错，等 Runner 完成收尾再交付末帧。
    if (turn.state === 'running') {
      turn.state = 'complete';
      publish(turn, done);
    }
  } finally {
    unsubscribe();
    turn.cancel = undefined;
  }
}

// 历史和实时推送共用一份有界队列，每条连接只保存自己的读取位置。
function subscribe(turn, res, cursor) {
  function detach() {
    turn.clients.delete(res);
    res.off('close', detach);
    res.off('drain', flush);
  }
  function flush() {
    if (res.destroyed || res.writableEnded) return detach();
    while (cursor < turn.lines.length && !res.writableNeedDrain) res.write(turn.lines[cursor++]);
    if (turn.state === 'complete' && cursor === turn.lines.length) {
      detach();
      res.end();
    }
  }
  turn.clients.set(res, flush);
  res.once('close', detach);
  res.on('drain', flush);
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8' });
  res.flushHeaders();
  flush();
}

function stop(turn, state) {
  turn.state = state;
  turn.cancel?.();
  turn.lines.length = 0;
  for (const res of turn.clients.keys()) res.end();
  turn.clients.clear();
}

export function createLiveService({ generate, ttlMs = 120000 }) {
  const turns = new Map();
  let disposed = false;

  function remove(turn) {
    clearTimeout(turn.timer);
    turns.delete(turn.id);
    stop(turn, 'cancelled');
  }

  function handle(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (disposed) return res.writeHead(503).end();
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] ?? 0) !== 0) return res.writeHead(400).end();
    const [path, query, extra] = req.url.split('?');
    if (extra !== undefined || (req.method !== 'GET' && query !== undefined)) return res.writeHead(400).end();
    if (path === '/') {
      if (req.method !== 'POST') return res.writeHead(405, { Allow: 'POST' }).end();
      if (turns.size >= MAX_TURNS) return res.writeHead(429).end();
      const turn = { id: randomUUID(), state: 'running', lines: [], clients: new Map() };
      turns.set(turn.id, turn);
      turn.timer = setTimeout(() => remove(turn), ttlMs).unref();
      res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify({ turnId: turn.id }));
      void run(turn, generate).catch(() => {
        if (turn.state === 'running') stop(turn, 'failed');
      });
      return;
    }
    const turn = turns.get(path.slice(1));
    if (!turn) return res.writeHead(404).end();
    if (req.method === 'DELETE') {
      remove(turn);
      return res.writeHead(204).end();
    }
    if (req.method !== 'GET') return res.writeHead(405, { Allow: 'GET, DELETE' }).end();
    if (turn.state === 'failed') return res.writeHead(500).end();
    const cursor = Number(/^after=(0|[1-9]\d*)$/.exec(query)?.[1]);
    if (!Number.isSafeInteger(cursor)) return res.writeHead(400).end();
    if (cursor > turn.lines.length) return res.writeHead(409).end();
    if (turn.clients.size >= MAX_CLIENTS) return res.writeHead(429).end();
    subscribe(turn, res, cursor);
  }

  function dispose() {
    disposed = true;
    for (const turn of turns.values()) remove(turn);
  }

  return { handle, dispose };
}
