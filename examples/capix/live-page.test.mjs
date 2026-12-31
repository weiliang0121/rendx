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

async function createLivePage(t, { local = false } = {}) {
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
    // 只允许测试本身触发刷新，避免并行构建或编辑文件导致整页重载。
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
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
    if (local && req.method() === 'POST' && url.pathname === livePath) return route.fulfill({ json: { local: true } });
    return route.continue();
  });

  const waitPhase = (phase, timeout = 5000) => page.locator('#state[data-phase="' + phase + '"]').waitFor({ timeout });
  const metrics = () => page.locator('#seq, #revision, #total').evaluateAll((nodes) => Object.fromEntries(nodes.map((node) => [node.id, Number(node.textContent)])));
  const started = () => page.waitForResponse((res) => res.url() === origin + livePath && res.request().method() === 'POST');
  return { page, origin, requests, errors, waitPhase, metrics, started };
}

test('实时页断开后以原游标补收订单，重开和取消隔离两轮，窄屏保留图表', { timeout: 35000 }, async (t) => {
  const { page, origin, requests, errors, waitPhase, metrics, started } = await createLivePage(t);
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

  const count = requests.length;
  await page.reload();
  await waitPhase('done');
  assert.deepEqual(await metrics(), { seq: 9, revision: 8, total: 764 });
  assert.deepEqual(await page.locator('#events li').allTextContents(), ledger);
  assert.equal(requests.length, count);
  const restoredCanvas = await canvas.elementHandle();
  const [second] = await Promise.all([started(), page.locator('#restart').click()]);
  assert.equal(second.status(), 201);
  const secondPath = livePath + (await second.json()).turnId;
  assert.notEqual(secondPath, firstPath);
  await waitPhase('running');
  await page.waitForFunction(() => globalThis.document.querySelector('#seq').textContent === '1');
  assert.equal(await restoredCanvas.evaluate((node) => node.isConnected), false);
  const [cancelled] = await Promise.all([page.waitForResponse((res) => res.url() === origin + secondPath && res.request().method() === 'DELETE'), page.locator('#cancel').click()]);
  assert.equal(cancelled.status(), 204);
  await waitPhase('cancelled');
  const stopped = await metrics();
  assert.equal(stopped.seq, 1);
  assert.equal((await globalThis.fetch(origin + secondPath + '?after=1', { signal: t.signal })).status, 404);
  await delay(1300);
  assert.deepEqual(await metrics(), stopped);
  await waitPhase('cancelled');
  const stoppedCount = requests.length;
  await page.reload();
  await waitPhase('cancelled');
  assert.deepEqual(await metrics(), stopped);
  assert.equal(requests.length, stoppedCount);
  assert.equal(await canvas.isVisible(), true);
  const box = await canvas.boundingBox();
  assert.ok(box.width > 0 && box.x >= 0 && box.x + box.width <= 360);
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth));
  assert.deepEqual(errors, []);
});

test('接收中刷新沿用轮次和已确认游标，暂停刷新不发请求，服务端记录丢失后保留图表并允许重开', { timeout: 30000 }, async (t) => {
  const { page, origin, requests, errors, waitPhase, metrics, started } = await createLivePage(t);
  // 记录真正离开页面时的游标，避免下一条事件恰好在测试读取指标与刷新之间抵达。
  await page.addInitScript(() => {
    globalThis.addEventListener('pagehide', () => {
      globalThis.sessionStorage.setItem('test-seq', globalThis.document.querySelector('#seq').textContent);
    });
  });
  const [first] = await Promise.all([started(), page.goto(origin + '/agent/live.html')]);
  const path = livePath + (await first.json()).turnId;
  await page.locator('#events li').first().waitFor();
  const [resumed] = await Promise.all([page.waitForResponse((res) => res.url().startsWith(origin + path + '?after=')), page.reload()]);
  assert.equal(resumed.status(), 200);
  await waitPhase('running');
  await page.locator('#plot canvas').first().waitFor();
  await page.locator('#connection').click();
  await waitPhase('paused');
  const cursor = Number(await page.evaluate(() => globalThis.sessionStorage.getItem('test-seq')));
  const paused = await metrics();
  assert.ok(cursor > 0 && paused.seq >= cursor);
  const ledger = await page.locator('#events li').allTextContents();
  assert.equal(ledger.length, paused.seq);
  await page.reload();
  await waitPhase('paused');
  assert.deepEqual(await metrics(), paused);
  assert.deepEqual(await page.locator('#events li').allTextContents(), ledger);
  assert.deepEqual(requests, [
    ['POST', livePath],
    ['GET', path + '?after=0'],
    ['GET', path + '?after=' + cursor],
  ]);
  assert.deepEqual(errors, []);

  // 从服务端移除记录，和服务重启或 TTL 到期后续接得到同一个 404。
  const removed = await globalThis.fetch(origin + path, { method: 'DELETE', headers: { origin }, signal: t.signal });
  assert.equal(removed.status, 204);
  await page.locator('#connection').click();
  await waitPhase('failed');
  assert.match(await page.locator('#message').textContent(), /过期.*重新开始/);
  await page.reload();
  await waitPhase('failed');
  assert.deepEqual(await metrics(), paused);
  assert.equal(await page.locator('#plot canvas').first().isVisible(), true);
  assert.deepEqual(requests.slice(3), [['GET', path + '?after=' + paused.seq]]);
  const [next] = await Promise.all([started(), page.locator('#restart').click()]);
  assert.notEqual(livePath + (await next.json()).turnId, path);
  await waitPhase('running');
  await page.locator('#cancel').click();
  await waitPhase('cancelled');
  assert.deepEqual(
    errors.filter((message) => !message.includes('404 (Not Found)')),
    [],
  );
});

test('浏览器模拟刷新后从本地恢复，不再次探测服务端', { timeout: 20000 }, async (t) => {
  const { page, origin, requests, errors, waitPhase, metrics } = await createLivePage(t, { local: true });
  await page.goto(origin + '/agent/live.html');
  await page.locator('#events li').first().waitFor();
  await page.locator('#connection').click();
  await waitPhase('paused');
  const paused = await metrics();
  await page.reload();
  await waitPhase('paused');
  assert.equal(await page.locator('#source').textContent(), '浏览器模拟');
  assert.deepEqual(await metrics(), paused);
  await page.locator('#connection').click();
  await page.locator('#events li').nth(paused.seq).waitFor();
  assert.deepEqual(requests, [['POST', livePath]]);
  assert.deepEqual(errors, []);
});
