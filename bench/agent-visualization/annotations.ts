import { renderAnnotationStudy } from '../../playground/agent/src/annotation-render.ts';
import { ANNOTATION_SAMPLES } from '../../playground/agent/src/annotation-samples.ts';
import { presentationFocus } from '../../playground/agent/src/presentation.ts';

const SIZES = [
  { width: 260, height: 165 },
  { width: 360, height: 210 },
  { width: 640, height: 280 },
  { width: 920, height: 340 },
];
const THEMES = ['light', 'dark'] as const;

function counters() {
  return { labels: 0, points: 0, segments: 0, bars: 0, obstructed: 0, overlaps: 0, overflow: 0, external: 0, maxExtraTop: 0 };
}

function record(counts: ReturnType<typeof counters>, { width, height }: (typeof SIZES)[number], { boxes, extraTop, obstruction }: ReturnType<typeof renderAnnotationStudy>) {
  const { points, segments, bars, overlaps } = obstruction;
  counts.labels += boxes.length;
  counts.points += points;
  counts.segments += segments;
  counts.bars += bars;
  counts.obstructed += Number(points + segments + bars > 0);
  counts.overlaps += overlaps;
  counts.external += Number(extraTop > 0);
  counts.maxExtraTop = Math.max(counts.maxExtraTop, extraTop);
  // 外置区在原图上方，底边仍是原图高度。一个标签即使越过两条边也只计一次。
  for (const box of boxes) {
    if (!(box.x >= 0 && box.y >= -extraTop && box.x + box.width <= width && box.y + box.height <= height)) counts.overflow++;
  }
}

export function evaluateAnnotations() {
  const totals = { legacy: counters(), auto: counters() };
  const bySize = SIZES.map((size) => {
    const row = { ...size, comparisons: 0, legacy: counters(), auto: counters() };
    for (const { result } of ANNOTATION_SAMPLES) {
      const focus = presentationFocus(result);
      for (const theme of THEMES) {
        for (const mode of ['legacy', 'auto'] as const) {
          const render = renderAnnotationStudy(result.chart, focus, size, theme === 'dark', mode);
          record(row[mode], size, render);
          record(totals[mode], size, render);
        }
        row.comparisons++;
      }
    }
    return row;
  });
  return {
    suite: 'annotations',
    samples: ANNOTATION_SAMPLES.length,
    themes: THEMES,
    comparisons: bySize.reduce((sum, row) => sum + row.comparisons, 0),
    ...totals,
    bySize,
    note: '仅测量 SVG 几何。obstructed 和 external 分别按图统计遮挡与外置，overflow 按标签计，overlaps 按相交对计。浅深主题分别计入，不含读者数据。',
  };
}

if (import.meta.main) {
  const report = evaluateAnnotations();
  console.log(JSON.stringify(report, null, 2));
  if (report.auto.obstructed || report.auto.overflow || report.auto.overlaps) process.exitCode = 1;
}
