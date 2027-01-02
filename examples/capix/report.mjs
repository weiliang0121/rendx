import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

import { workspaceAliases } from '../../scripts/vite-aliases.ts';
import { replayWithCapix } from './runner.mjs';

const root = resolve(import.meta.dirname, '../..');
const config = { absWorkingDir: import.meta.dirname, bundle: true, alias: workspaceAliases(root), target: 'es2020', charset: 'utf8' };

// 与 Playground 一样解析到工作区源码。只编译仓库内的入口，用户文件只经 JSON.parse 读取。
async function loadRenderer() {
  const dir = await mkdtemp(join(tmpdir(), 'rendx-report-'));
  try {
    const outfile = join(dir, 'snapshot.mjs');
    await build({ ...config, entryPoints: ['snapshot.ts'], platform: 'node', format: 'esm', outfile });
    return await import(pathToFileURL(outfile).href);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function inline(entry) {
  const result = await build({ ...config, entryPoints: [entry], loader: { '.html': 'text' }, minify: true, write: false });
  return result.outputFiles[0].text;
}

export async function buildReport(session, staticOnly = false) {
  const { renderReport, projectSession } = await loadRenderer();
  const frames = [];
  const result = await replayWithCapix(session, projectSession, (frame) => frames.push(frame));
  const css = await inline('report.css');
  const script = staticOnly ? '' : await inline('viewer.ts');
  const policy = script ? "'sha256-" + createHash('sha256').update(script).digest('base64') + "'" : "'none'";
  const payload = script ? `<script type="application/json" id="frames">${JSON.stringify(frames).replaceAll('<', '\\u003c')}</script><script>${script}</script>` : '';
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src ${policy}; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>图表报告 · Rendx × CAPiX</title><style>${css}</style></head>
<body>${renderReport(frames, !staticOnly)}${payload}</body></html>`;
  return { html, ...result, scriptBytes: Buffer.byteLength(script), scriptGzipBytes: script ? gzipSync(script, { level: 9 }).length : 0 };
}

async function run() {
  const { values } = parseArgs({ options: { session: { type: 'string' }, out: { type: 'string' }, static: { type: 'boolean' } } });
  const input = values.session ?? join(import.meta.dirname, 'orders.json');
  const output = resolve(values.out ?? join(root, '.local/capix', values.static ? 'static.html' : 'report.html'));
  if (!output.endsWith('.html') || resolve(input) === output) throw new Error('请使用独立的 .html 输出文件。');
  const info = await stat(input);
  if (!info.isFile() || info.size > 4 * 1024 * 1024) throw new Error('会话必须是 4 MiB 以内的 JSON 文件。');
  const session = JSON.parse(await readFile(input, 'utf8'));
  const { html, count, scriptBytes, scriptGzipBytes } = await buildReport(session, values.static);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, html, { mode: 0o600 });
  process.stdout.write(`${output}\n${count} 步，HTML ${Buffer.byteLength(html)} B，JS ${scriptBytes} B，JS gzip ${scriptGzipBytes} B\n`);
}

if (import.meta.main) {
  run().catch((error) => {
    process.stderr.write((error instanceof SyntaxError ? '无法解析会话 JSON。' : error.message) + '\n');
    process.exitCode = 1;
  });
}
