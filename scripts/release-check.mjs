#!/usr/bin/env node
/**
 * 发布前检查：把每个公开包打成真正的 tarball，再到仓库外装一遍、引一遍。
 *
 * 测试读的是源码（alias 到 `src/main.ts`），所以「源码对、发出去的包不对」这一类问题
 * 测试一条都拦不住：`files` 漏了产物、`workspace:` 协议没换成版本号、内部依赖写成了
 * 不存在的包名、`exports` 指向一个没打进去的文件。这些只有装一遍 tarball 才看得出来。
 *
 * 做三件事：
 * 1. `pnpm pack` 每个公开包，检查包名、入口文件、依赖声明；
 * 2. 检查产物里的跨包 import 都带 scope，且都声明在 dependencies 里；
 * 3. 在仓库外安装 tarball，执行 ESM 与 CJS 入口并严格检查两种声明。
 *
 * 用法：`pnpm build && node scripts/release-check.mjs`（`pnpm release:check` 会先 build）。
 * 只读不发：不碰 registry 上的任何东西（第 3 步会从 registry 下载第三方依赖）。
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';

import { archiveName, packagePrefix as PREFIX, publicPackages, registry } from './release/packages.mjs';

const ROOT = process.cwd();
const args = process.argv.slice(2);
if (args.length !== 0 && (args.length !== 2 || args[0] !== '--artifacts' || !args[1])) {
  throw new Error('Usage: node scripts/release-check.mjs [--artifacts <directory>]');
}
const outputDirectory = args[1] && path.resolve(args[1]);

const problems = [];
const fail = (pkg, message) => problems.push(`${pkg}: ${message}`);
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const manifests = publicPackages().map(({ directory, manifest }) => ({ dir: path.join(ROOT, directory), manifest }));
const versions = new Map(manifests.map(({ manifest }) => [manifest.name, manifest.version]));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'rendx-release-check-'));
const tarballs = [];
const archives = [];

for (const { dir, manifest } of manifests) {
  const name = manifest.name;
  if (!name.startsWith(PREFIX)) fail(name, `包名不在 ${PREFIX}* 下`);
  if (manifest.publishConfig?.access !== 'public') fail(name, 'scope 包必须声明 publishConfig.access = "public"，否则 npm 按私有包处理而发布失败');

  // pnpm pack 会把 workspace: 协议换成真实版本号，和 changeset publish 走的是同一条路
  run('pnpm', ['pack', '--pack-destination', work], dir);
  const file = path.join(work, archiveName(name, manifest.version));
  if (!fs.existsSync(file)) {
    fail(name, `没有打出 tarball：${path.basename(file)}`);
    continue;
  }
  tarballs.push(file);
  archives.push({ name, version: manifest.version, file: path.basename(file), integrity: 'sha512-' + createHash('sha512').update(fs.readFileSync(file)).digest('base64') });

  const listed = new Set(
    run('tar', ['-tzf', file])
      .split('\n')
      .filter(Boolean)
      .map((entry) => entry.replace(/^package\//, '')),
  );
  for (const required of ['package.json', 'README.md', 'LICENSE', 'dist/main.js', 'dist/main.cjs', 'dist/main.d.ts', 'dist/main.d.cts']) {
    if (!listed.has(required)) fail(name, `tarball 里缺 ${required}`);
  }
  for (const entry of listed) {
    if (entry.startsWith('src/') || entry.startsWith('tests/') || entry.endsWith('.map')) fail(name, `tarball 里不该有 ${entry}`);
  }

  const packed = JSON.parse(run('tar', ['-xOzf', file, 'package/package.json']));
  const declared = { ...packed.dependencies, ...packed.peerDependencies };
  for (const [dep, range] of Object.entries(declared)) {
    if (String(range).startsWith('workspace:')) fail(name, `依赖 ${dep} 还是 ${range}，没有换成版本号`);
    if (/^rendx-/.test(dep)) fail(name, `依赖 ${dep} 没带 scope`);
    if (dep.startsWith(PREFIX)) {
      if (!versions.has(dep)) fail(name, `依赖了不存在的内部包 ${dep}`);
      else if (range !== `^${versions.get(dep)}`) fail(name, `依赖 ${dep}@${range}，与仓库里的版本 ${versions.get(dep)} 对不上`);
    }
  }

  // 产物里的每个裸 import 都必须声明过：tsup 把 rendx-* 标成 external，漏声明的话装上就 MODULE_NOT_FOUND
  for (const entry of listed) {
    if (!/^dist\/.+\.[cm]?js$/.test(entry)) continue;
    // 识别产物里的 ESM 和 CJS 依赖，避免把普通字符串当成 import。
    const code = fs.readFileSync(path.join(dir, entry), 'utf8');
    const { importedFiles } = ts.preProcessFile(code, true, true);
    const specifiers = new Set(importedFiles.map(({ fileName }) => fileName).filter((fileName) => !fileName.startsWith('.')));
    for (const specifier of specifiers) {
      const dep = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
      if (/^rendx-/.test(dep)) fail(name, `${entry} 里 import 了不带 scope 的 ${dep}`);
      else if (!(dep in declared)) fail(name, `${entry} import 了 ${dep}，但它不在 dependencies 里`);
    }
  }
}

// 仓库外的消费者：一次装上全部 tarball，ESM 与 CJS 各引一遍
if (problems.length === 0) {
  const consumer = path.join(work, 'consumer');
  fs.mkdirSync(consumer);
  fs.writeFileSync(path.join(consumer, 'package.json'), JSON.stringify({ name: 'rendx-release-consumer', private: true, type: 'module' }));
  try {
    run('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--registry=' + registry, ...tarballs], consumer);
    const names = JSON.stringify([...versions.keys()]);
    const esm = `for (const name of ${names}) { const m = await import(name); if (Object.keys(m).length === 0) throw new Error(name + ' 没有任何导出'); }`;
    const cjs = `for (const name of ${names}) { const m = require(name); if (Object.keys(m).length === 0) throw new Error(name + ' 没有任何导出'); }`;
    fs.writeFileSync(path.join(consumer, 'esm.mjs'), esm);
    fs.writeFileSync(path.join(consumer, 'cjs.cjs'), cjs);
    run('node', ['esm.mjs'], consumer);
    run('node', ['cjs.cjs'], consumer);

    // Static imports in a .cts file resolve the require condition under Node16.
    const types = [...versions.keys()].map((name, index) => 'import * as pkg' + index + ' from ' + JSON.stringify(name) + ';').join('\n');
    fs.writeFileSync(path.join(consumer, 'consumer.mts'), types);
    fs.writeFileSync(path.join(consumer, 'consumer.cts'), types);
    run(process.execPath, [path.join(ROOT, 'node_modules/typescript/bin/tsc'), '--ignoreConfig', '--noEmit', '--strict', '--module', 'node16', '--target', 'ES2022', 'consumer.mts', 'consumer.cts'], consumer);
  } catch (error) {
    fail(
      'consumer',
      `仓库外安装、导入或类型检查失败：\n${String(error.stderr || error.stdout || error.message)
        .trim()
        .split('\n')
        .slice(-12)
        .join('\n')}`,
    );
  }
}

try {
  if (problems.length === 0 && outputDirectory) {
    fs.mkdirSync(outputDirectory);
    for (const file of tarballs) fs.copyFileSync(file, path.join(outputDirectory, path.basename(file)));
    fs.writeFileSync(path.join(outputDirectory, 'verified.json'), JSON.stringify(archives, null, 2) + '\n');
  }
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`发布前检查没过（${problems.length} 处）：\n`);
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`发布前检查通过：${manifests.length} 个包的 tarball 入口齐全、依赖带 scope 且版本对得上，仓库外 ESM / CJS 均通过导入与严格类型检查。`);
