import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';

import { measureAssets, siteFile } from './site.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'rendx-site-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = ['index.html', 'main.js', 'ts.worker.js', 'style.css', 'font.woff2', 'main.js.map'];
  for (const file of files) writeFileSync(join(root, file), file);
  return root;
}

test('按文件去重，计入预载和 Worker，gzip 恰好等于上限时通过', (t) => {
  const root = fixture(t);
  const paths = ['index.html', 'main.js', 'main.js', 'ts.worker.js', 'style.css', 'font.woff2', 'main.js.map'].map((name) => join(root, name));
  const included = ['main.js', 'ts.worker.js', 'style.css'];
  const gzip = included.reduce((sum, name) => sum + gzipSync(name, { level: 9 }).length, 0);
  assert.deepEqual(measureAssets(paths, gzip), { count: 3, raw: included.join('').length, gzip, pass: true });
  assert.equal(measureAssets(paths, gzip - 1).pass, false);
});

test('空脚本或未加载脚本时不能以零字节通过', (t) => {
  const root = fixture(t);
  assert.throws(() => measureAssets([join(root, 'style.css')], 1000), /未加载页面脚本/);
  const path = join(root, 'main.js');
  writeFileSync(path, '');
  assert.throws(() => measureAssets([path], 1000), /空文件/);
});

test('本地和部署路径均只返回站内的构建文件', (t) => {
  const root = fixture(t);
  for (const base of ['/', '/rendx/', '/rendx/playground/']) {
    const url = 'http://localhost' + base;
    assert.equal(siteFile(root, base, url + '?mode=analysis'), join(root, 'index.html'));
    assert.equal(siteFile(root, base, url + 'main.js?v=2'), join(root, 'main.js'));
    assert.equal(siteFile(root, base, url + 'not-found.js'), undefined);
    assert.equal(siteFile(root, base, url + '..%2Fmain.js'), undefined);
    assert.equal(siteFile(root, base, 'https://example.org' + base + 'main.js'), undefined);
  }
  assert.equal(siteFile(root, '/rendx/', 'http://localhost/main.js'), undefined);
});
