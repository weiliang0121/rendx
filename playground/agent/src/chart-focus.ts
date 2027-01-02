import { estimateTextWidth } from '@weiliang0121/rendx-chart-plugin';

import type { ChartSession } from '@weiliang0121/rendx-chart-plugin';
import type { ChartComparison } from './comparison-data';
import type { ChartData } from './protocol';

/** 系列按当前展示顺序编号，点位按原始分类编号。两者均从 0 开始。 */
export interface ChartFocus {
  series: number;
  comparison?: ChartComparison;
  index?: number;
  /** 与目标点对照的基准。系列相同时也可标注两个不同的分类。 */
  reference?: { series: number; index: number };
  /** 单指标解读的区间，包含首尾两列。 */
  span?: { from: number; to: number };
  /** 只给单个点附加本地目标，不作为额外系列。 */
  goal?: number;
}

export function chartColors(dark: boolean, focus?: ChartFocus): string[] {
  if (!focus) return dark ? ['#49d2bd', '#ffbc5c', '#91aaff', '#f791b2'] : ['#099b87', '#e59a30', '#5b78d5', '#ce5780'];
  const muted = dark ? ['#486e69', '#81684a', '#545f83', '#805568'] : ['#a2cbc4', '#e6c9a2', '#b3c0e3', '#dfb3c2'];
  const accent = dark ? ['#58e0c8', '#ffc36e', '#a1b7ff', '#ffa4c2'] : ['#007e6e', '#b35b06', '#425fbf', '#b93668'];
  return muted.map((color, i) => (focus.comparison === 'higher' || i === focus.series || i === focus.reference?.series ? accent[i] : color));
}

export function goalColor(dark: boolean) {
  return dark ? '#ffc36e' : '#945000';
}

export function checkedFocus(data: ChartData, focus?: ChartFocus): ChartFocus | undefined {
  if (!focus || !data.series[focus.series] || (focus.index !== undefined && data.labels[focus.index] === undefined)) return;
  const { series, index, reference, span, goal } = focus;
  const result: ChartFocus = { series, index };
  if ((focus.comparison === 'higher' && data.series.length === 2 && series === 0) || (focus.comparison === 'change' && data.series.length === 1)) result.comparison = focus.comparison;
  if (index === undefined) return result;
  if (reference && data.series[reference.series]?.values[reference.index] !== undefined && (reference.series !== series || reference.index !== index)) result.reference = { ...reference };
  if (data.series.length !== 1) return result;
  if (!reference && Number.isFinite(goal)) result.goal = goal;
  if (!result.reference || !span) return result;
  const { from, to } = span;
  if (Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to < data.labels.length && [index, result.reference.index].every((i) => i >= from && i <= to)) result.span = { from, to };
  return result;
}

export function focusDescription(data: ChartData, focus?: ChartFocus) {
  if (!focus) return '';
  function describe({ series, index }: ChartFocus) {
    const { name, values } = data.series[series];
    return name + (index === undefined ? '' : ' · ' + data.labels[index] + ' ' + values[index] + data.unit);
  }
  const { span, goal, reference } = focus;
  let text = ' · 突出 ' + describe(focus) + (reference ? ' · 基准 ' + describe(reference) : '');
  if (span) {
    text += ' · 区间 ' + data.labels[span.from] + ' 至 ' + data.labels[span.to];
    if (span.to !== focus.index && span.to !== reference?.index) text += ' · 末点 ' + describe({ series: focus.series, index: span.to });
  }
  if (goal !== undefined) text += ' · 目标 ' + goal + data.unit;
  return text;
}

export function columnCenter(session: ChartSession, index: number) {
  const scale = session.chart.scales.x;
  return (session.current.spec.plot.x ?? 0) + scale.map(scale.domain[index]);
}

// 分类、系列名和单位只写入 text 节点，排除 XML 禁用字符。
export function escapeText(value: string) {
  return value
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// 分隔点与空格较窄，其他非 ASCII 字符按全角预留，避免省略号和 emoji 超出标签。
export function dimensionWidth(text: string) {
  let width = 0;
  for (const char of text) width += /[ ·]/.test(char) ? 4 : /[a-zA-Z0-9]/.test(char) && !/[WM]/.test(char) ? 8.5 : 12;
  return width;
}

// 标注读取原始分类，不用可能已经缩写的轴刻度。超长名称保留首尾，完整读数见 focusDescription。
export function dimensionText(data: ChartData, series: number, index: number, limit: number) {
  const category = data.labels[index];
  const name = data.series.length > 1 ? data.series[series].name : '';
  function shorten(s: string, budget: number) {
    if (dimensionWidth(s) <= budget) return s;
    const chars = Array.from(s);
    let head = '';
    let tail = '';
    for (let i = 0; i < chars.length; i++) {
      const offset = Math.floor(i / 2);
      const next = i % 2 ? chars[chars.length - 1 - offset] : chars[offset];
      if (dimensionWidth(head + next + '…' + tail) > budget) break;
      if (i % 2) tail = next + tail;
      else head += next;
    }
    return head || tail ? head + '…' + tail : '';
  }
  if (!name) return shorten(category, limit);
  const space = limit - dimensionWidth(' · ');
  const label = shorten(category, Math.max(space / 2, space - dimensionWidth(name)));
  return [label, shorten(name, label ? space - dimensionWidth(label) : limit)].filter(Boolean).join(' · ');
}

// 两套标注共用相同的列中心、分组柱槽位和坐标标度。
export function annotationPoints(session: ChartSession, data: ChartData) {
  const { y: top = 0 } = session.current.spec.plot;
  const scales = session.chart.scales;
  const bar = data.mark === 'bar';
  const band = scales.x.bandwidth?.() ?? 0;
  return data.series.map(({ values }, i) => {
    const offset = bar && data.series.length > 1 ? (scales.color.map(i) - 0.5) * band : 0;
    return values.map((v, j) => ({ x: columnCenter(session, j) + offset, y: top + scales.y.map(v) }));
  });
}

/** 实时视图和无 DOM 导出共用同一段 SVG。点位直接读取排版后的标度，包括分组柱的组内槽位。 */
export function pointAnnotation(session: ChartSession, data: ChartData, dark: boolean, focus?: ChartFocus, onLabel?: (box: { x: number; y: number; width: number; height: number }) => void) {
  if (focus?.index === undefined) return '';
  const { series, index, reference, goal, span } = focus;
  const { spec, size } = session.current;
  const { x: left = 0, y: top = 0, height, width: plotWidth } = spec.plot;
  const scales = session.chart.scales;
  const bar = data.mark === 'bar';
  const band = scales.x.bandwidth?.() ?? 0;
  const baseline = top + scales.y.map(0);
  const points = annotationPoints(session, data);
  const palette = chartColors(dark, focus);
  const background = dark ? '#171717' : '#ffffff';
  const obstacles = points.flat();
  const padding = bar ? (band * (scales.color?.bandwidth?.() ?? 1)) / 2 + 3 : 7;
  const target = points[series][index];
  const base = reference && points[reference.series][reference.index];
  const gap = base && Math.hypot(target.x - base.x, target.y - base.y);
  const paired = !!base || goal !== undefined;
  const clearance = paired ? 9 : 7;
  const context = span && span.to !== index && span.to !== reference?.index ? points[series][span.to] : undefined;
  let bandMarkup = '';
  if (span) {
    // 淡色区间和底部括线与可交互的绿色刷选框区分开。转折后的一点只加空心环。
    const halfStep = scales.x.step!() / 2;
    const start = Math.max(left, columnCenter(session, span.from) - halfStep);
    const end = Math.min(left + plotWidth, columnCenter(session, span.to) + halfStep);
    const color = dark ? '#a1b7ff' : '#425fbf';
    bandMarkup = `<g data-chart-span="${span.from}:${span.to}">
<rect x="${start}" y="${top}" width="${end - start}" height="${height}" rx="4" fill="${color}" fill-opacity="0.09"/>
<path d="M${start} ${top + height - 6}v5H${end}v-5" stroke="${color}" stroke-width="1.5" fill="none"/>
${context ? `<circle data-chart-context="${span.to}" cx="${context.x}" cy="${context.y}" r="6" fill="${background}" stroke="${palette[series]}" stroke-width="2"/>` : ''}
</g>`;
  }

  // 先按实际点和柱端一次性计算各个候选位置的遮挡，配对时不再遍历数据。
  function candidates(series: number, index: number, line?: number, compact = false) {
    // 邻点在同一侧时，优先从峰顶向上、谷底向下放置，留出两边的线段。
    const row = points[series];
    const { x, y } = line === undefined ? row[index] : { x: left, y: top + scales.y.map(line) };
    const bias = bar ? 0 : 4 * (Math.sign(y - (row[index - 1]?.y ?? y)) + Math.sign(y - (row[index + 1]?.y ?? y)));
    const value = data.series[series].values[index];
    const text = line === undefined ? value + data.unit : ('目标 ' + line + ' ' + data.unit).trimEnd();
    const measured = Math.ceil(estimateTextWidth(text, 13, 0.67));
    // 低矮画布上方放不下两行，保留并排放置和中间露出两个锚点的空间。
    const space = size.width - left - 4;
    // 目标线接近读数时，较远一侧应能完整放下目标标签。
    let available = height < 80 ? (space - 20) / 2 : space;
    if (line !== undefined && Math.abs(target.y - y) <= 24) available = Math.min(available, Math.max(target.x - left, left + plotWidth - target.x) - clearance - 1);
    const limit = Math.max(32, paired ? available : space);
    const dimension = compact || line !== undefined || height < 80 ? '' : dimensionText(data, series, index, Math.min(150, limit - 18, Math.max(96, space / 2)));
    const labelHeight = dimension ? 38 : 26;
    const half = labelHeight / 2;
    const width = Math.min(Math.max(measured + 18, Math.ceil(dimensionWidth(dimension)) + 12), limit);
    const fit = width < measured + 18 ? ` textLength="${width - 18}" lengthAdjust="spacingAndGlyphs"` : '';
    const direction = value < 0 ? 1 : -1;
    const shift = bar ? width / 2 - padding + 8 : width * 0.32;
    const side = width / 2 + 16;
    const positions: number[][] = [];
    if (line === undefined) {
      const near = half + 14;
      for (const dy of [near, near + 16, -near, -near - 16]) for (const dx of [0, shift, -shift]) positions.push([dx, dy * direction]);
      positions.push([0, 63], [0, -63], [0, 80], [0, -80]);
      for (const dy of [0, -27, 27, -54, 54]) positions.push([side, dy], [-side, dy]);
      if ((context || goal !== undefined) && height < 80) for (const dy of [-80, 80]) positions.push([-space, dy], [space, dy]);
    } else {
      // 水平线的标签可贴左端或右端，优先与线居中对齐。
      for (const dy of [0, -17, 17]) positions.push([width / 2, dy], [plotWidth - width / 2, dy]);
    }
    return positions.map(([dx, dy]) => {
      const bx = Math.min(size.width - width - 4, Math.max(left, x + dx - width / 2));
      const by = Math.max(2, Math.min(top + height + 2 - labelHeight, y + dy - half));
      const bottom = by + labelHeight;
      let covered = 0;
      let bars = 0;
      for (const point of obstacles) {
        if (point.x < bx - padding || point.x > bx + width + padding) continue;
        if (point.y >= by - 7 && point.y <= bottom + 7) covered++;
        else if (bar && Math.min(point.y, baseline) < bottom && Math.max(point.y, baseline) > by) bars++;
      }
      const covers = (p: typeof target) => p.x >= bx - clearance && p.x <= bx + width + clearance && p.y >= by - clearance && p.y <= bottom + clearance;
      const blocked = Number(covers(target) || (!!base && covers(base)) || (!!context && covers(context)));
      const cx = bx + width / 2;
      const cy = by + half;
      const end = Math.max(bx + 7, Math.min(bx + width - 7, x));
      const distance = line !== undefined ? Math.abs(cy - y) : paired ? Math.hypot(cx - x, cy - y - bias) : Math.hypot(dx, dy);
      return { x, y, bx, by, cx, cy, end, width, labelHeight, dimension, text, fit, color: palette[series], blocked, covered, bars, distance };
    });
  }

  type Label = ReturnType<typeof candidates>[number];
  function leader({ x, y, end, cy, color }: Label) {
    return `<line x1="${x}" y1="${y}" x2="${end}" y2="${cy}" stroke="${color}" stroke-width="1.5"/>`;
  }
  function badge({ bx, by, cx, cy, width, labelHeight, dimension, text, fit }: Label, ink: string, fill: string) {
    onLabel?.({ x: bx, y: by, width, height: labelHeight });
    const style = `x="${cx}" text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif" fill="${ink}"`;
    const heading = dimension ? `<text data-chart-dimension="" ${style} y="${cy - 8}" font-size="12" font-weight="500">${escapeText(dimension)}</text>` : '';
    return `<rect x="${bx}" y="${by}" width="${width}" height="${labelHeight}" rx="6" fill="${fill}" stroke="${ink}" stroke-width="1.5"/>
<text ${style} y="${dimension ? cy + 8 : cy}" font-size="13" font-weight="650"${fit}>${escapeText(text)}</text>${heading}`;
  }
  function draw(label: Label, secondary = false) {
    const { x, y, color } = label;
    const fill = secondary ? background : color;
    const ink = secondary ? color : background;
    // 密集分组柱按实际间距缩小圆点。同值重合时，基准外圈让出目标圆心。
    const radius = gap ? Math.max(2, Math.min(6, gap / 2 - 1)) : 6;
    const r = secondary && gap === 0 ? 8 : radius;
    const ring = secondary
      ? `<circle cx="${x}" cy="${y}" r="${r}" fill="${gap === 0 ? 'none' : background}" stroke="${background}" stroke-width="3.5"/>
<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${color}" stroke-width="2"/>`
      : `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="${ink}" stroke-width="1.5"/>
${r < 6 ? '' : `<circle cx="${x}" cy="${y}" r="3.5" fill="${color}" stroke="${ink}" stroke-width="1.5"/>`}`;
    return `<g data-chart-focus="${secondary ? 'reference' : 'point'}" stroke="none">
${base ? '' : leader(label)}
${ring}
${badge(label, ink, fill)}
</g>`;
  }

  let labels = candidates(series, index);
  if (!paired) {
    if (labels.every((label) => label.blocked)) labels = candidates(series, index, undefined, true);
    return draw(labels.sort((a, b) => a.blocked - b.blocked || a.covered - b.covered || a.bars - b.bars || a.distance - b.distance)[0]);
  }
  // 两张标签一起选位，优先分开并露出两个锚点，再避开其他标记和柱身。
  function cutsLeader(box: Label, line: Label) {
    return box.bx < Math.max(line.x, line.end) && box.bx + box.width > Math.min(line.x, line.end) && box.by < Math.max(line.y, line.cy) && box.by + box.labelHeight > Math.min(line.y, line.cy);
  }
  function bestPair(labels: Label[], refs: Label[]) {
    const pairs = labels.flatMap((a) =>
      refs.map((b) => {
        const overlap = Number(Math.abs(a.cy - b.cy) < (a.labelHeight + b.labelHeight) / 2 + 6 && Math.abs(a.cx - b.cx) < (a.width + b.width) / 2 + 6);
        // 同列时把标签推向差距区间外侧，跨列时保持两条引导线的左右顺序。
        const inward = a.x === b.x && ((a.cy - a.y) * (b.y - a.y) > 0 || (b.cy - b.y) * (a.y - b.y) > 0);
        const crossed = Number(cutsLeader(b, a) || (base ? inward || (a.x - b.x) * (a.end - b.end) < 0 || cutsLeader(a, b) : Math.abs(a.cy - b.y) < a.labelHeight / 2 + 3));
        return { a, b, overlap, crossed, blocked: a.blocked + b.blocked, covered: a.covered + b.covered, bars: a.bars + b.bars, distance: a.distance + b.distance };
      }),
    );
    return pairs.sort((p, q) => p.overlap - q.overlap || p.blocked - q.blocked || p.crossed - q.crossed || p.covered - q.covered || p.bars - q.bars || p.distance - q.distance)[0];
  }
  const refs = reference ? candidates(reference.series, reference.index) : candidates(series, index, goal);
  let pair = bestPair(labels, refs);
  if (pair.overlap || pair.blocked) pair = bestPair(candidates(series, index, undefined, true), reference ? candidates(reference.series, reference.index, undefined, true) : refs);
  const { a, b } = pair;
  if (goal !== undefined) {
    const color = goalColor(dark);
    return (
      `<g data-chart-goal="${goal}">
<line x1="${left}" y1="${b.y}" x2="${left + plotWidth}" y2="${b.y}" stroke="${color}" stroke-width="1.5" stroke-dasharray="6 4"/>
${badge(b, color, background)}
</g>` + draw(a)
    );
  }
  // 仅在同一个横坐标上提示差距，避免跨分类的连线被理解为数据趋势。
  const guide = a.x === b.x && Math.abs(a.y - b.y) > 32 ? `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${dark ? '#adadad' : '#6b7376'}" stroke-dasharray="3 4"/>` : '';
  return bandMarkup + guide + leader(a) + leader(b) + draw(a) + draw(b, true);
}
