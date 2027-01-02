import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// 直接用 Node 加载评测入口，覆盖 Vitest 源码别名无法检查的 dist 依赖。
// 浏览器复核需要开发服务。其余入口不加 --live，使用各自的离线数据。
const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
for (const [name, command] of Object.entries(scripts)) {
  if (!name.startsWith('eval:') || name === 'eval:browser') continue;
  const entry = /^node (bench\/agent-visualization\/[\w-]+\.ts)$/.exec(command)?.[1];
  if (!entry) throw new Error(`请核对 ${name} 的离线运行方式`);
  const result = spawnSync(process.execPath, [entry], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(name, result.stdout, result.stderr);
    process.exitCode = 1;
  } else console.log(`${name} 通过`);
}
