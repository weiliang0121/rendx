import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { capture } from '../release/packages.mjs';

function writeSummary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n\n');
}

// 不切换开发者分支，也不让基准工作区参与当前仓库的类型检查或包发现。
export function withBaseline(ref, run) {
  const sha = capture('git', ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']);
  const root = mkdtempSync(join(tmpdir(), 'rendx-baseline-'));
  try {
    const archive = join(root, 'baseline.tar');
    console.log(`构建基准 ${sha}`);
    writeSummary(`## 对照提交 \`${sha}\``);
    execFileSync('git', ['archive', '--format=tar', '--output', archive, sha]);
    execFileSync('tar', ['xf', archive, '-C', root]);
    rmSync(archive);
    const options = { cwd: root, stdio: 'inherit', env: { ...process.env, HUSKY: '0' } };
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--ignore-scripts', '--prefer-offline'], options);
    execFileSync('pnpm', ['exec', 'turbo', 'run', 'build', '--filter=./packages/*', '--output-logs=errors-only'], options);
    return run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function runCheck(name, root) {
  return spawnSync(process.execPath, [join(import.meta.dirname, name + '.mjs'), '--base', root], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
}

// 即使某一项失败，也保留其他检查的对比结果。
export function check(root, run = runCheck, output = writeSummary) {
  let status = 0;
  for (const name of ['api', 'size', 'perf']) {
    const result = run(name, root);
    const { stdout, stderr, error, signal } = result;
    const code = error || signal || ![0, 1].includes(result.status) ? 2 : result.status;
    const title = `${name} · ${['通过', '未通过', '执行错误'][code]}`;
    const message = [stderr, error?.message, signal].filter(Boolean).join('\n');
    console.log(`\n${title}\n${stdout ?? ''}`);
    if (message) console.error(message);
    output(`## ${title}\n\n${stdout ?? ''}` + (message ? '\n\n    ' + message.trim().replaceAll('\n', '\n    ') : ''));
    status = Math.max(status, code);
  }
  return status;
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { base: { type: 'string' }, ref: { type: 'string' } } });
    if ((values.base && values.ref) || values.base === '' || values.ref === '') throw new Error('Usage: pnpm quality:check [--ref <commit> | --base <builtRepoRoot>]');
    process.exitCode = values.base ? check(resolve(values.base)) : withBaseline(values.ref ?? 'HEAD', check);
  } catch (error) {
    console.error('无法准备对照版本', error.message);
    process.exitCode = 2;
  }
}
