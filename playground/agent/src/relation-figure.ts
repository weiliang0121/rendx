import { createChartSession, estimateTextWidth, linearScale, renderChartSVG } from '@weiliang0121/rendx-chart-plugin';

import { layoutAnnotations } from './annotation-layout.ts';
import { dimensionWidth, escapeText } from './chart-focus.ts';
import { inks } from './figure-svg.ts';

import type { ChartRequest } from '@weiliang0121/rendx-chart-plugin';
import type { LayoutScene, Point } from './annotation-layout.ts';
import type { RelationFit, RelationPoint } from './relation-stats.ts';

export interface RelationPlot {
  points: readonly RelationPoint[];
  x: string;
  y: string;
  overall: RelationFit | null;
  groups: readonly { name: string; fit: RelationFit | null }[];
  focus?: { id: number; expected?: number };
}

const HEIGHT = 376;
const FONT = 'system-ui, sans-serif';

export function relationColors(dark: boolean): string[] {
  return dark ? ['#58e0c8', '#ffb659', '#9eaaff', '#ff8dae', '#a5d96e', '#75c3fa'] : ['#007e6e', '#bd6408', '#5657bd', '#bc356a', '#5c831a', '#1675bb'];
}

// 留出点半径和选中环。大基数上的小差值至少保留几个可表示的数，避免加了留白仍贴边。
function axis(values: number[], count: number) {
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const extent = Math.max(Math.abs(lo), Math.abs(hi));
  const pad = Math.max((hi === lo ? extent || 1 : hi - lo) * 0.08, extent * Number.EPSILON * 2, Number.MIN_VALUE * 2);
  const domain: [number, number] = [lo - pad, hi + pad];
  // 极小步长的倒数可能溢出，直接保留可区分的观测端点。
  const ticks = domain[1] - domain[0] < 1e-300 ? [lo, hi] : linearScale({ domain, range: [0, 1] }).ticks!(count).map(Number);
  const labels = [...new Set(ticks)].filter((n) => n >= domain[0] && n <= domain[1]);
  const width = Math.max(...labels.map((tick) => Math.ceil(estimateTextWidth(String(tick), 12, 0.68))));
  return { domain, labels, width };
}

function fitText(value: string, width: number) {
  return dimensionWidth(value) > width ? ` textLength="${width}" lengthAdjust="spacingAndGlyphs"` : '';
}

function annotation(scene: LayoutScene, anchor: Point, row: RelationPoint, color: string, dark: boolean) {
  const { ink, paper } = inks(dark);
  const text = `X  ${row.x}   ·   Y  ${row.y}`;
  const label = row.label || '记录 ' + row.id;
  const width = Math.min(scene.width - 24, 254, Math.max(dimensionWidth(label), dimensionWidth(text)) + 20);
  const { placements, extraTop } = layoutAnnotations(scene, [{ anchor, width, height: 44 }]);
  // 密集点云中若没有空位，读数移到预留的页眉，避免遮住其他记录。
  let mark = `<circle data-focus="${row.id}" cx="${anchor.x}" cy="${anchor.y}" r="8.5" stroke="${color}" stroke-width="2" fill="none"/>`;
  if (extraTop) {
    const title = label + '   ' + text;
    return mark + `<text x="${scene.width - 6}" y="16" font-weight="650" text-anchor="end" fill="${color}"${fitText(title, scene.width * 0.52)}>${escapeText(title)}</text>`;
  }
  const { box, leader } = placements[0];
  const end = leader[1];
  const mid = box.x + box.width / 2;
  const dx = end.x - anchor.x;
  const dy = end.y - anchor.y;
  const gap = 9 / Math.hypot(dx, dy);
  mark += `<line x1="${anchor.x + dx * gap}" y1="${anchor.y + dy * gap}" x2="${end.x}" y2="${end.y}" stroke="${color}" stroke-width="1.25"/>
    <rect x="${box.x}" y="${box.y}" width="${width}" height="${box.height}" rx="6" fill="${paper}" stroke="${color}" stroke-opacity="0.65"/>
    <text x="${mid}" y="${box.y + 13}" fill="${color}" font-weight="650"${fitText(label, width - 16)}>${escapeText(label)}</text>
    <text x="${mid}" y="${box.y + 30}" fill="${ink}"${fitText(text, width - 16)}>${text}</text>`;
  return mark;
}

// 热区不盖过相邻点的中心。坐标完全重合时保留每个行号，提示读者在原表逐条选择。
function hitAreas(plot: RelationPlot, coords: Point[]) {
  return plot.points
    .map((row, i) => {
      const { x, y } = coords[i];
      let radius = 9;
      let copies = 0;
      for (const other of coords) {
        const dx = other.x - x;
        const dy = other.y - y;
        const squared = dx * dx + dy * dy;
        if (!squared) copies++;
        else if (squared < radius * radius * 4) radius = Math.sqrt(squared) / 2;
      }
      const title = [row.label, row.group, plot.x + ' ' + row.x, plot.y + ' ' + row.y, copies > 1 && '此处重合 ' + copies + ' 条记录'].filter(Boolean).join(' · ');
      return `<circle data-row="${row.id}" cx="${x}" cy="${y}" r="${radius}"><title>${escapeText(title)}</title></circle>`;
    })
    .join('');
}

/** 宿主提供已选的分组和拟合端点。散点、线段、读数和点击区域共用 Rendx 的连续标度。 */
export function relationFigure(plot: RelationPlot, width: number, dark: boolean): string {
  const { points, groups, focus, overall } = plot;
  const { ink, muted, paper, rule } = inks(dark);
  if (!points.length) throw new Error('没有可绘制的成对读数。');
  const colors = relationColors(dark);
  if (groups.length > colors.length || points.some((row) => !Number.isSafeInteger(row.id))) throw new Error('请提供有效的行号，最多展示六组。');
  const names = groups.map((g) => g.name);
  const tone = (row: RelationPoint) => Math.max(0, names.indexOf(row.group ?? ''));
  const fits = [overall, ...groups.map((g) => g.fit)].filter((fit) => fit !== null);
  const horizontal = axis(
    points.map((p) => p.x),
    Math.floor(width / 84),
  );
  const vertical = axis([...points.map((p) => p.y), ...fits.flatMap((f) => [f.y0, f.y1]), ...(focus?.expected === undefined ? [] : [focus.expected])], 6);
  const right = Math.max(16, horizontal.width / 2 + 5);
  const left = Math.max(44, vertical.width + 14, right);
  // 窄屏优先展现全部分组。仅在长刻度挤占绘图区时才允许横向滚动。
  width = Math.max(width, left + right + 160);
  const frame = { x: left, y: 34, width: width - left - right, height: HEIGHT - 90 };
  const size = { width, height: HEIGHT };
  const request: ChartRequest = {
    data: points.map((row) => ({ x: row.x, y: row.y, tone: tone(row) })),
    plot: frame,
    clip: false,
    theme: { base: dark ? 'dark' : 'light', palette: colors, colorDomain: colors.map((_, i) => i) },
    channels: {
      x: { field: 'x', scale: { type: 'linear', domain: horizontal.domain } },
      y: { field: 'y', scale: { type: 'linear', domain: vertical.domain } },
      color: 'tone',
    },
    mark: { type: 'point', options: { r: points.length > 160 ? 3.6 : 4.8, stroke: paper, strokeWidth: 1.2 } },
  };
  const session = createChartSession(request, { size });
  const scales = session.chart.scales;
  const x = (n: number) => left + scales.x.map(n);
  const y = (n: number) => frame.y + scales.y.map(n);
  const coords = points.map((p) => ({ x: x(p.x), y: y(p.y) }));
  const scene: LayoutScene = { plot: frame, width, points: coords, segments: [], bars: [] };
  const bottom = frame.y + frame.height;
  const style = `font-family="${FONT}" font-size="12" dominant-baseline="middle" text-anchor="middle"`;
  let under = `<rect width="${width}" height="${HEIGHT}" fill="${paper}"/><g ${style} fill="${muted}">`;
  let last = -Infinity;
  for (const n of horizontal.labels) {
    const pos = x(n);
    if (pos - last < horizontal.width + 14) continue;
    last = pos;
    under += `<line x1="${pos}" y1="${frame.y}" x2="${pos}" y2="${bottom}" stroke="${rule}" stroke-dasharray="3 4"/><text data-tick="x" x="${pos}" y="${bottom + 16}">${n}</text>`;
  }
  last = Infinity;
  for (const n of vertical.labels) {
    const pos = y(n);
    if (last - pos < 24) continue;
    last = pos;
    under += `<line x1="${left}" y1="${pos}" x2="${width - right}" y2="${pos}" stroke="${rule}" stroke-dasharray="3 4"/><text data-tick="y" text-anchor="end" x="${left - 10}" y="${pos}">${n}</text>`;
  }
  under += `<text data-axis="y" x="6" y="16" fill="${ink}" font-weight="550" text-anchor="start"${fitText(plot.y, width * 0.43)}>${escapeText(plot.y)}</text>
    <text data-axis="x" x="${left + frame.width / 2}" y="${HEIGHT - 12}" fill="${ink}" font-weight="550"${fitText(plot.x, frame.width)}>${escapeText(plot.x)}</text></g>`;

  function line(fit: RelationFit, index?: number) {
    const a = { x: x(fit.x0), y: y(fit.y0) };
    const b = { x: x(fit.x1), y: y(fit.y1) };
    scene.segments.push([a, b]);
    const attrs = index === undefined ? `data-fit="overall" stroke="${muted}" stroke-dasharray="7 5"` : `data-fit="group" data-group="${index}" stroke="${colors[index]}"`;
    return `<line ${attrs} x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke-width="2" stroke-opacity="0.8" stroke-linecap="round"/>`;
  }
  if (overall) under += line(overall);
  groups.forEach(({ fit }, i) => {
    if (fit) under += line(fit, i);
  });

  let overlay = '';
  const index = points.findIndex((p) => p.id === focus?.id);
  if (focus && index >= 0) {
    const row = points[index];
    const anchor = coords[index];
    const color = colors[tone(row)];
    if (focus.expected !== undefined) {
      const end = { x: anchor.x, y: y(focus.expected) };
      scene.segments.push([anchor, end]);
      under += `<line data-deviation="${row.id}" x1="${anchor.x}" y1="${anchor.y}" x2="${end.x}" y2="${end.y}" stroke="${ink}" stroke-width="1.6" stroke-dasharray="3 3"/>
        <circle cx="${end.x}" cy="${end.y}" r="3.5" fill="${paper}" stroke="${ink}" stroke-width="1.5"/>`;
    }
    overlay = annotation(scene, anchor, row, color, dark);
  }
  const hits = hitAreas(plot, coords);
  const description = `横轴 ${plot.x}，纵轴 ${plot.y}，共 ${points.length} 个点。`;
  const svg = renderChartSVG(session.current.spec, { ...size, background: null, description });
  return svg.replace('</desc>', () => '</desc>' + under).replace('</svg>', () => `<g ${style} pointer-events="none">${overlay}</g><g fill="transparent" cursor="pointer">${hits}</g></svg>`);
}
