#!/usr/bin/env node
/**
 * 生成色卡图片（PNG）到 `docs/public/palette/`。
 *
 * 为什么要图片：色卡是拿来**比**的。一排排摆在同一张图上，深浅、间隔、顺序一眼能看到；
 * 摆进页面里也行，但页面会跟着主题换底色，而色卡必须在固定底色上才比得准
 * （浅色卡在白底上看、深色卡在深底上看，两件事不能混）。
 *
 * 数据只有一个来源：已构建的 `rendx-chart-plugin`（`dist/main.cjs` 的 palettes）。
 * 所以图片不可能和页面上的色值漂开——两边读的是同一张表。
 *
 * 文字一律用 ASCII：rsvg-convert 走 fontconfig，中文字形不保证有；
 * 中文说明留在页面和文档里，图上只留 id 与值。
 *
 * 用法：`pnpm --filter @weiliang0121/rendx-chart-plugin build && node scripts/palette-cards.mjs`
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const chart = require(path.join(root, 'packages/chart-plugin/dist/main.cjs'));

const OUT_DIR = path.join(root, 'docs/public/palette');

const FONT = 'Helvetica, Arial, sans-serif';
// 字体名里不能出现双引号：它要拼进 font-family="…" 里，一带引号整个属性就断了
const MONO = 'Menlo, Consolas, monospace';

const W = 1240;
const PAD = 56;
const STRIP_X = 330;
const STRIP_W = W - PAD - STRIP_X;
const STRIP_H = 34;
const ROW_H = 78;

const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const text = (x, y, content, { size = 12, fill = '#737373', font = FONT, weight = 400, anchor = 'start' } = {}) => `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(content)}</text>`;

const strip = (steps, x, y, width, height, { radius = 6, ring = 'rgb(0 0 0 / 12%)', seam = 'rgb(0 0 0 / 10%)' } = {}) => {
  const cell = width / steps.length;
  const cells = steps.map((hex, i) => `<rect x="${x + i * cell}" y="${y}" width="${cell + 0.5}" height="${height}" fill="${hex}"/>`).join('');
  // 每一档之间画一道发丝线：白底上 #fcfcfc 与 #ffffff 几乎没有差别，没有缝就只能看到一片白
  const seams = steps.map((_, i) => (i === 0 ? '' : `<line x1="${x + i * cell}" y1="${y}" x2="${x + i * cell}" y2="${y + height}" stroke="${seam}" stroke-width="1"/>`)).join('');
  const clipId = `clip-${Math.round(y * 10)}-${Math.round(width)}`;
  return `<clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" ry="${radius}"/></clipPath>
    <g clip-path="url(#${clipId})">${cells}${seams}</g>
    <rect x="${x + 0.5}" y="${y + 0.5}" width="${width - 1}" height="${height - 1}" rx="${radius}" ry="${radius}" fill="none" stroke="${ring}"/>`;
};

const hexRow = (steps, labels, x, y, width, { fill = '#8d8d8d', withLabels = false } = {}) => {
  const cell = width / steps.length;
  return steps
    .map((hex, i) => {
      const value = withLabels && labels ? `${labels[i]}` : hex;
      return text(x + cell * (i + 0.5), y, value, { size: 9.5, fill, font: MONO, anchor: 'middle' });
    })
    .join('');
};

const header = (title, subtitle, { fg = '#171717', muted = '#737373' } = {}) => `${text(PAD, 74, title, { size: 27, fill: fg, weight: 700 })}${text(PAD, 100, subtitle, { size: 13, fill: muted })}`;

/** 一行：左边名字与 id，右边色条与值 */
const row = (def, top, { fg = '#171717', muted = '#737373', hexFill = '#8d8d8d', ring, seam } = {}) => {
  const parts = [text(PAD, top + 24, def.name, { size: 13.5, fill: fg, weight: 600 }), text(PAD, top + 41, def.id, { size: 10.5, fill: muted, font: MONO }), strip(def.steps, STRIP_X, top + 6, STRIP_W, STRIP_H, { ring, seam }), hexRow(def.steps, def.labels, STRIP_X, top + STRIP_H + 22, STRIP_W, { fill: hexFill, withLabels: Boolean(def.labels) })];
  return parts.join('');
};

const svg = (height, body, bg = '#ffffff') =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">
    <rect width="${W}" height="${height}" fill="${bg}"/>
    ${body}
  </svg>`;

const write = (name, source) => {
  const file = path.join(OUT_DIR, name);
  execFileSync('rsvg-convert', ['-w', String(W), '-o', file, '-'], { input: source });
  const { size } = fs.statSync(file);
  console.log(`✓ ${path.relative(root, file)}  ${(size / 1024).toFixed(1)} kB`);
};

fs.mkdirSync(OUT_DIR, { recursive: true });

const byId = (id) => chart.getPalette(id);
const categorical = chart.palettes.filter((def) => def.kind === 'categorical');
const lightRamps = ['mono.radix-gray', 'd3.greys', 'mono.tw-neutral', 'mono.tw-zinc', 'mono.tw-gray', 'mono.tw-stone', 'mono.carbon-gray'].map(byId);
const darkRamps = ['mono.radix-gray-dark', 'mono.ref-dark-5'].map(byId);

// ── 1. d3 的定性色 ──────────────────────────────────────────────
{
  const body = [header('d3 categorical palettes', `11 schemes · ${categorical.reduce((n, d) => n + d.steps.length, 0)} colors · hex copied from d3-scale-chromatic`), ...categorical.map((def, i) => row(def, 132 + i * ROW_H))].join('');
  write('d3-categorical.png', svg(132 + categorical.length * ROW_H + 24, body));
}

// ── 2. 浅底上的黑白灰阶 ─────────────────────────────────────────
{
  const rows = lightRamps.map((def, i) => row(def, 132 + i * ROW_H));
  const body = [header('Monochrome ramps', 'Radix gray · ColorBrewer Greys · Tailwind neutral / zinc / gray / stone · IBM Carbon gray'), ...rows].join('');
  write('mono-scales.png', svg(132 + lightRamps.length * ROW_H + 24, body));
}

// ── 3. 深色界面：同一套灰在深底上怎么用 ─────────────────────────
{
  const demo = byId('mono.ref-dark-5');
  const demoTop = 132 + darkRamps.length * ROW_H + 34;
  const baseY = demoTop + 176;
  const heights = [98, 148, 112, 168, 82];
  const bars = demo.steps
    .map((hex, i) => {
      const barW = 74;
      const gap = 26;
      const x = PAD + i * (barW + gap);
      return `<rect x="${x}" y="${baseY - heights[i]}" width="${barW}" height="${heights[i]}" rx="8" fill="${hex}"/>`;
    })
    .join('');
  const body = [
    header('Dark UI grayscale', 'Radix gray (dark) · 5-step ramp measured from a reference screenshot, on #171717', {
      fg: '#fafafa',
      muted: '#a3a3a3',
    }),
    ...darkRamps.map((def, i) => row(def, 132 + i * ROW_H, { fg: '#fafafa', muted: '#a3a3a3', hexFill: '#8a8a8a', ring: 'rgb(255 255 255 / 14%)', seam: 'rgb(255 255 255 / 12%)' })),
    text(PAD, demoTop + 8, 'the measured 5-step ramp in place: five steps is enough to read a rank', { size: 12.5, fill: '#a3a3a3' }),
    bars,
    text(PAD, baseY + 26, 'card surface #171717', { size: 10.5, fill: '#737373', font: MONO }),
  ].join('');
  write('mono-dark.png', svg(baseY + 64, body, '#171717'));
}
