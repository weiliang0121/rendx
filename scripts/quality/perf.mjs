import { execFileSync } from 'node:child_process';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const SCENARIOS = {
  queue: '10k 矩形 · 重建队列并排序',
  pick: '10k 矩形 · 拾取中段节点',
  band: 'band.map × 10k 类别',
};
const PAIRS = 7;
const LIMIT = 1.3;

function measure(cwd) {
  const script = resolve(import.meta.dirname, 'perf-sample.mjs');
  return JSON.parse(execFileSync(process.execPath, [script], { cwd, encoding: 'utf8', stdio: 'pipe', timeout: 60000 }));
}

function median(values) {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
}

function round(sample, reverse) {
  const results = { base: [], current: [] };
  for (let pair = 0; pair < PAIRS; pair++) {
    // 每对交换先后次序。复测也交换起始侧，减少持续升温、后台负载等影响。
    const order = pair % 2 === Number(reverse) ? ['base', 'current'] : ['current', 'base'];
    for (const side of order) {
      const row = sample(side);
      for (const key of Object.keys(SCENARIOS)) {
        if (!Number.isFinite(row?.[key]) || row[key] <= 0) throw new Error(`${side} 样本 ${pair + 1} 缺少有效的 ${key} 耗时`);
      }
      results[side].push(row);
    }
  }
  return Object.entries(SCENARIOS).map(([key, name]) => {
    const base = results.base.map((row) => row[key]);
    const current = results.current.map((row) => row[key]);
    const ratios = current.map((value, i) => value / base[i]);
    const ratio = median(ratios);
    const mad = median(ratios.map((value) => Math.abs(value - ratio)));
    const over = ratios.filter((value) => value > LIMIT).length;
    return { name, base: median(base), current: median(current), ratio, mad, over };
  });
}

export function compare(sample) {
  const first = round(sample, false);
  const repeat = first.some((row) => row.ratio > LIMIT) ? round(sample, true) : [];
  // 同一场景两轮都至少 6/7 对超过阈值才阻断。
  const regressions = first.filter((row, i) => row.over >= PAIRS - 1 && repeat[i]?.over >= PAIRS - 1);
  return { first, repeat, regressions };
}

function report({ first, repeat, regressions }) {
  console.log(`### Node 性能对比 · ${process.version} · ${process.platform}/${process.arch} · ${cpus()[0]?.model}`);
  console.log(`\n耗时和配对变化取中位数，MAD 为配对变化的中位绝对偏差。同一场景两轮各至少 ${PAIRS - 1}/${PAIRS} 对超过 +${Math.round((LIMIT - 1) * 100)}% 才阻断。\n`);
  console.log('| 轮次 | 场景 | 基准 ms | 当前 ms | 配对变化 | MAD（百分点） | 超限对数 |');
  console.log('| --- | --- | ---: | ---: | ---: | ---: | ---: |');
  for (const [index, rows] of [first, repeat].entries()) {
    for (const { name, base, current, ratio, mad, over } of rows) {
      console.log(`| ${index + 1} | ${name} | ${base.toFixed(4)} | ${current.toFixed(4)} | ${ratio > 1 ? '+' : ''}${((ratio - 1) * 100).toFixed(1)}% | ${(mad * 100).toFixed(1)} | ${over}/${PAIRS} |`);
    }
  }
  console.log();
  if (regressions.length) console.log('已确认回退：' + regressions.map((row) => row.name).join('、'));
  else console.log(repeat.length ? '复测未确认持续回退，仅报告波动。' : '配对变化中位数均未超限。');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({ options: { base: { type: 'string' }, current: { type: 'string', default: process.cwd() } } });
    if (!values.base || !values.current) throw new Error('Usage: node scripts/quality/perf.mjs --base <repoRoot> [--current <repoRoot>]');
    const result = compare((side) => measure(values[side]));
    report(result);
    if (result.regressions.length) process.exitCode = 1;
  } catch (error) {
    console.error('无法完成性能对比，请检查两侧工作区及 dist 构建。', error.message);
    process.exitCode = 2;
  } finally {
    console.log(`\n采样与检查总耗时 ${(performance.now() / 1000).toFixed(1)} 秒。`);
  }
}
