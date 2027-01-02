// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';

import { evaluateAnnotations } from '../../../bench/agent-visualization/annotations';
import * as renderer from '../../agent/src/annotation-render';
import { ANNOTATION_SAMPLES } from '../../agent/src/annotation-samples';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('12 个固定场景按尺寸和主题成对离线测量，自动布局保留原有标签并检查遮挡与边界', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const render = vi.spyOn(renderer, 'renderAnnotationStudy');
  const report = evaluateAnnotations();
  expect(fetch).not.toHaveBeenCalled();
  expect(new Set(ANNOTATION_SAMPLES.map((sample) => sample.id)).size).toBe(12);
  expect(report).toMatchObject({ samples: 12, themes: ['light', 'dark'], comparisons: 96 });
  expect(report.bySize.map(({ width, height, comparisons }) => [width, height, comparisons])).toEqual([
    [260, 165, 24],
    [360, 210, 24],
    [640, 280, 24],
    [920, 340, 24],
  ]);
  expect(render).toHaveBeenCalledTimes(192);
  for (const [i, [, focus, , , mode]] of render.mock.calls.entries()) {
    const { boxes } = render.mock.results[i].value;
    const expected = focus?.index === undefined ? 0 : focus.reference || focus.goal !== undefined ? 2 : 1;
    const context = focus?.span && focus.span.to !== focus.index && focus.span.to !== focus.reference?.index;
    expect(boxes).toHaveLength(expected + Number(mode === 'auto' && !!context));
  }
  expect(report.legacy.obstructed).toBeGreaterThan(0);
  expect(report.auto).toMatchObject({ obstructed: 0, points: 0, segments: 0, bars: 0, overflow: 0, overlaps: 0 });
  expect(report.auto.external).toBeGreaterThan(0);
  expect(report.auto.external).toBeLessThan(report.comparisons);
  expect(report.auto.maxExtraTop).toBe(Math.max(...report.bySize.map(({ auto }) => auto.maxExtraTop)));
});

it('外置区只扩展上边界，越界按标签计，多个遮挡和相交按各自单位累计', () => {
  const render = vi.spyOn(renderer, 'renderAnnotationStudy');
  const empty = { svg: '', markup: '', boxes: [], extraTop: 0, obstruction: { points: 0, segments: 0, bars: 0, overlaps: 0 } };
  render.mockImplementation((_data, _focus, size, dark, mode) => {
    if (size.width !== 260 || mode !== 'auto') return empty;
    const extraTop = dark ? 42 : 24;
    return {
      ...empty,
      extraTop,
      boxes: [
        { x: 0, y: -extraTop, width: 260, height: 20 },
        { x: -1, y: -extraTop - 1, width: 60, height: 20 },
        { x: 220, y: 100, width: 41, height: 20 },
        { x: 0, y: 146, width: 60, height: 20 },
      ],
      obstruction: { points: 2, segments: 3, bars: 1, overlaps: 1 },
    };
  });
  const { legacy, auto, bySize } = evaluateAnnotations();
  expect(auto).toEqual({ labels: 96, points: 48, segments: 72, bars: 24, obstructed: 24, overlaps: 24, overflow: 72, external: 24, maxExtraTop: 42 });
  expect(bySize[0].auto).toEqual(auto);
  expect(legacy).toMatchObject({ external: 0, overflow: 0, overlaps: 0, obstructed: 0 });
  expect(bySize.slice(1).every((row) => row.auto.labels === 0)).toBe(true);
});
