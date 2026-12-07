#!/usr/bin/env node
/**
 * 按包汇总覆盖率，从最薄弱的包开始排。
 *
 * 为什么需要它：`vitest run --coverage` 的汇总是一个数（本项目 84% 行覆盖）。
 * 一个总数看不出「哪一块没人测」——engine 的用例覆盖得再好，也补不上 shape 里
 * 那些只被间接走到的分支。按包拆开之后，表的第一行就是最该动手的地方。
 *
 * 数据来源是 v8 输出的 `coverage/coverage-summary.json`（vitest 的 json-summary reporter），
 * 所以它统计的就是刚跑完那一轮的结果，不会另算一遍。
 *
 * 用法：
 *   pnpm test:coverage && node scripts/coverage-by-package.mjs
 *   node scripts/coverage-by-package.mjs --min 60     # 任一行覆盖率低于 60 就退出码 1
 *   node scripts/coverage-by-package.mjs --json       # 机器可读
 *
 * 注意：`--min` 是拿**行覆盖率**比的，其余三列只做展示。分支覆盖率天然低于行覆盖率
 * （可选参数、早退、短路求值都会长出分支），拿它当一个硬门槛会让门槛变成噪音。
 */
import fs from 'node:fs';
import path from 'node:path';

const SUMMARY = path.join(process.cwd(), 'coverage', 'coverage-summary.json');
const METRICS = ['lines', 'statements', 'functions', 'branches'];

const args = process.argv.slice(2);
const minIndex = args.indexOf('--min');
const min = minIndex >= 0 ? Number(args[minIndex + 1]) : null;
const asJson = args.includes('--json');

if (min !== null && !Number.isFinite(min)) {
  console.error('--min 需要一个数字，例如 --min 60');
  process.exit(2);
}

if (!fs.existsSync(SUMMARY)) {
  console.error(`没有找到 ${path.relative(process.cwd(), SUMMARY)}`);
  console.error('先跑一遍带覆盖率的结果：pnpm test:coverage');
  process.exit(2);
}

const summary = JSON.parse(fs.readFileSync(SUMMARY, 'utf8'));

/** 从绝对路径里取出包名：/…/packages/<pkg>/src/… → <pkg>；不在 packages 下的归到 (other) */
const packageOf = file => {
  const normalized = file.replace(/\\/g, '/');
  const match = /\/packages\/([^/]+)\/src\//.exec(normalized);
  return match ? match[1] : '(other)';
};

/** 累加器：覆盖率不能用百分比取平均，必须把 covered/total 各自加完再相除 */
const blank = () => ({
  files: 0,
  lines: {covered: 0, total: 0},
  statements: {covered: 0, total: 0},
  functions: {covered: 0, total: 0},
  branches: {covered: 0, total: 0},
});

const buckets = new Map();
for (const [file, metrics] of Object.entries(summary)) {
  if (file === 'total') continue;
  const name = packageOf(file);
  const acc = buckets.get(name) ?? blank();
  acc.files += 1;
  for (const metric of METRICS) {
    acc[metric].covered += metrics[metric].covered;
    acc[metric].total += metrics[metric].total;
  }
  buckets.set(name, acc);
}

const pct = ({covered, total}) => (total === 0 ? 100 : (covered / total) * 100);

const rows = [...buckets.entries()]
  .map(([name, acc]) => ({
    package: name,
    files: acc.files,
    lines: pct(acc.lines),
    statements: pct(acc.statements),
    functions: pct(acc.functions),
    branches: pct(acc.branches),
    lineCovered: acc.lines.covered,
    lineTotal: acc.lines.total,
  }))
  // 最薄弱的排最前：表格的第一行应该是接下来要动的地方
  .sort((a, b) => a.lines - b.lines || a.package.localeCompare(b.package));

const total = summary.total;
const overall = {
  package: 'ALL',
  files: rows.reduce((sum, row) => sum + row.files, 0),
  lines: total.lines.pct,
  statements: total.statements.pct,
  functions: total.functions.pct,
  branches: total.branches.pct,
};

if (asJson) {
  console.log(JSON.stringify({packages: rows, overall}, null, 2));
} else {
  const width = Math.max(7, ...rows.map(row => row.package.length));
  const header = ['package'.padEnd(width), 'files'.padStart(5), 'lines'.padStart(7), 'stmt'.padStart(7), 'func'.padStart(7), 'branch'.padStart(7)].join('  ');
  console.log(header);
  console.log('-'.repeat(header.length));
  for (const row of rows) {
    console.log(
      [
        row.package.padEnd(width),
        String(row.files).padStart(5),
        `${row.lines.toFixed(1)}%`.padStart(7),
        `${row.statements.toFixed(1)}%`.padStart(7),
        `${row.functions.toFixed(1)}%`.padStart(7),
        `${row.branches.toFixed(1)}%`.padStart(7),
      ].join('  '),
    );
  }
  console.log('-'.repeat(header.length));
  console.log(
    [
      'ALL'.padEnd(width),
      String(overall.files).padStart(5),
      `${overall.lines.toFixed(1)}%`.padStart(7),
      `${overall.statements.toFixed(1)}%`.padStart(7),
      `${overall.functions.toFixed(1)}%`.padStart(7),
      `${overall.branches.toFixed(1)}%`.padStart(7),
    ].join('  '),
  );
}

if (min !== null) {
  const below = rows.filter(row => row.lines < min);
  if (below.length > 0) {
    const names = below.map(row => `${row.package} ${row.lines.toFixed(1)}%`).join('、');
    console.error(`\n${below.length} 个包的行覆盖率低于 ${min}%：${names}`);
    process.exit(1);
  }
  console.log(`\n所有包的行覆盖率都不低于 ${min}%`);
}
