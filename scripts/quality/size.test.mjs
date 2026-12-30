import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';

import { compare, compareImports, measure, measureImports, suggest } from './size.mjs';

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

test('按需导入从实际 ESM 入口追踪相对分块，排除未用代码和外部依赖', (t) => {
  const { dist } = fixture(t);
  const entry = join(dist, 'main.js');
  writeFileSync(entry, "export { small, big } from './chunk.js'");
  writeFileSync(join(dist, 'chunk.js'), "import { use } from '@rendx/external'; export const small = () => use(1); export const big = () => use(" + JSON.stringify(Array.from({ length: 800 }, (_, i) => i)) + ')');
  const sizes = measureImports(entry, ['small', 'big', 'missing']);
  assert.ok(sizes.get('small') > 0 && sizes.get('small') < 160);
  assert.ok(sizes.get('big') > 1000);
  assert.ok(!sizes.has('missing'));
});

test('组合导入计入实际依赖并剔除对照版本中不存在的组合', (t) => {
  const { dist } = fixture(t);
  const entry = join(dist, 'main.js');
  const dependency = join(dist, '../node_modules/shared');
  mkdirSync(dependency, { recursive: true });
  writeFileSync(join(dependency, 'index.js'), 'export const data = ' + JSON.stringify(Array.from({ length: 800 }, (_, i) => i)));
  writeFileSync(entry, "import {data} from 'shared'; export const a = i => data[i]; export const b = i => data[i+1]");
  const sizes = measureImports(entry, ['a', 'a, b', 'a, missing'], 'bundle');
  assert.ok(sizes.get('a') > 1000);
  assert.ok(sizes.get('a, b') > sizes.get('a') && sizes.get('a, b') < 2 * sizes.get('a'));
  assert.ok(!sizes.has('a, missing'));
});

test('新增导出可缺少对照，当前缺失或超限会失败，恰好等于上限可通过', () => {
  const current = new Map([
    ['small', 40],
    ['large', 101],
  ]);
  const { failures, report } = compareImports(new Map(), current, { small: 40, large: 100, removed: 60 });
  assert.match(report, /small \| — \| 40 \| 40/);
  assert.deepEqual(failures, ['图表导出 large gzip 超限 1 B', '缺少图表导出 removed']);
});
