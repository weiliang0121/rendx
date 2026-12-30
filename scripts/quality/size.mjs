import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';

import { publicPackages } from '../release/packages.mjs';

const FORMATS = ['esm', 'cjs'];

// 每个文件独立压缩，包含拆出的 chunk，排除 sourcemap 与外部依赖。
export function measure(root) {
  const sizes = new Map();
  for (const { directory, manifest } of publicPackages(root)) {
    const { name } = manifest;
    if (!/^@[\w-]+\/[\w-]+$/.test(name) || sizes.has(name)) throw new Error(`发布包名称无效或重复 ${name}`);
    const dist = join(root, directory, 'dist');
    const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((file) => file.isFile());
    const size = { esm: 0, cjs: 0, declarations: 0, esmGzip: 0, cjsGzip: 0 };
    for (const field of ['module', 'main', 'types']) {
      const entry = join(root, directory, manifest[field]);
      if (!files.some((file) => join(file.parentPath, file.name) === entry)) throw new Error(`${name} 缺少入口 ${manifest[field]}`);
    }
    for (const file of files) {
      const format = file.name.endsWith('.cjs') ? 'cjs' : /\.m?js$/.test(file.name) ? 'esm' : /\.d\.[cm]?ts$/.test(file.name) ? 'declarations' : null;
      if (!format) continue;
      const bytes = readFileSync(join(file.parentPath, file.name));
      if (!bytes.length) throw new Error(`${name} 产物为空 ${file.name}`);
      size[format] += bytes.length;
      if (format !== 'declarations') size[format + 'Gzip'] += gzipSync(bytes, { level: 9 }).length;
    }
    if (!size.esm || !size.cjs || !size.declarations) throw new Error(`${name} 缺少 JS 或声明文件`);
    sizes.set(name, size);
  }
  if (!sizes.size) throw new Error('没有可测量的公开包');
  return sizes;
}

export function suggest(sizes) {
  // 建议值供审阅。CI 只读取已签入的字节上限。
  return Object.fromEntries(
    Array.from(sizes, ([name, size]) => [
      name,
      Object.fromEntries(
        FORMATS.map((format) => {
          const bytes = size[format + 'Gzip'];
          return [format, Math.ceil((bytes + Math.max(512, bytes * 0.1)) / 256) * 256];
        }),
      ),
    ]),
  );
}

export function compare(base, current, budgets) {
  const failures = [];
  const rows = ['### 产物体积（字节，括号内为增量）', '', '| 包 | ESM | CJS | 声明 | ESM gzip / 上限 | CJS gzip / 上限 |', '| --- | ---: | ---: | ---: | ---: | ---: |'];
  for (const [name, size] of current) {
    const before = base.get(name);
    const cell = (key) => {
      if (!before) return `${size[key]} (新增)`;
      const delta = size[key] - before[key];
      return delta ? `${size[key]} (${delta > 0 ? '+' : ''}${delta})` : String(size[key]);
    };
    const limits = FORMATS.map((format) => {
      const limit = budgets[name]?.[format];
      const key = format + 'Gzip';
      if (!Number.isSafeInteger(limit) || limit <= 0) {
        failures.push(`${name} 缺少有效的 ${format} gzip 上限`);
        return cell(key) + ' / —';
      }
      if (size[key] > limit) failures.push(`${name} ${format} gzip 超限 ${size[key] - limit} B`);
      return `${cell(key)} / ${limit}`;
    });
    rows.push(`| ${name} | ${cell('esm')} | ${cell('cjs')} | ${cell('declarations')} | ${limits.join(' | ')} |`);
  }
  for (const name of base.keys()) {
    if (!current.has(name)) rows.push(`| ${name} | 已移除 | — | — | — | — |`);
  }
  for (const name of Object.keys(budgets)) {
    if (!current.has(name)) failures.push(`多余的预算项 ${name}`);
  }
  return { report: rows.join('\n'), failures };
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { base: { type: 'string' }, current: { type: 'string', default: process.cwd() }, suggest: { type: 'boolean' } } });
    if (values.suggest) {
      console.log(JSON.stringify(suggest(measure(values.current)), null, 2));
    } else {
      if (!values.base) throw new Error('Usage: node scripts/quality/size.mjs --base <repoRoot> [--current <repoRoot>]');
      const budgets = JSON.parse(readFileSync(new URL('./size-budgets.json', import.meta.url), 'utf8'));
      const { report, failures } = compare(measure(values.base), measure(values.current), budgets);
      console.log(report);
      if (failures.length) {
        console.error(failures.join('\n'));
        process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
