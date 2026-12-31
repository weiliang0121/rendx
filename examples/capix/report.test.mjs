import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

import orders from './orders.json' with { type: 'json' };
import { buildReport } from './report.mjs';

let browser, dir, report;
before(async () => {
  browser = await chromium.launch();
  dir = await mkdtemp(join(tmpdir(), 'rendx-capix-test-'));
  report = await buildReport(orders);
});
after(async () => {
  await browser?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function open(t, html, options = {}) {
  const file = join(dir, 'report.html');
  await writeFile(file, html);
  const page = await browser.newPage(options);
  page.setDefaultTimeout(5000);
  const issues = [];
  page.on('pageerror', (e) => issues.push(e.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') issues.push(msg.text());
  });
  await page.route(/^https?:/, (route) => {
    issues.push(route.request().url());
    return route.abort();
  });
  t.after(async () => {
    await page.close();
    assert.deepEqual(issues, []);
  });
  await page.addInitScript(() => {
    // 既检查节点移除，也检查观察器实际断开，包含异步创建的分流场景。
    const observed = new Set();
    globalThis.observedCount = () => observed.size;
    globalThis.ResizeObserver = class extends globalThis.ResizeObserver {
      observe(target) {
        observed.add(this);
        super.observe(target);
      }
      disconnect() {
        observed.delete(this);
        super.disconnect();
      }
    };
  });
  await page.goto(pathToFileURL(file).href);
  return page;
}

test('报告在独立文件中还原选区和比例，临时调整不改写记录，退出释放观察器', async (t) => {
  assert.equal(report.count, 5);
  assert.equal(report.lastStep, 4);
  const page = await open(t, report.html);
  const slider = page.getByRole('slider');
  const value = () => slider.getAttribute('aria-valuetext');
  const observed = () => page.evaluate(() => globalThis.observedCount());
  assert.match(await value(), /342 单.*239 单.*103 单/);
  assert.equal(await observed(), 2);
  await slider.press('Home');
  assert.match(await value(), /一号仓 0%/);
  await page.locator('#reset').click();
  assert.match(await value(), /一号仓 70%/);
  await page.locator('#previous').click();
  assert.match(await value(), /一号仓 60%/);
  await page.locator('#previous').click();
  assert.equal(await page.locator('.related-panel .subtitle').textContent(), 'App 210 单 · Web 132 单');
  assert.equal(await page.locator('#figure .selected').count(), 6);
  await page.locator('.related-panel .table-toggle').click();
  assert.equal(await page.locator('.related-panel .data').isVisible(), true);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.locator('html.dark').waitFor();
  await page.setViewportSize({ width: 360, height: 850 });
  // 等待 ResizeObserver 按新视口调整画布，避免把布局提交前一帧的尺寸当成最终结果。
  await page.waitForFunction(() => {
    const { document } = globalThis;
    const plot = document.querySelector('.main-panel .plot');
    return plot.clientWidth === plot.querySelector('canvas').clientWidth && document.documentElement.scrollWidth === 360;
  });
  for (let i = 0; i < 3; i++) {
    await page.locator('#mode').click();
    assert.equal(await observed(), 0);
    assert.equal(await page.locator('#figure > *').count(), 0);
    await page.locator('#mode').click();
    assert.equal(await observed(), 2);
    assert.equal(await page.locator('.related-panel .data').isVisible(), false);
  }
  // 同一轮事件里立刻卸载，晚到的场景不能重新占用宿主。
  await page.evaluate(() => {
    globalThis.document.getElementById('next').click();
    globalThis.document.getElementById('mode').click();
  });
  assert.equal(await observed(), 0);
});

test('禁用脚本和纯静态报告均能读取带选框的图、表格和分流结果', async (t) => {
  const snapshot = await buildReport(orders, true);
  assert.equal(snapshot.scriptBytes, 0);
  assert.doesNotMatch(snapshot.html, /<script/i);
  for (const html of [report.html, snapshot.html]) {
    const page = await open(t, html, { javaScriptEnabled: false });
    assert.equal(await page.locator('#static img').evaluate((image) => image.naturalWidth), 710);
    assert.match(await page.locator('.split').textContent(), /239 单.*103 单/);
    await page.locator('summary').click();
    assert.deepEqual(await page.locator('tbody tr.selected').allTextContents(), ['周三96', '周四135', '周五111']);
  }
});

test('多张图分别保留末态，转义图中文字，不携带对话、工具参数或扩展字段', async (t) => {
  const title = '</script><b>季度 & 收入</b>';
  const chart = { title, unit: '元', labels: ['甲', '乙'], mark: 'bar', series: [{ name: '费用', values: [21, 19] }] };
  const view = { source: 'custom', chart, selection: [], extra: '私密字段' };
  const ask = { type: 'ask', at: 1, text: '私密提问', skill: false };
  const answer = { type: 'answer', at: 2, text: '私密回复', modelText: '私密输出', status: 'ok', elapsedMs: 800, view, activate: true, trace: { model: 'model', skill: false, tool: { name: 'draw_chart', arguments: '私密参数' } } };
  const { html } = await buildReport({ ...orders, initial: { ...orders.initial, answer: '私密首条' }, events: [...orders.events, ask, answer, { type: 'table', figure: 0, open: true, at: 5000 }] });
  assert.doesNotMatch(html, /私密|<b>季度/);
  const page = await open(t, html);
  assert.equal(await page.locator('#static article').count(), 2);
  assert.equal(await page.locator('#figure .data').isVisible(), true);
  await page.locator('#previous').click();
  assert.equal(await page.locator('#figure h2').textContent(), title);
  assert.equal(await page.locator('#figure .order-tools').count(), 0);
});
