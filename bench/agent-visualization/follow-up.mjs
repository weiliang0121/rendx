// 从仓库根目录执行 node bench/agent-visualization/follow-up.mjs，需已安装 Playwright 三个浏览器。
import assert from 'node:assert/strict';
import console from 'node:console';
import process from 'node:process';
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { workspaceAliases } from '../../scripts/vite-aliases.ts';

const { outputFiles } = await build({
  entryPoints: ['bench/agent-visualization/scenario.js'],
  alias: workspaceAliases(process.cwd()),
  bundle: true,
  write: false,
  target: 'es2022',
});

function verify({ changes, status, errors, before, invalid, after, rebuilt, reorderedX }) {
  const dates = ['2026-12-09', '2026-12-10', '2026-12-11'];
  const totals = [96, 135, 111];
  assert.deepEqual(status, ['done', 'done']);
  assert.deepEqual(changes, [
    ['create', 2],
    ['patch', 5],
    ['patch', 7],
    ['done', 7],
    ['patch', 6],
    ['done', 6],
  ]);
  assert.deepEqual(before, { dates, keys: dates, totals });
  assert.deepEqual(
    errors.map(({ line, path }) => [line, path]),
    [[1, 'patch.channels.y']],
  );
  assert.deepEqual(invalid, { sameCurrent: true, selection: before, hit: [dates[0]], changedPixels: 0 });
  const keys = dates.flatMap((date) => [date + '|app', date + '|web']);
  assert.deepEqual(after.selection, { dates, keys, totals });
  assert.deepEqual(reorderedX, after.selection);
  assert.deepEqual(after.series, { app: [50, 70, 90], web: [46, 65, 21] });
  assert.deepEqual(after.hit, keys.slice(0, 2));
  assert.deepEqual(rebuilt, { sameSelection: true, changedPixels: 0 });
}

for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 980, height: 768 }, deviceScaleFactor: 1 });
    await page.addScriptTag({ content: outputFiles[0].text });
    for (const renderer of ['canvas', 'svg']) {
      console.log(engine.name(), browser.version(), renderer);
      const result = await page.evaluate((backend) => globalThis.followUp(backend), renderer);
      console.log(JSON.stringify(result));
      verify(result);
    }
  } finally {
    await browser.close();
  }
}
console.log('三种浏览器 × 两种后端均通过。observations 仅记录反例，不参与断言。');
