import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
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

test('同图更新只生成一张末态快照，回放可返回更新前的选区和表格，报告不包含对话', async (t) => {
  const labels = ['周二', '周三'];
  const target = { figure: 0, revision: 2 };
  const chart = {
    title: '分渠道订单',
    unit: '单',
    labels,
    mark: 'bar',
    series: [
      { name: 'App', values: [68, 50] },
      { name: 'Web', values: [44, 46] },
    ],
  };
  const view = { source: 'channel', chart, selection: ['周三'], extra: '私密字段' };
  const session = {
    ...orders,
    events: [
      { type: 'select', at: 1, figure: 0, labels },
      { type: 'table', at: 2, figure: 0, open: true },
      { type: 'ask', at: 3, text: '私密追问', skill: false, target, view: { ...orders.initial.view, selection: labels } },
      { type: 'export', at: 4, figure: 0 },
      { type: 'answer', at: 5, text: '私密回复', modelText: '私密输出', status: 'ok', elapsedMs: 2, replace: target, view, activate: true, trace: { model: '私密模型', skill: false } },
    ],
  };
  const original = globalThis.structuredClone(session);
  const { html, count, lastStep } = await buildReport(session);
  const snapshot = await buildReport(session, true);
  assert.deepEqual(session, original);
  assert.equal(count, 4);
  assert.equal(lastStep, 5);
  assert.doesNotMatch(html, /私密/);
  assert.doesNotMatch(snapshot.html, /私密|每日订单|周一/);
  const page = await open(t, html);
  assert.deepEqual(await page.locator('#static h2').allTextContents(), ['分渠道订单（单）']);
  assert.deepEqual(await page.locator('#static tr.selected').allTextContents(), ['周三5046']);
  assert.match(await page.locator('#description').textContent(), /^图 1 .*分渠道订单/);
  await page.locator('#previous').click();
  assert.equal(await page.locator('#figure h2').textContent(), '每日订单');
  assert.equal(await page.locator('#figure .data').isVisible(), true);
  assert.deepEqual(await page.locator('#figure tr.selected').allTextContents(), ['周二112', '周三96']);
  await page.locator('#next').click();
  assert.equal(await page.locator('#figure h2').textContent(), '分渠道订单');
  assert.equal(await page.locator('#figure .plot').isVisible(), true);
  assert.deepEqual(await page.locator('#figure tr.selected').allTextContents(), ['周三5046']);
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

test('离线报告预渲染三类配图，同图更新和表格切换可逐步还原', async (t) => {
  function diagram(kind, title) {
    const nodes = [
      { id: 'a', label: 'App & Web' },
      { id: 'b', label: '订单服务' },
      { id: 'c', label: '支付服务' },
    ];
    const edges = [
      { from: 'a', to: 'b', label: '下单' },
      { from: 'b', to: 'c', label: '支付' },
    ];
    return { source: 'diagram', diagram: { title, kind, nodes, edges } };
  }
  const flow = diagram('flowchart', '下单流程');
  const architecture = diagram('architecture', '服务架构');
  const sequence = diagram('sequence', '下单 & 支付');
  const target = { figure: 2, revision: 1 };
  const ask = { type: 'ask', at: 1, text: '私密提问', skill: false };
  const trace = { model: '私密模型', skill: false, tool: { name: 'draw_diagram', arguments: '私密参数' } };
  const answer = { type: 'answer', at: 2, status: 'ok', text: '私密回答', modelText: '', elapsedMs: 20, activate: true, trace };
  const session = {
    ...orders,
    events: [ask, { ...answer, view: flow }, { ...ask, at: 3 }, { ...answer, at: 4, view: architecture }, { type: 'table', at: 5, figure: 2, open: true }, { ...ask, at: 6, view: architecture, target }, { ...answer, at: 7, view: sequence, replace: target }, { type: 'table', at: 8, figure: 2, open: true }],
  };
  const { html, scriptBytes } = await buildReport(session);
  assert.equal(scriptBytes, report.scriptBytes);
  assert.doesNotMatch(html, /私密|Expected a Mermaid/);
  const images = [...html.matchAll(/src="data:image\/svg\+xml;base64,([^"]+)"/g)];
  assert.equal(images.length, 4);
  for (const [, data] of images.slice(1)) {
    const svg = Buffer.from(data, 'base64').toString('utf8');
    assert.match(svg, /viewBox="0 0 /);
    assert.match(svg, />App &amp; Web<\/text>/);
    assert.match(svg, />支付<\/text>/);
  }

  const page = await open(t, html, { viewport: { width: 360, height: 780 } });
  const table = page.locator('#figure table');
  const title = page.locator('#figure h2');
  assert.equal(await page.locator('h1').textContent(), '图表报告');
  assert.equal(await title.textContent(), sequence.diagram.title);
  assert.equal(await table.isVisible(), true);
  assert.deepEqual(await table.locator('tbody tr').allTextContents(), ['1App & Web订单服务下单', '2订单服务支付服务支付']);
  assert.equal(await page.evaluate(() => globalThis.document.documentElement.scrollWidth), 360);
  await page.locator('#figure summary').click();
  await page.locator('#reset').click();
  assert.equal(await table.isVisible(), true);
  await page.locator('#previous').click();
  assert.equal(await table.isVisible(), false);
  await page.locator('#previous').click();
  assert.equal(await title.textContent(), architecture.diagram.title);
  assert.equal(await table.isVisible(), true);
  await page.locator('#mode').click();
  assert.deepEqual(await page.locator('#static h2').allTextContents(), ['每日订单（单）', flow.diagram.title, sequence.diagram.title]);
  await page.locator('#mode').click();
  assert.equal(await title.textContent(), architecture.diagram.title);
  await page.locator('#steps button').first().click();
  assert.equal(await page.locator('#figure canvas').first().isVisible(), true);
  await page.locator('#next').click();
  assert.equal(await title.textContent(), flow.diagram.title);
  assert.equal(await page.evaluate(() => globalThis.observedCount()), 0);

  const snapshot = await buildReport(session, true);
  assert.doesNotMatch(snapshot.html, /<script|私密|服务架构/);
  const staticPage = await open(t, snapshot.html, { javaScriptEnabled: false });
  assert.equal(await staticPage.locator('.diagram img').evaluateAll((images) => images.filter((image) => image.naturalWidth && image.naturalHeight).length), 2);
  assert.equal(await staticPage.locator('#static table').last().isVisible(), true);
});
