import { bandScale, createArcMark, estimateTextWidth, linearScale, polar, sequentialScale } from '@weiliang0121/rendx-chart-plugin';

import { escapeText } from './chart-focus.ts';
import { weeklyCoverage } from './composition-stats.ts';
import { percentValue, quantity } from './composition.ts';
import { inks } from './figure-svg.ts';

import type { CompositionFrame } from './composition-stats.ts';

export interface CompositionPlot {
  fields: string[];
  frames: CompositionFrame[];
  from: number;
  to: number;
  focus: number;
  hits?: number[];
}

export function compositionColors(dark: boolean): string[] {
  return dark ? ['#58e0c8', '#ffb659', '#9eaaff', '#ff8dae', '#a5d96e', '#75c3fa', '#da9bff', '#ecda76', '#ffa38b', '#b0becd'] : ['#007e6e', '#b45c05', '#5657bd', '#bc356a', '#537816', '#1972af', '#9148ae', '#89710b', '#bd4c38', '#556780'];
}

function percent(share: number) {
  return percentValue(share) + '%';
}

function describe(frame: CompositionFrame, name: string, part: number) {
  return frame.label + ' · ' + name + '　' + quantity(frame.values[part]) + '　' + (frame.shares ? '占 ' + percent(frame.shares[part]) : frame.total === null ? '缺测，无法计算占比' : '合计为零，无法计算占比');
}

function label(text: string, x: number, y: number, fill: string, max: number, size = 12, weight = 450, anchor = 'middle') {
  const fit = estimateTextWidth(text, size, 0.7) > max ? ` textLength="${max}" lengthAdjust="spacingAndGlyphs"` : '';
  return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${fit}>${escapeText(text)}</text>`;
}

function svg(width: number, height: number, title: string, content: string) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" font-family="system-ui,sans-serif" dominant-baseline="middle"><title>${escapeText(title)}</title>${content}</svg>`;
}

/** 同一分项在两环中保留原列号与颜色。用 Rendx 弧形标记计算等宽平行缝，沿用它对窄片和整圆的处理。 */
export function compositionRings(plot: CompositionPlot, width: number, dark: boolean): string {
  const { ink, muted, rule } = inks(dark);
  const { frames, fields, focus } = plot;
  const colors = compositionColors(dark);
  const radius = Math.min(96, Math.floor(width * 0.21));
  const inner = Math.round(radius * 0.72);
  const cy = radius + 32;
  const size = radius * 2;
  const angle = linearScale({ domain: [0, 100], range: [Math.PI / 2, -Math.PI * 1.5] });
  const arc = createArcMark({ innerRadius: inner, outerRadius: radius, cornerRadius: 2, gap: 2.5 });
  const node = arc.create();
  const name = fields[focus];
  const periods = [plot.from, plot.to];
  const captions = periods.map((period) => (frames[period].shares ? percent(frames[period].shares[focus]) : '占比不可用'));
  const captionSize = width > 350 ? 16 : 13;
  const captionWidth = width / 2 - 16;
  const multiline = captions.some((value) => estimateTextWidth(name + '  ' + value, captionSize) > captionWidth * 1.15);
  const rings = periods.map((period, i) => {
    const frame = frames[period];
    const cx = width * (i ? 0.75 : 0.25);
    const coord = polar({ plot: { x: cx - radius, y: cy - radius, width: size, height: size } });
    const context = { coord, scales: { x: angle }, baselines: {}, encoding: {} };
    const title = (i ? '本期' : '参照') + '  ' + frame.label;
    let body = label(title, cx, 12, muted, width / 2 - 12, 12, 520);
    if (frame.shares) {
      let x = 0;
      for (const [part, share] of frame.shares.entries()) {
        const values = { x0: x, x: x + share };
        x = values.x;
        arc.update(node, { key: part, index: part, datum: values, values }, context);
        if (!node.visible) continue;
        const emphasis = focus === part ? 'data-focus="true"' : 'opacity="0.56"';
        body += `<path data-period="${period}" data-part="${part}" ${emphasis} d="${node.shape.d}" fill="${colors[part]}" cursor="pointer"><title>${escapeText(describe(frame, fields[part], part))}</title></path>`;
      }
    } else {
      body += `<circle cx="${cx}" cy="${cy}" r="${(radius + inner) / 2}" fill="none" stroke="${rule}" stroke-width="2" stroke-dasharray="5 5"/>`;
    }
    const total = quantity(frame.total);
    const font = Math.min(23, Math.round(radius * 0.26) + 2);
    body += label('合计', cx, cy - Math.round(font * 0.72), muted, inner, 11) + label(total, cx, cy + 12, ink, inner * 1.7, font, 630);
    if (multiline) body += label(name, cx, size + 50, muted, captionWidth);
    body += label(multiline ? captions[i] : name + '  ' + captions[i], cx, size + (multiline ? 74 : 53), frame.shares ? colors[focus] : muted, captionWidth, captionSize, 630);
    return `<g data-ring="${i ? 'to' : 'from'}" data-period="${period}">${body}</g>`;
  });
  return svg(width, size + (multiline ? 92 : 70), name + '在两期中的占比', rings.join(''));
}

const RAMP_LIGHT = ['#edf6f5', '#d3eeea', '#ade1da', '#82d0c5', '#52b9aa', '#259c8d', '#118476', '#076d63', '#00554e'];
const RAMP_DARK = ['#202928', '#1a3d38', '#1c544a', '#1e6b5d', '#248071', '#2e9b89', '#3db4a0', '#55ceba', '#7ce5d0'];

/** 全部期间共用一个从零起的色阶。占比不可算时整列标斜线，原始读数保留在格子的说明里。 */
export function compositionHeatmap(plot: CompositionPlot, width: number, dark: boolean): string {
  const { ink, muted, paper, rule } = inks(dark);
  const { fields, frames, focus, from, to } = plot;
  const colors = compositionColors(dark);
  const ramp = dark ? RAMP_DARK : RAMP_LIGHT;
  const maximum = Math.max(0, ...frames.flatMap((f) => f.shares ?? []));
  const tone = sequentialScale({ domain: [0, maximum || 100], interpolator: (t) => Math.round(t * (ramp.length - 1)) });
  const left = Math.min(112, Math.max(56, ...fields.map((name) => Math.ceil(estimateTextWidth(name, 12, 0.7)) + 26)));
  const top = 32;
  const bottom = top + fields.length * 32;
  width = Math.max(width, left + frames.length * 19 + 10, 268);
  const columns = bandScale({ domain: frames.map((_, i) => i), range: [left, width - 10] });
  const rows = bandScale({ domain: fields, range: [top, bottom] });
  const step = columns.bandwidth!();
  const cell = step - 3;
  // 月表、年表也可能以日期作标签。只有表内有相邻日时才按周标注。
  const daily = weeklyCoverage(frames) !== null && frames.some((f, i) => i > 0 && Date.parse(f.label) - Date.parse(frames[i - 1].label) === 86400000);
  const peaks = new Set(plot.hits);
  let body = '';
  let last = -Infinity;
  for (const [period, frame] of frames.entries()) {
    const x = columns.map(period);
    const monday = daily && new Date(frame.label).getUTCDay() === 1;
    const tick = daily ? frame.label.slice(5).replace('-', '/') : frame.label;
    if (monday && period > 0) body += `<path data-week="${period}" d="M${x - step / 2} ${top - 4}V${bottom + 4}" stroke="${muted}" opacity=".6"/>`;
    const space = Math.min(86, Math.max(40, Math.ceil(estimateTextWidth(tick, 11, 0.7))));
    const center = Math.min(width - space / 2 - 5, x);
    if ((!daily || step >= space + 8 || !period || monday) && center - space / 2 > last + 8) {
      body += label(tick, center, 12, muted, space, 11);
      last = center + space / 2;
    }
    for (const [part, name] of fields.entries()) {
      const y = rows.map(name);
      const selected = focus === part;
      const hit = selected && peaks.has(period) && !!frame.shares;
      const shade = frame.shares ? tone.apply(frame.shares[part])! : null;
      const fill = shade === null ? rule : ramp[shade];
      const textColor = shade !== null && shade >= (dark ? 5 : 6) ? paper : ink;
      const flags = (selected ? ' data-focus="true"' : '') + (hit ? ' data-hit="true"' : '') + (shade === null ? ' data-unavailable="true"' : '');
      body += `<rect data-period="${period}" data-part="${part}"${flags} x="${x - cell / 2}" y="${y - 14}" width="${cell}" height="28" rx="3" fill="${fill}" cursor="pointer"><title>${escapeText(describe(frame, name, part))}</title></rect>`;
      if (shade === null) body += `<path pointer-events="none" d="M${x - 4} ${y + 5}l8 -10" stroke="${muted}"/>`;
      else if (hit) body += `<circle pointer-events="none" cx="${x}" cy="${y}" r="4.5" fill="white" stroke="#155e53" stroke-width="1.5"/>`;
      else if (cell >= 44) body += `<g pointer-events="none">${label(percent(frame.shares![part]), x, y, textColor, cell - 5, 11, selected ? 650 : 450)}</g>`;
    }
  }
  // 窄屏下单独平移行名，避免读到最后几列时失去分项。导出保留原位置。
  let labels = `<g data-gutter="${left}"><rect y="${top - 4}" width="${left - 2}" height="${bottom - top + 8}" fill="${paper}"/>`;
  for (const [part, name] of fields.entries()) {
    const y = rows.map(name);
    const active = part === focus;
    labels += `<circle cx="7" cy="${y}" r="4" fill="${colors[part]}"/>`;
    labels += label(name, 16, y, active ? ink : muted, left - 23, 12, active ? 680 : 470, 'start');
    if (active) body += `<rect pointer-events="none" x="${left - 1}" y="${y - 16}" width="${width - left - 8}" height="32" rx="5" stroke="${colors[part]}" stroke-width="1.4" fill="none"/>`;
  }
  for (const period of [from, to]) {
    const x = columns.map(period);
    const fromColumn = period === from;
    const stroke = fromColumn ? 'stroke-dasharray="4 3"' : '';
    body += `<rect pointer-events="none" data-column="${fromColumn ? 'from' : 'to'}" x="${x - step / 2}" y="${top - 3}" width="${step}" height="${bottom - top + 6}" rx="5" stroke="${ink}" stroke-width="1.5" ${stroke} fill="none"/>`;
    const shift = step < 32 && Math.abs(from - to) === 1 ? (period < Math.max(from, to) ? -5 : 5) : 0;
    body += label(fromColumn ? '参照' : '本期', x + shift, bottom + 18, ink, 24, 11, 550);
  }
  const base = bottom + 47;
  if (maximum > 0) {
    body += label('0%', 4, base, muted, 22, 11, 450, 'start');
    for (const [i, color] of ramp.entries()) body += `<rect x="${28 + i * 9}" y="${base - 4}" width="9" height="9" fill="${color}"/>`;
    body += label(percent(maximum), 115, base, muted, 46, 11, 450, 'start');
  }
  const info = [peaks.size && '● 周峰值', frames.some((frame) => !frame.shares) && '/ 无占比'].filter(Boolean).join('　');
  body += label(info, width - 5, base, muted, width - 174, 11, 450, 'end');
  return svg(width, base + 12, '按期对照各分项占比', body + labels + '</g>');
}
