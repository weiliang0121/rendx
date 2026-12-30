import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';

import { compare, measure, suggest } from './size.mjs';

const name = '@rendx/test';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'rendx-size-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pkg = join(root, 'packages', 'test');
  const dist = join(pkg, 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name, module: './dist/main.js', main: 'dist/main.cjs', types: 'dist/main.d.ts' }));
  for (const file of ['main.js', 'main.cjs', 'main.d.ts', 'main.d.cts', 'main.js.map']) writeFileSync(join(dist, file), '测试');
  return { root, dist };
}

test('按字节统计两种模块、独立分块和声明，忽略源码映射', (t) => {
  const { root, dist } = fixture(t);
  const base = measure(root);
  mkdirSync(join(dist, 'chunks'));
  writeFileSync(join(dist, 'chunks/lazy.js'), '测试');
  const next = measure(root);
  const gzip = gzipSync('测试', { level: 9 }).length;
  assert.deepEqual(next.get(name), { esm: 12, cjs: 6, declarations: 12, esmGzip: 2 * gzip, cjsGzip: gzip });
  const result = compare(base, next, suggest(next));
  assert.match(result.report, /12 \(\+6\)/);
  assert.deepEqual(result.failures, []);
});

test('两种 gzip 上限均含边界，各自超出一个字节就失败', (t) => {
  const { root } = fixture(t);
  const sizes = measure(root);
  const { esmGzip, cjsGzip } = sizes.get(name);
  const exact = { [name]: { esm: esmGzip, cjs: cjsGzip } };
  assert.deepEqual(compare(sizes, sizes, exact).failures, []);
  assert.equal(compare(sizes, sizes, { [name]: { esm: esmGzip - 1, cjs: cjsGzip - 1 } }).failures.length, 2);
});

test('列出新增和移除的包，缺失、无效和过期预算均失败', (t) => {
  const { root } = fixture(t);
  const sizes = measure(root);
  const result = compare(new Map(), sizes, { [name]: { cjs: -1 } });
  assert.match(result.report, /新增/);
  assert.equal(result.failures.length, 2);
  const removed = compare(sizes, new Map(), suggest(sizes));
  assert.match(removed.report, /已移除/);
  assert.equal(removed.failures.length, 1);
});

test('空入口、丢失的入口与缺少公开包不能降为零字节', (t) => {
  const { root, dist } = fixture(t);
  writeFileSync(join(dist, 'main.js'), '');
  assert.throws(() => measure(root), /产物为空/);
  unlinkSync(join(dist, 'main.js'));
  assert.throws(() => measure(root), /缺少入口/);
  writeFileSync(join(dist, '../package.json'), JSON.stringify({ name, private: true }));
  assert.throws(() => measure(root), /没有可测量/);
});
