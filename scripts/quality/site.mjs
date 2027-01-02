import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

import { chromium } from 'playwright';

import { checkSiteBuild } from './public-site.mjs';

// 每页从空缓存开始。独立预算覆盖目录、运行示例、Agent 和文档，不因共享分块而互相抵消。
const playground = [
  ['基础目录', 'basic/', '.card', 18500],
  ['图表目录', 'chart/', '.card', 20500],
  ['基础图形', 'basic/example.html?id=basic-shapes', '#status[data-state=ok]', 61000],
  ['柱状图', 'chart/example.html?id=bar', '#status[data-state=ok]', 142000],
  ['自由绘图', 'agent/', '#model[data-ready]', 160000],
  ['读表分析', 'agent/?mode=analysis', '#chart svg', 170000],
];
const motion = '.studio-stage[data-ready=true] .particle-scene canvas';
const docs = [
  ['文档首页', '', motion, 145000],
  ['任务指南', 'guide/why-rendx.html', '.task-index .vp-doc h1', 102000],
  ['快速开始', 'guide/getting-started.html', '.vp-doc h1', 102000],
  ['Mermaid 配图', 'guide/mermaid.html', '.rendx-diagram svg', 290000],
];

const origin = 'http://localhost';

export function siteFile(root, base, url) {
  const { origin: host, pathname } = new URL(url);
  if (host !== origin || !pathname.startsWith(base)) return;
  const relative = decodeURIComponent(pathname.slice(base.length));
  const file = resolve(root, relative, pathname.endsWith('/') ? 'index.html' : '');
  if (file.startsWith(root + sep) && statSync(file, { throwIfNoEntry: false })?.isFile()) return file;
}

export function measureAssets(requests, limit) {
  const assets = [...new Set(requests)].filter((file) => /\.(?:m?js|css)$/.test(file));
  if (!assets.some((file) => /\.m?js$/.test(file))) throw new Error('未加载页面脚本');
  let raw = 0;
  let gzip = 0;
  for (const file of assets) {
    const bytes = readFileSync(file);
    if (!bytes.length) throw new Error(`空文件 ${file}`);
    raw += bytes.length;
    gzip += gzipSync(bytes, { level: 9 }).length;
  }
  return { count: assets.length, raw, gzip, pass: gzip <= limit };
}

async function mockClipboard(page) {
  // 只在当前测试页面记录内容，不读写运行检查的机器上的剪贴板。
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: (text) => (window.task = text) } }));
}

async function checkGuide(page) {
  await mockClipboard(page);
  const base = new URL('../', page.url());
  const tasks = page.locator('.task-index .vp-doc ul').first().locator('a');
  assert.equal(await tasks.count(), 6);
  await tasks.filter({ hasText: '让 Agent 绘图' }).click();
  const draft = page.getByRole('textbox', { name: '编辑绘图任务' });
  await draft.fill('比较两周的销量。');
  await page.locator('.task-choices button').nth(1).click();
  assert.match(await draft.inputValue(), /Mermaid/);
  await page.locator('.task-choices button').first().click();
  await page.locator('.agent-task .doc-copy').click();
  await page.waitForFunction(() => window.task?.includes('比较两周的销量。'));
  assert.ok((await page.evaluate(() => window.task)).includes(new URL('markdown/chart/getting-started.md', base).href));

  await page.locator('.doc-bar .doc-copy').click();
  await page.waitForFunction(() => window.task?.startsWith('# 把任务交给 Agent'));
  const full = await page.evaluate(() => window.task);
  assert.match(full, /## 在产品里接收模型输出/);
  assert.doesNotMatch(full, /<ClientOnly>|<script setup>/);
  await page.locator('.vp-doc h2 .doc-copy').first().click();
  await page.waitForFunction((before) => window.task !== before, full);
  const section = await page.evaluate(() => window.task);
  assert.match(section, /## 核对生成的结果/);
  assert.doesNotMatch(section, /## 在产品里接收模型输出/);

  for (const slug of ['chart/agent-harness', 'chart/streaming', 'packages/runtime']) {
    await page.locator('.pager-link.next').click();
    await page.locator(`.agent-page[href$="/${slug}.md"]`).waitFor();
    assert.equal(await page.locator('head link[rel="alternate"]').getAttribute('href'), new URL(`markdown/${slug}.md`, base).pathname);
    assert.equal(await page.locator('.doc-chapter').innerText(), 'Agent');
  }
  assert.equal(await page.locator('.pager-link.next').count(), 0);

  await page.goto(new URL('reference.html', base).href);
  const filter = page.getByRole('textbox', { name: '筛选 API' });
  const results = page.locator('.api-index .vp-doc li:visible');
  const all = await results.count();
  for (const word of ['拖拽', 'onFrame', '@weiliang0121/rendx-curve']) {
    await filter.fill(word);
    const count = await results.count();
    assert.ok(count && count < all, word);
  }
  await filter.press('Escape');
  assert.equal(await results.count(), all);
}

async function checkHome(page, width) {
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  const follow = async () => {
    await page.locator('.follow').click();
    await page.locator('.studio-panel[data-turn="1"] .studio-stage[data-ready=true]').waitFor();
  };
  const payload = page.locator('#call-data pre code');
  await click('暂停动画');
  await follow();
  await click('查看调用参数');
  assert.equal(JSON.parse(await payload.innerText()).shape, 'torus');
  await page.keyboard.press('Escape');
  await click('播放动画');

  await click('数据图表');
  await page.locator('.order-chart canvas').first().waitFor({ state: 'attached' });
  await follow();
  assert.match(await page.locator('.studio-chat .answer').innerText(), /26\.2%/);
  await click('查看调用参数');
  assert.equal(JSON.parse(await payload.innerText()).children.length, 2);
  await click('返回画面');

  await click('Mermaid');
  const diagram = page.locator('.order-flow svg');
  await diagram.waitFor();
  assert.doesNotMatch(await diagram.textContent(), /释放库存/);
  await follow();
  assert.match(await diagram.textContent(), /释放库存/);
  await click('查看调用参数');
  const code = await payload.innerText();
  assert.ok(code.startsWith(width === 390 ? 'flowchart TD' : 'flowchart LR'));
  await mockClipboard(page);
  await click('复制给 Agent');
  const task = await page.evaluate(() => window.task);
  for (const part of [code, '提交订单', '支付失败', new URL('llms.txt', page.url()).href, new URL('markdown/guide/mermaid.md', page.url()).href]) assert.ok(task.includes(part), '交接内容缺少 ' + part);
  await click('重新演示');
  await page.locator('.studio-panel[data-turn="0"] .order-flow svg').waitFor();
  assert.doesNotMatch(await diagram.textContent(), /释放库存/);
}

// 首屏统计到此为止，后续交互单独检查拆出的编辑器、配图与搜索能否加载。
async function checkInteraction(page, path, width) {
  if (path.includes('example.html')) {
    await page.locator('#canvas-container canvas').first().waitFor({ state: 'attached' });
    if (width === 390) await page.locator('#btn-edit').click();
    else await page.locator('#example-source').focus();
    await page.locator('#editor-pane .monaco-editor .view-line').first().waitFor();
  } else if (path === 'guide/why-rendx.html') {
    await checkGuide(page);
  } else if (path === '') {
    await checkHome(page, width);
    await page.locator('.studio-links a[href*="mermaid"]').click();
    await page.locator('.rendx-diagram svg').first().waitFor({ state: 'attached' });
    const markdown = await page.locator('.agent-page').getAttribute('href');
    assert.equal(new URL(markdown, page.url()).href, new URL('../markdown/guide/mermaid.md', page.url()).href);
    const alternate = page.locator('head link[rel="alternate"]');
    assert.equal(await alternate.getAttribute('href'), markdown);
    // 在目录的滚动回调执行前离开当前页，覆盖 VitePress 1.6.4 卸载后访问标记的回归。
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.goBack();
    await page.locator(motion).first().waitFor();
    assert.equal(await alternate.getAttribute('href'), new URL('llms.txt', page.url()).pathname);
    await page.keyboard.press('/');
    await page.locator('#localsearch-input').fill('保存或复用');
    const result = page.locator('.result[href*="guide/mermaid"]').first();
    assert.ok(decodeURIComponent(await result.getAttribute('href')).endsWith('#保存或复用'));
  }
}

async function visit(browser, root, base, [name, path, ready, limit], width) {
  const context = await browser.newContext({ viewport: { width, height: 840 }, serviceWorkers: 'block' });
  const errors = new Set();
  const files = new Set();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => errors.add(error.message));
    // 用生产文件直接响应请求，包含模块预载与 Worker。静态站不应访问模型服务。
    await context.route('**/*', (route) => {
      const url = route.request().url();
      const file = siteFile(root, base, url);
      if (!file) {
        errors.add(`无法从构建产物加载 ${url}`);
        return route.abort();
      }
      files.add(file);
      return route.fulfill({ path: file });
    });
    await page.goto(origin + base + path);
    await page.locator(ready).first().waitFor({ state: 'attached', timeout: 10000 });
    await page.waitForLoadState('networkidle', { timeout: 10000 });
    const result = measureAssets(files, limit);
    if (path === '') assert.ok(![...files].some((file) => /(?:OrderChart|OrderFlow)\./.test(file)), '首页提前加载了其他场景');
    if (!errors.size) await checkInteraction(page, path, width);
    if (errors.size) throw new Error('站点运行失败');
    return { name, width, limit, ...result };
  } catch (error) {
    throw new Error([`${name}（${width}px）`, ...errors, error.message].join('\n'), { cause: error });
  } finally {
    await context.close();
  }
}

async function checkSite() {
  checkSiteBuild();
  const browser = await chromium.launch();
  const rows = [];
  try {
    for (const [dir, pages] of [
      ['playground/dist', playground],
      ['docs/.vitepress/dist', docs],
    ]) {
      const root = resolve(dir);
      // Playground 本地构建使用 /，部署构建使用 /rendx/playground/。
      const base = readFileSync(resolve(root, 'index.html'), 'utf8').match(/src="(\/(?:[^"/]+\/)*)assets\//)?.[1];
      if (!base) throw new Error(`无法识别 ${dir} 的资源前缀`);
      for (const page of pages) {
        const widths = page[1] === '' || page[1] === 'guide/why-rendx.html' || page[1].includes('example.html') ? [1440, 390] : [1440];
        for (const width of widths) rows.push(await visit(browser, root, base, page, width));
      }
    }
  } finally {
    await browser.close();
  }

  const report = ['### 首屏 JS 与 CSS 体积（字节）', '', '| 页面 | 宽度 | 文件数 | 原始 | gzip | gzip 上限 | 结果 |', '| --- | ---: | ---: | ---: | ---: | ---: | --- |', ...rows.map(({ name, width, count, raw, gzip, limit, pass }) => `| ${name} | ${width} | ${count} | ${raw} | ${gzip} | ${limit} | ${pass ? '通过' : '超限'} |`), ''].join('\n');
  console.log(report);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, report);
  if (rows.some((row) => !row.pass)) process.exitCode = 1;
}

if (import.meta.main) await checkSite();
