// @vitest-environment node
import { expect, it } from 'vitest';

import { layoutAnnotations, measureObstruction } from '../../agent/src/annotation-layout';

import type { LabelRequest, LayoutScene, Point } from '../../agent/src/annotation-layout';

const empty: LayoutScene = { width: 440, plot: { x: 38, y: 12, width: 382, height: 228 }, points: [], segments: [], bars: [] };
const clear = { points: 0, segments: 0, bars: 0, overlaps: 0 };

function label(anchor: Point, width = 108): LabelRequest {
  return { anchor, width, height: 42 };
}

function checkLayout(scene: LayoutScene, requests: LabelRequest[]) {
  const input = structuredClone({ scene, requests });
  const { placements, extraTop } = layoutAnnotations(scene, requests);
  expect({ scene, requests }).toEqual(input);
  expect(layoutAnnotations(scene, requests)).toEqual({ placements, extraTop });
  expect(placements).toHaveLength(requests.length);
  const boxes = placements.map((p) => p.box);
  expect(measureObstruction(scene, boxes)).toEqual(clear);
  for (const [i, { box, leader }] of placements.entries()) {
    const { anchor, width, height } = requests[i];
    expect(box).toMatchObject({ width, height });
    const bounds = extraTop ? { x: 0, y: -extraTop, width: scene.width, height: extraTop } : scene.plot;
    expect(box.x).toBeGreaterThanOrEqual(bounds.x);
    expect(box.y).toBeGreaterThanOrEqual(bounds.y);
    expect(box.x + width).toBeLessThanOrEqual(bounds.x + bounds.width);
    expect(box.y + height).toBeLessThanOrEqual(bounds.y + bounds.height);
    expect(leader[0]).toEqual(anchor);
    const end = leader[leader.length - 1];
    const dx = Math.abs(end.x - box.x - width / 2);
    const dy = Math.abs(end.y - box.y - height / 2);
    expect(Math.max(dx / width, dy / height)).toBeCloseTo(0.5);
    const segments: LayoutScene['segments'] = leader.slice(1).map((p, j) => [leader[j], p]);
    const others = boxes.filter((b) => b !== box);
    expect(measureObstruction({ ...empty, segments }, others).segments).toBe(0);
  }
  return { placements, extraTop };
}

it('旧标签也按原始点、段、柱去重计数，斜线只经过包围盒和零高柱不算遮挡', () => {
  const scene: LayoutScene = {
    ...empty,
    points: [
      { x: 34, y: 20 },
      { x: 50, y: 32 },
      { x: 43, y: 19 },
    ],
    segments: [
      [
        { x: 10, y: 30 },
        { x: 30, y: 0 },
      ],
      [
        { x: 10, y: 10 },
        { x: 20, y: 20 },
      ],
      [
        { x: 35, y: 80 },
        { x: 35, y: 0 },
      ],
      [
        { x: 0, y: 36 },
        { x: 90, y: 36 },
      ],
    ],
    bars: [
      { x: 35, y: 0, width: 4, height: 80 },
      { x: 35, y: 40, width: 4, height: 80 },
      { x: 35, y: 30, width: 4, height: 0 },
    ],
  };
  const boxes = [20, 30, 50].map((x) => ({ x, y: 20, width: 20, height: 20 }));
  expect(measureObstruction(scene, boxes)).toEqual({ points: 2, segments: 3, bars: 1, overlaps: 1 });
  expect(measureObstruction(scene, [])).toEqual(clear);
});

it('有空间时就近放置，另一条折线两端都在标签外时也避开线段', () => {
  const anchor = { x: 210, y: 132 };
  const left = { x: 42, y: 68 };
  const right = { x: 400, y: 106 };
  const scene = { ...empty, points: [anchor, left, right] };
  const old = checkLayout(scene, [label(anchor)]).placements[0];
  const blocked: LayoutScene = { ...scene, segments: [[left, right]] };
  expect(measureObstruction(blocked, [old.box])).toEqual({ ...clear, segments: 1 });
  const { placements, extraTop } = checkLayout(blocked, [label(anchor)]);
  expect(extraTop).toBe(0);
  expect(placements[0].box.y - anchor.y).toBeGreaterThan(0);
  expect(placements[0].box.y - anchor.y).toBeLessThanOrEqual(20);
});

it('避开正负柱身，在各自的柱端外侧标注', () => {
  const points = [
    { x: 128, y: 126 },
    { x: 310, y: 140 },
  ];
  const bars = [
    { x: 98, y: 126, width: 60, height: 104 },
    { x: 280, y: 36, width: 60, height: 104 },
  ];
  const { placements, extraTop } = checkLayout(
    { ...empty, points, bars },
    points.map((p) => label(p)),
  );
  expect(extraTop).toBe(0);
  expect(placements[0].box.y + placements[0].box.height).toBeLessThan(points[0].y);
  expect(placements[1].box.y).toBeGreaterThan(points[1].y);
});

it('负值柱的外置引导线优先走柱间空隙，避开相邻柱和另一条引导线', () => {
  const points = [
    { x: 120, y: 22 },
    { x: 130, y: 100 },
  ];
  const bars = [
    { x: 115, y: 22, width: 10, height: 38 },
    { x: 125, y: 60, width: 10, height: 40 },
    { x: 141, y: 12, width: 10, height: 48 },
  ];
  const plot = { x: 24, y: 10, width: 208, height: 96 };
  const { placements, extraTop } = checkLayout(
    { ...empty, width: 250, plot, bars, points },
    points.map((p) => label(p, 94)),
  );
  expect(extraTop).toBeGreaterThan(0);
  const [start, corner, top, end] = placements[1].leader;
  expect(start).toEqual(points[1]);
  expect(corner.x).toBeGreaterThan(135);
  expect(corner.x).toBeLessThan(141);
  expect(top).toEqual({ x: corner.x, y: 0 });
  expect(end.y).toBeLessThan(0);
  expect(placements[0].leader).toHaveLength(2);
});

it('三个重合锚点仍能在图内分开标注，引导线从同一点向不同方向展开', () => {
  const points = Array.from({ length: 3 }, () => ({ x: 210, y: 132 }));
  const { placements, extraTop } = checkLayout(
    { ...empty, points },
    points.map((p) => label(p)),
  );
  expect(extraTop).toBe(0);
  const angles = placements.map(({ leader: [a, b] }) => Math.atan2(b.y - a.y, b.x - a.x));
  expect(new Set(angles).size).toBe(3);
});

it.each([
  { width: 440, widths: [84, 102, 128], rows: 1 },
  { width: 240, widths: [96, 102, 128], rows: 2 },
  { width: 240, widths: [156, 156, 156], rows: 3 },
])('图内无空位时整组移到上方 $rows 排，保留请求顺序，引导线不交叉', ({ width, widths, rows }) => {
  const plot = { x: 22, y: 0, width: width - 40, height: 95 };
  const points = [
    { x: 144, y: 94 },
    { x: 86, y: 4 },
    { x: 92, y: 58 },
  ];
  const { placements, extraTop } = checkLayout(
    { ...empty, width, plot, points, bars: [plot] },
    points.map((p, i) => label(p, widths[i])),
  );
  expect(extraTop).toBeGreaterThan(0);
  expect(new Set(placements.map((p) => p.box.y)).size).toBe(rows);
  // 外置引导线在离开原图后进入同一水平线。两段直线在公共纵向区间两端须保持左右顺序。
  for (let i = 0; i < placements.length; i++) {
    const [a, b] = placements[i].leader;
    for (let j = 0; j < i; j++) {
      const [c, d] = placements[j].leader;
      const y = Math.min(a.y, c.y);
      const x1 = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
      const x2 = c.x + ((d.x - c.x) * (y - c.y)) / (d.y - c.y);
      expect((x1 - x2) * (b.x - d.x)).toBeGreaterThan(0);
    }
  }
});

it('空请求不增高图，超过三张或单张超宽时拒绝无解的输入', () => {
  const request = label({ x: 110, y: 56 });
  expect(layoutAnnotations(empty, [])).toEqual({ placements: [], extraTop: 0 });
  expect(() => layoutAnnotations(empty, Array(4).fill(request))).toThrow(RangeError);
  expect(() => layoutAnnotations(empty, [{ ...request, width: empty.width }])).toThrow(RangeError);
});
