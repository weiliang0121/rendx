import { boxDomain, createChartSession, estimateTextWidth, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import { escapeText } from './chart-focus.ts';
import { inks } from './figure-svg.ts';
import { isPatternIntent } from './hourly-transport.ts';

import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';
import type { HourBox } from './hourly-data.ts';
import type { HourlyTrace } from './hourly-pattern.ts';
import type { HourlyPlan } from './hourly-transport.ts';

const HEIGHT = 380;
const BOX_WIDTH = 0.54;
const FONT = 'system-ui, sans-serif';
const READING = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

function clock(hour: number) {
  return String(hour).padStart(2, '0');
}

function temperature(value: number) {
  return READING.format(value) + ' ℃';
}

function annotation(box: HourBox, plan: HourlyPlan, trace?: HourlyTrace) {
  const { hour, q1, q2, q3, iqr, outliers } = box;
  const median = '中位数 ' + temperature(q2);
  const spread = '四分位距 ' + temperature(iqr);
  const range = '箱体 ' + READING.format(q1) + ' 至 ' + temperature(q3);
  if (trace) {
    const { plot } = trace;
    const label = plan.intent === 'isolated' ? plot.labels[plot.start] + ' · ' + temperature(plot.values[plot.start]) : plot.boundaryLabel + ' ' + temperature(plot.boundary);
    return { kind: plan.intent, label };
  }
  switch (plan.intent) {
    case 'overview':
      return hour === plan.other ? { kind: 'spread', label: spread } : { kind: 'median', label: median };
    case 'spread':
      return { kind: 'spread', label: spread + ' · ' + range };
    case 'outliers':
      return { kind: 'outliers', label: '离群点 ' + outliers.length + ' 个' };
    case 'compare':
      return { kind: 'compare', label: median + ' · ' + spread };
    case 'guide':
    case 'explain':
      return { kind: plan.intent, label: median + ' · ' + range };
    default:
      return { kind: 'median', label: median };
  }
}

interface Label {
  center: number;
  width: number;
  text: string;
  kind: string;
  box: HourBox;
  color: string;
  x: number;
}

// 标注按箱子的位置从左到右排。相邻小时共用一段顶部空间，整组平移到画布内。
function arrange(labels: Label[], width: number) {
  labels.sort((a, b) => a.x - b.x);
  const [left, right] = labels;
  if (!right) return;
  const gap = (left.width + right.width) / 2 + 20;
  if (right.center - left.center >= gap) return;
  left.center = Math.max(8 + left.width / 2, Math.min((left.x + right.x - gap) / 2, width - 8 - right.width / 2 - gap));
  right.center = left.center + gap;
}

interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// 同一小时内的离群点按温度排序，原始记录按时间排序。重复温度共用一个点位，只标次数。
function readingLabels({ box, x }: Label, y: (value: number) => number, plot: Bounds, occupied: Bounds[], half: number, color: string, paper: string) {
  const sides = x < (plot.left + plot.right) / 2 ? ['right', 'left'] : ['left', 'right'];
  let markup = '';
  for (const value of new Set(box.outliers)) {
    const matches = box.unusual.filter((row) => row.value === value);
    const reading = temperature(value);
    const detail = matches.length === 1 ? matches[0].date.slice(5) + ' ' + matches[0].time + ' · ' + reading : matches.length > 1 ? reading + ' × ' + matches.length : reading;
    const cy = y(value);
    // 水平贴点，右侧给顶部标注的引线留空。完整时间放不下时两边再试一次短读数。
    const top = cy - 10;
    const bottom = cy + 10;
    if (top < plot.top || bottom > plot.bottom) continue;
    candidates: for (const text of [detail, reading]) {
      const width = estimateTextWidth(text, 12) + 5;
      for (const side of sides) {
        const left = side === 'left' ? x - 10 - width : x + half + 9;
        const right = left + width;
        if (left < plot.left || right > plot.right) continue;
        if (occupied.some((b) => b.left < right && b.right > left && b.top < bottom && b.bottom > top)) continue;
        occupied.push({ left, right, top, bottom });
        markup += `<text data-reading="${value}" x="${side === 'left' ? right : left}" y="${cy}" text-anchor="${side === 'left' ? 'end' : 'start'}" dominant-baseline="middle" fill="${color}" font-weight="550" stroke="${paper}" stroke-width="3" paint-order="stroke">${escapeText(text)}</text>`;
        break candidates;
      }
    }
  }
  return markup;
}

/** 箱体、须和中位线由 box mark 绘制。离群点与读数标注复用同一会话的标度。 */
export function hourlyFigure(boxes: readonly HourBox[], plan: HourlyPlan, width: number, dark: boolean, trace?: HourlyTrace): string {
  const { paper, muted, rule } = inks(dark);
  const neutral = dark ? '#879da8' : '#78909c';
  const primary = dark ? '#58e0c8' : '#007e6e';
  const secondary = dark ? '#ffc36e' : '#a95006';
  const point = dark ? '#ff92a9' : '#bf355d';
  const plot = { x: 54, y: 56, width: width - 64, height: HEIGHT - 92 };
  const size = { width, height: HEIGHT };
  const [low, high] = boxDomain(boxes.map((box) => ({ ...box, x: clock(box.hour), datum: box })));
  const pad = (high - low) * 0.05 || 0.5;
  // 一个箱子只有一组笔色。三个子层共用全部小时，只有对应颜色的子层收到该行下须。
  const request: ChartRequest = {
    data: boxes.map(({ hour, min, q1, q2, q3, max }) => ({
      hour: clock(hour),
      q1,
      q2,
      q3,
      max,
      base: hour !== plan.hour && hour !== plan.other ? min : null,
      primary: hour === plan.hour ? min : null,
      secondary: hour === plan.other ? min : null,
    })),
    plot,
    clip: false,
    theme: { base: dark ? 'dark' : 'light', fontFamily: FONT, background: paper, grid: rule, muted },
    channels: {
      x: { field: 'hour', scale: 'band' },
      y: { field: 'q2', scale: { type: 'linear', domain: [low - pad, high + pad] } },
      q1: 'q1',
      q2: 'q2',
      q3: 'q3',
      max: 'max',
    },
    children: Object.entries({ base: neutral, primary, secondary }).map(([id, stroke]) => ({
      id,
      type: 'box',
      channels: { min: id },
      options: { width: BOX_WIDTH, cap: 0.55, outlierRadius: 0, stroke, strokeWidth: id === 'base' ? 1.2 : 1.9, fill: stroke + (id === 'base' ? '38' : '50') },
    })),
    guides: [
      { type: 'grid', axis: 'y', tick: { count: 6 }, dash: [3, 4] },
      { type: 'axis', axis: 'y', line: { hidden: true }, tickLength: 0, tick: { count: 6, format: { type: 'number', precision: 3, trim: true, suffix: '℃' } }, label: { offset: 10, fontSize: 12 } },
    ],
  };
  const session = createChartSession(request, { size });
  const scale = session.chart.scales;
  const step = scale.x.step!();
  const half = (scale.x.bandwidth!() * BOX_WIDTH) / 2;
  const y = (value: number) => plot.y + scale.y.map(value);
  const labels: Label[] = [];
  const occupied: Bounds[] = [];
  let overlay = '';
  let hits = '';
  for (const box of boxes) {
    const { hour, outliers } = box;
    const x = plot.x + scale.x.map(clock(hour));
    const color = hour === plan.hour ? primary : hour === plan.other ? secondary : undefined;
    if (plan.intent === 'outliers') occupied.push({ left: x - half - 3, right: x + half + 3, top: y(box.max) - 3, bottom: y(box.min) + 3 });
    if (color) {
      const { label, kind } = annotation(box, plan, trace);
      const text = clock(hour) + ' 时 · ' + label;
      const span = estimateTextWidth(text, 13) + 12;
      const center = Math.max(8 + span / 2, Math.min(x, width - 8 - span / 2));
      if (!isPatternIntent(plan.intent) || trace) labels.push({ box, x, color, center, text, width: span, kind });
      overlay += `<rect x="${x - step * 0.46}" y="${plot.y}" width="${step * 0.92}" height="${plot.height}" fill="${color}" fill-opacity="0.06" rx="4"/>`;
      overlay += `<path d="M${x - half},${y(box.q2)}h${2 * half}" stroke="${color}" stroke-width="3"/>`;
    }
    for (const value of outliers) {
      if (plan.intent === 'outliers') occupied.push({ left: x - 6, right: x + 6, top: y(value) - 6, bottom: y(value) + 6 });
      overlay += `<circle cx="${x}" cy="${y(value)}" r="${color ? 4 : 3}" fill="${point}" stroke="${paper}" stroke-width="1.2"/>`;
    }
    overlay += `<text x="${x}" y="${HEIGHT - 14}" font-weight="${color ? 700 : 450}" fill="${color ?? muted}">${clock(hour)}</text>`;
    hits += `<rect data-hour="${hour}" x="${x - step / 2}" y="${plot.y}" width="${step}" height="${HEIGHT - plot.y}" fill="transparent" cursor="pointer"/>`;
  }

  arrange(labels, width);
  if (plan.intent === 'outliers' && labels[0]) {
    const bounds = { left: plot.x, right: plot.x + plot.width, top: plot.y, bottom: plot.y + plot.height };
    overlay += readingLabels(labels[0], y, bounds, occupied, half, point, paper);
  }
  for (const { box, x, color, center, text, kind } of labels) {
    // 引线只在预留区转弯，沿箱子外侧下行，不穿过须或其他小时的离群点。
    const side = x + half + 5;
    let target = y(box.q2);
    let end = x + half;
    let bracket = '';
    if (trace) {
      const { plot } = trace;
      target = y(kind === 'isolated' ? plot.values[plot.start] : plot.boundary);
      if (kind === 'isolated') end = x + 5;
      else bracket = `<path d="M${x - half},${target}H${end}" stroke="${color}" stroke-width="3"/>`;
    } else if (kind === 'outliers') {
      target = y(box.outliers[box.outliers.length - 1] ?? box.max);
      end = x + 5;
    } else if (kind !== 'median') {
      target = y(box.q3);
      bracket = `<path d="M${end + 1},${target}H${side}V${y(box.q1)}H${end + 1}" stroke="${color}" stroke-width="1.7"/>`;
    }
    const start = Math.max(center - 48, Math.min(center + 48, side));
    overlay += `<g data-annotation="${kind}" data-target="${box.hour}" fill="none">
      <path d="M${start},32L${side},${plot.y - 4}V${target}H${end}" stroke="${color}" stroke-opacity="0.7" stroke-dasharray="3 3"/>${bracket}
      <text x="${center}" y="22" fill="${color}" font-size="13" font-weight="600">${text}</text>
    </g>`;
  }
  const description = ['横轴为小时，纵轴为温度。箱内横线为中位数，圆点为离群点。', ...labels.map((label) => label.text)].join(' ');
  const svg = renderChartSVG(session.current.spec, { ...size, title: '冷库每小时温度分布', description });
  return svg.replace('</svg>', `<g font-family="${FONT}" font-size="12" text-anchor="middle">${overlay}</g>${hits}</svg>`);
}
