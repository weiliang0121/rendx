import { cartesian } from '../coord';
import { buildAxis, defaultMaxLabels, guideTicks } from '../guide';
import { estimateTextWidth } from '../text';

import type { Size } from '@weiliang0121/rendx-core';
import type { AxisSide, GuideTextGeometry } from '../guide';
import type { Scale } from '../types';
import type { ChartGuideSpec } from './types';

type Axis = Extract<ChartGuideSpec, { type: 'axis' }>;

export function axisSide(axis: Axis): AxisSide {
  if (axis.axis === 'y') return axis.side === 'right' ? 'right' : 'left';
  return axis.side === 'top' ? 'top' : 'bottom';
}

// 用旋转后的中心与半径投影，保留 start/end 锚点引起的不对称留白。
function labelBox({ x, y, rotate = 0, text }: GuideTextGeometry, attrs: Record<string, unknown>) {
  const { fontSize, textAnchor, dominantBaseline } = attrs;
  const size = Number(fontSize);
  const width = estimateTextWidth(text, size);
  const height = size * 1.2;
  const dx = textAnchor === 'middle' ? 0 : textAnchor === 'end' ? -width / 2 : width / 2;
  const dy = dominantBaseline === 'middle' || dominantBaseline === 'central' ? 0 : dominantBaseline === 'hanging' || dominantBaseline === 'text-before-edge' ? height / 2 : -height * 0.3;
  const angle = (rotate * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = x + cos * dx - sin * dy;
  const cy = y + sin * dx + cos * dy;
  const rx = (Math.abs(cos) * width + Math.abs(sin) * height) / 2;
  const ry = (Math.abs(sin) * width + Math.abs(cos) * height) / 2;
  return { left: cx - rx, right: cx + rx, top: cy - ry, bottom: cy + ry, width, height, dx, cos, sin };
}

/** 沿轴的溢出量影响相邻两边，垂直于轴的投影决定轴带厚度。 */
function measure(axis: Axis, scales: Scale[], extent: number, gap: number) {
  const horizontal = axis.axis !== 'y';
  const side = axisSide(axis);
  const opposite = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' } as const;
  const sign = side === 'left' || side === 'top' ? -1 : 1;
  // 让轴线经过原点，直接取 buildAxis 生成的真实标签、锚点、基线和刻度线位置。
  const plot = { x: 0, y: 0, width: horizontal ? extent : 0, height: horizontal ? 0 : extent };
  const coord = cartesian(plot);
  const options = { ...axis, title: undefined, child: undefined, offset: 0 };
  let before = 0;
  let after = 0;
  let outer = 0;
  let inner = Infinity;
  let line = 0;
  let crowded = Infinity;
  let count = 0;
  let longest = 0;
  for (const scale of scales) {
    const nodes = buildAxis(options, { plot, coord, scales: { [axis.axis ?? 'x']: scale } }, '');
    const spans: { position: number; start: number; end: number; normal: number; height: number }[] = [];
    for (const { geometry, attrs } of nodes) {
      if (geometry.kind === 'line') {
        line = Math.max(line, sign * (horizontal ? geometry.y2 : geometry.x2) + Number(attrs.strokeWidth) / 2);
      } else if (geometry.kind === 'text') {
        const box = labelBox(geometry, attrs);
        const start = horizontal ? box.left : box.top;
        const end = horizontal ? box.right : box.bottom;
        before = Math.max(before, -start);
        after = Math.max(after, end - extent);
        inner = Math.min(inner, sign * box[opposite[side]]);
        outer = Math.max(outer, sign * box[side]);
        longest = Math.max(longest, box.right - box.left);
        // 同一轴的字方向一致。沿文字基线和垂线投影，斜排时外接矩形相交仍可能有足够行距。
        const along = horizontal ? box.cos : box.sin;
        const position = (horizontal ? geometry.x : geometry.y) * (along < 0 ? -1 : 1);
        const center = position * Math.abs(along) + box.dx;
        const normal = position * Math.abs(horizontal ? box.sin : box.cos);
        spans.push({ position, start: center - box.width / 2, end: center + box.width / 2, normal, height: box.height });
      }
    }
    count += spans.length;
    spans.sort((a, b) => a.position - b.position);
    if (spans.some((span, i) => i > 0 && spans[i - 1].end + gap > span.start && spans[i - 1].normal + span.height + gap > span.normal)) crowded = Math.min(crowded, spans.length);
  }
  return { before, after, outer, inner, line, crowded, count, longest };
}

function fitCandidate(axis: Axis & { offset: number }, scales: Scale[], extent: number, automatic: boolean) {
  let guide = axis;
  // 自动抽稀留出 4px 间距。手动密度只报告估算盒实际相交的情况。
  const initial = measure(guide, scales, extent, automatic ? 4 : 0);
  let box = initial;
  // 等步抽样会单独补尾项，因此按实际位置复查相邻标签，不能只除以最长标签的宽度。
  while (automatic && Number.isFinite(box.crowded)) {
    const maxLabels = box.crowded > 16 ? Math.floor(box.crowded * 0.75) : box.crowded - 1;
    guide = { ...guide, tick: { ...axis.tick, maxLabels } };
    box = measure(guide, scales, extent, 4);
  }
  const shift = axis.label?.offset === undefined ? Math.max(0, Math.ceil(box.line + 2 - box.inner)) : 0;
  if (shift) guide = { ...guide, label: { ...axis.label, offset: 6 + shift } };
  const depth = Math.max(box.line, box.outer + shift);
  const fontSize = axis.title?.fontSize ?? 12;
  const titleOffset = axis.title?.offset ?? 0;
  const size = axis.size ?? Math.ceil(depth + (axis.title ? 4 + fontSize * 1.2 + Math.max(0, titleOffset) : 0));
  const thickness = guide.offset + Math.max(size, depth, axis.title ? size - titleOffset + fontSize * 0.1 : 0);
  const overhang = axis.title ? (estimateTextWidth(axis.title.text, fontSize) - extent) / 2 : 0;
  return { guide: { ...guide, size }, thickness, before: Math.max(box.before, overhang), after: Math.max(box.after, overhang), initial, box };
}

export function fitAxis(axis: Axis, scales: Scale[], extent: number, offset: number, budget: Size) {
  const { tick, label } = axis;
  const automatic = !label?.hidden && tick?.values === undefined && tick?.count === undefined && tick?.interval === undefined && tick?.minGap === undefined && tick?.maxLabels === undefined;
  let guide = { ...axis, offset: axis.offset ?? offset };
  if (automatic) {
    // 以 CSS 像素为准，导出、低分屏和高分屏使用相同上限。
    let maxLabels = Number.MAX_SAFE_INTEGER;
    for (const scale of scales) maxLabels = Math.min(maxLabels, defaultMaxLabels(scale, extent));
    guide = { ...guide, tick: { ...tick, maxLabels } };
  }
  let best = fitCandidate(guide, scales, extent, automatic);
  const { initial } = best;
  // 短标签保留水平阅读方向。长类别名发生碰撞时，只有能保留更多标签才采用斜排。
  const canRotate = automatic && axis.axis !== 'y' && axis.size === undefined && label?.rotate === undefined && label?.anchor === undefined && label?.baseline === undefined && label?.offset === undefined;
  if (canRotate && Number.isFinite(initial.crowded) && initial.longest >= 6 * (label?.fontSize ?? 11) && scales.every((scale) => scale.step)) {
    const anchor = axisSide(axis) === 'top' ? 'start' : 'end';
    for (const rotate of [-30, -45, -60, -75]) {
      const candidate = fitCandidate({ ...guide, label: { ...label, rotate, anchor, baseline: 'middle' } }, scales, extent, true);
      // 以端点贴边时的最大水平投影为准，避免扣除留白后标签反复换向。
      if (candidate.box.longest <= budget.width && candidate.thickness - guide.offset <= budget.height && candidate.box.count > best.box.count) best = candidate;
      if (best.box.count === initial.count) break;
    }
  }
  return { ...best, automatic };
}

/** 只在最终布局请求诊断时检查。常规类别域直接计数，不为被抽掉的大量类别构建标签。 */
export function labelsThinned(result: ReturnType<typeof fitAxis>, scales: Scale[], extent: number) {
  let count = 0;
  for (const scale of scales) {
    count += scale.step && scale.range.every((p) => p >= 0 && p <= extent) ? scale.domain.length : guideTicks(scale, extent, { maxLabels: Number.MAX_SAFE_INTEGER }).length;
  }
  return count > result.box.count;
}
