import { appendFileSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

import { chromium } from 'playwright';

// 每页从空缓存开始。独立预算覆盖目录、运行示例、Agent 和文档，不因共享分块而互相抵消。
const playground = [
  ['基础目录', 'basic/', '.card', 18500],
  ['图表目录', 'chart/', '.card', 20500],
  ['基础图形', 'basic/example.html?id=basic-shapes', '#status[data-state=ok]', 61000],
  ['柱状图', 'chart/example.html?id=bar', '#status[data-state=ok]', 142000],
  ['自由绘图', 'agent/', '#model[data-ready]', 160000],
  ['读表分析', 'agent/?mode=analysis', '#chart svg', 170000],
];
const docs = [
  ['文档首页', '', '.home-scene canvas.is-ready', 103000],
  ['本地开发', 'guide/development.html', '.vp-doc h1', 102000],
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

// 首屏统计到此为止，后续交互单独检查拆出的编辑器、配图与搜索能否加载。
async function checkInteraction(page, path, width) {
  if (path.includes('example.html')) {
    await page.locator('#canvas-container canvas').first().waitFor({ state: 'attached' });
    if (width === 390) await page.locator('#btn-edit').click();
    else await page.locator('#example-source').focus();
    await page.locator('#editor-pane .monaco-editor .view-line').first().waitFor();
  } else if (path === '') {
    await page.locator('.home-learning a[href*="mermaid"]').click();
    await page.locator('.rendx-diagram svg').first().waitFor({ state: 'attached' });
    // 在目录的滚动回调执行前离开当前页，覆盖 VitePress 1.6.4 卸载后访问标记的回归。
    await page.evaluate(() => window.scrollTo(0, 200));
    await page.goBack();
    await page.locator('.home-scene canvas.is-ready').waitFor();
    await page.keyboard.press('/');
    await page.locator('#localsearch-input').fill('Mermaid');
    await page.locator('.result[href*="guide/mermaid"]').first().waitFor();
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
        const widths = page[1].includes('example.html') ? [1440, 390] : [1440];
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
