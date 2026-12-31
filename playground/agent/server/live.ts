import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { INTERVAL_MS, LIVE_PATH, orderFrames } from '../src/live-source.ts';
import { orders } from '../src/protocol.ts';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ViteDevServer } from 'vite';

interface LiveService {
  handle(req: IncomingMessage, res: ServerResponse): void | Promise<void>;
  dispose(): void;
}

async function* generate(turnId: string, signal: AbortSignal) {
  for (const frame of orderFrames(turnId, orders)) {
    if (frame.seq > 1) await delay(INTERVAL_MS, undefined, { signal });
    signal.throwIfAborted();
    yield frame;
  }
}

// CAPiX 只安装在独立示例中，按需从本地开发服务加载。静态站点无需 Node 依赖。
export function registerLive(server: ViteDevServer, localRequest: (req: IncomingMessage) => boolean) {
  const dir = resolve(server.config.root, '../examples/capix');
  let live: Promise<LiveService> | undefined;
  server.middlewares.use(LIVE_PATH, (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!localRequest(req)) {
      res.writeHead(403).end();
      return;
    }
    if (!live && !existsSync(resolve(dir, 'node_modules/@weiliang0121/capix-runtime'))) {
      if (req.method === 'POST') res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ local: true }));
      else res.writeHead(404).end();
      return;
    }
    live ??= import(pathToFileURL(resolve(dir, 'live.mjs')).href).then(({ createLiveService }) => createLiveService({ generate }));
    live.then((service) => service.handle(req, res)).catch(next);
  });
  server.httpServer?.once('close', () => {
    void live?.then(
      (service) => service.dispose(),
      () => {},
    );
  });
}
