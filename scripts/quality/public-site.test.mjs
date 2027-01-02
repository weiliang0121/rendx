import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import { checkPages } from './public-site.mjs';

function site(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'rendx-pages-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const file of files) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), '');
  }
  return dir;
}

test('只比较页面，跳过 VitePress 缓存、依赖和 JS 资源', (t) => {
  const dir = site(t, ['index.md', 'guide/plugins/index.md', '.vitepress/dist/index.html', 'node_modules/pkg/README.md', 'assets/chunk.js']);
  checkPages(dir, ['index.md', 'guide/plugins/index.md']);
});

test('导航未登记的调研仍会被搜索收录，构建前应报出路径', (t) => {
  const dir = site(t, ['index.md', 'agent/overview.md']);
  assert.throws(() => checkPages(dir, ['index.md']), /agent\/overview\.md/);
});

test('上传前同时报告残留的实验页和缺失的公开示例', (t) => {
  const dir = site(t, ['index.html', '404.html', 'playground/agent/reading.html']);
  assert.throws(() => checkPages(dir, ['index.html', '404.html', 'playground/agent/index.html']), /reading\.html.*index\.html/s);
});

test('Agent 索引与 Markdown 必须同时发布，额外的内部资料不能混入', (t) => {
  const dir = site(t, ['index.html', 'markdown/api/engine.md', 'markdown/agent/eval.md']);
  assert.throws(() => checkPages(dir, ['index.html', 'llms.txt', 'markdown/api/engine.md']), /agent\/eval\.md.*llms\.txt/s);
});
