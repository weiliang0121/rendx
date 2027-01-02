import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { changedFields, offlineSummary } from './quality/agent.mjs';

const baseline = new URL('../bench/agent-visualization/baselines/offline-v1.json', import.meta.url);
const { values } = parseArgs({ options: { 'update-baseline': { type: 'boolean' } } });
const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const suites = {};
// 直接用 Node 加载评测入口，覆盖 Vitest 源码别名无法检查的 dist 依赖。
// 浏览器复核需要开发服务。其余入口不加 --live，使用各自的离线数据。
for (const [name, command] of Object.entries(scripts)) {
  if (!name.startsWith('eval:') || name === 'eval:browser') continue;
  const entry = /^node (bench\/agent-visualization\/[\w-]+\.ts)$/.exec(command)?.[1];
  if (!entry) throw new Error(`请核对 ${name} 的离线运行方式`);
  const result = spawnSync(process.execPath, [entry], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  const key = name.slice('eval:'.length);
  try {
    if (result.status !== 0) throw new Error(`退出码 ${result.signal ?? result.status}，请单独运行 pnpm ${name} 核对失败项`);
    const summary = offlineSummary(key, JSON.parse(result.stdout));
    suites[key] = summary;
    console.log(name, '通过', summary.passed ? `${summary.passed} 轮` : summary.presentations ? `${summary.presentations} 种呈现` : `${summary.comparisons} 次布局对照`);
  } catch (error) {
    console.error(name, error instanceof SyntaxError ? '未输出有效的 JSON 报告' : error.message);
    process.exitCode = 1;
  }
}

// 必须整批成功才允许显式更新，普通检查与 CI 永远只读。
if (!process.exitCode && !Object.keys(suites).length) throw new Error('没有发现离线评测入口。');
if (!process.exitCode) {
  const current = { schema: 1, suites };
  const expected = JSON.parse(readFileSync(baseline, 'utf8'));
  const changes = changedFields(expected, current);
  if (changes.length) {
    console.log('离线基线变化', changes.join('、'));
    if (values['update-baseline']) {
      writeFileSync(baseline, JSON.stringify(current, null, 2) + '\n');
      console.log('已更新 offline-v1.json，请核对差异。');
    } else {
      console.error('请核对题集、执行器和结果。确认变化符合预期后再运行 pnpm agent:check --update-baseline。');
      process.exitCode = 1;
    }
  }
}
