import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

import { chromium } from 'playwright';

const playground = fileURLToPath(new URL('../../playground/', import.meta.url));
const requirePlayground = createRequire(join(playground, 'package.json'));
const { createServer } = await import(pathToFileURL(requirePlayground.resolve('vite')).href);
const livePath = '/api/rendx-live/';

// 第二个 HTTP 订阅单独观察生产端，不占用页面的游标。读到下一帧即可继续，无需猜测帧何时产生。
async function readNextFrame(url, signal) {
  const response = await globalThis.fetch(url, { signal });
  assert.equal(response.status, 200);
  const reader = response.body.pipeThrough(new globalThis.TextDecoderStream()).getReader();
  try {
    let text = '';
    while (!text.includes('\n')) {
      const { done, value } = await reader.read();
      assert.equal(done, false, '服务端应在接收端暂停后继续发布订单');
      text += value;
    }
    return JSON.parse(text.split('\n', 1)[0]);
  } finally {
    await reader.cancel();
  }
}

test('实时页断开后以原游标补收订单，重开和取消隔离两轮，窄屏保留图表', { timeout: 35000 }, async (t) => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'rendx-live-vite-'));
  let server, browser;
  t.after(async () => {
    await browser?.close();
    await server?.close();
    await rm(cacheDir, { recursive: true, force: true });
  });
  server = await createServer({
    root: playground,
    base: '/',
    envDir: false,
    cacheDir,
    logLevel: 'error',
    optimizeDeps: { entries: ['agent/live.html'] },
    server: { host: '127.0.0.1', port: 0, hmr: false },
  });
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  const requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.route('**/*', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin || (url.pathname.startsWith('/api/') && !url.pathname.startsWith(livePath))) {
      errors.push('实时页发出了演示以外的请求');
      return route.abort();
    }
    if (url.pathname.startsWith(livePath)) requests.push([req.method(), url.pathname + url.search]);
    return route.continue();
  });

  const waitPhase = (phase, timeout = 5000) => page.locator('#state[data-phase="' + phase + '"]').waitFor({ timeout });
  const metrics = () => page.locator('#seq, #revision, #total').evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.id, Number(node.textContent)])));
  const started = () => page.waitForResponse((res) => res.url() === origin + livePath && res.request().method() === 'POST');
  const [first] = await Promise.all([started(), page.goto(origin + '/agent/live.html')]);
  assert.equal(first.status(), 201);
  const firstPath = livePath + (await first.json()).turnId;
  await waitPhase('running');
  assert.equal(await page.locator('#source').textContent(), 'CAPiX');
  const canvas = page.locator('#plot canvas').first();
  await canvas.waitFor();
  await page.locator('#connection').click();
  await waitPhase('paused');
  const paused = await metrics();
  assert.ok(paused.seq >= 1 && paused.seq < 7);
  assert.ok(paused.total > 0);
  const savedCanvas = await canvas.elementHandle();
  const next = await readNextFrame(origin + firstPath + '?after=' + paused.seq, t.signal);
  assert.equal(next.seq, paused.seq + 1);
  assert.deepEqual(await metrics(), paused);
  assert.equal(await savedCanvas.evaluate((node) => node.isConnected), true);

  await page.locator('#connection').click();
  await waitPhase('running');
  await page.waitForFunction(() => globalThis.document.querySelector('#seq').textContent === '7', undefined, { timeout: 11000 });
  assert.deepEqual(await metrics(), { seq: 7, revision: 7, total: 718 });
  await waitPhase('done');
  assert.equal(await savedCanvas.evaluate((node) => node.isConnected), true);
  assert.deepEqual(await metrics(), { seq: 9, revision: 8, total: 764 });
  const ledger = await page.locator('#events li').allTextContents();
  assert.equal(ledger.length, 9);
  assert.match(ledger[2], /周三.*50 单/);
  assert.match(ledger[7], /周三.*96 单/);
  assert.deepEqual(requests, [
    ['POST', livePath],
    ['GET', firstPath + '?after=0'],
    ['GET', firstPath + '?after=' + paused.seq],
  ]);

  const [second] = await Promise.all([started(), page.locator('#restart').click()]);
  assert.equal(second.status(), 201);
  const secondPath = livePath + (await second.json()).turnId;
  assert.notEqual(secondPath, firstPath);
  await waitPhase('running');
  await page.waitForFunction(() => globalThis.document.querySelector('#seq').textContent === '1');
  assert.equal(await savedCanvas.evaluate((node) => node.isConnected), false);
  const [cancelled] = await Promise.all([page.waitForResponse((res) => res.url() === origin + secondPath && res.request().method() === 'DELETE'), page.locator('#cancel').click()]);
  assert.equal(cancelled.status(), 204);
  await waitPhase('cancelled');
  const stopped = await metrics();
  assert.equal(stopped.seq, 1);
  assert.equal((await globalThis.fetch(origin + secondPath + '?after=1', { signal: t.signal })).status, 404);
  await delay(1300);
  assert.deepEqual(await metrics(), stopped);
  await waitPhase('cancelled');
  assert.equal(await canvas.isVisible(), true);
  const box = await canvas.boundingBox();
  assert.ok(box.width > 0 && box.x >= 0 && box.x + box.width <= 360);
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
  assert.deepEqual(errors, []);
});
