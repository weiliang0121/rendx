export interface Point {
  x: number;
  y: number;
}

export interface Rect extends Point {
  width: number;
  height: number;
}

export interface LabelRequest {
  anchor: Point;
  width: number;
  height: number;
}

export interface LayoutScene {
  width: number;
  plot: Rect;
  points: Point[];
  segments: [Point, Point][];
  bars: Rect[];
}

export interface Placement {
  box: Rect;
  /** 从原始锚点到标签边缘，坐标相对于未增高的图。 */
  leader: Point[];
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(value, max));
}

function contains(box: Rect, point: Point, gap = 0) {
  return point.x >= box.x - gap && point.x <= box.x + box.width + gap && point.y >= box.y - gap && point.y <= box.y + box.height + gap;
}

function overlaps(a: Rect, b: Rect, gap = 0) {
  return Math.max(a.x, b.x) < Math.min(a.x + a.width, b.x + b.width) + gap && Math.max(a.y, b.y) < Math.min(a.y + a.height, b.y + b.height) + gap;
}

// 点按零宽高矩形处理。分离轴为水平、垂直和线段法向，最后一项排除只在包围盒上相交的斜线。
function cuts(a: Point, b: Point, { x, y, width = 0, height = 0 }: Point & Partial<Rect>, gap = 0) {
  if (Math.max(a.x, b.x) < x - gap || Math.min(a.x, b.x) > x + width + gap || Math.max(a.y, b.y) < y - gap || Math.min(a.y, b.y) > y + height + gap) return false;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const offset = dx * (y + height / 2 - a.y) - dy * (x + width / 2 - a.x);
  return Math.abs(offset) <= Math.abs(dx) * (height / 2 + gap) + Math.abs(dy) * (width / 2 + gap);
}

/** 每个原始图元最多计一次。点、线含触边，柱和标签按正面积交集，重叠标签按对计。 */
export function measureObstruction(scene: LayoutScene, boxes: Rect[]) {
  let overlapsCount = 0;
  for (let i = 0; i < boxes.length; i++) {
    for (let j = 0; j < i; j++) if (overlaps(boxes[i], boxes[j])) overlapsCount++;
  }
  return {
    points: scene.points.filter((p) => boxes.some((box) => contains(box, p))).length,
    segments: scene.segments.filter(([a, b]) => boxes.some((box) => cuts(a, b, box))).length,
    bars: scene.bars.filter((bar) => boxes.some((box) => overlaps(bar, box))).length,
    overlaps: overlapsCount,
  };
}

function same(a: Point, b: Point) {
  return a.x === b.x && a.y === b.y;
}

function side(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

// 两条引导线允许从同一点分开，沿同一方向重叠仍算冲突。
function crosses(a: Point, b: Point, c: Point, d: Point) {
  const u = side(a, b, c);
  const v = side(a, b, d);
  if (u === 0 && v === 0) {
    const axis = a.x === b.x ? 'y' : 'x';
    return Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis])) < Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis]));
  }
  return !same(a, c) && !same(a, d) && u * v <= 0 && side(c, d, a) * side(c, d, b) <= 0;
}

function conflicts(a: Placement, b: Placement) {
  const [p, q] = a.leader;
  const [r, s] = b.leader;
  return overlaps(a.box, b.box, 6) || cuts(p, q, b.box, 3) || cuts(r, s, a.box, 3) || crosses(p, q, r, s);
}

// 在最近的边上落笔，并避开圆角。
function endpoint(a: Point, box: Rect) {
  const x = clamp(a.x, box.x, box.x + box.width);
  const y = clamp(a.y, box.y, box.y + box.height);
  if (Math.abs(x - a.x) > Math.abs(y - a.y)) return { x, y: clamp(a.y, box.y + 8, box.y + box.height - 8) };
  return { x: clamp(a.x, box.x + 8, box.x + box.width - 8), y };
}

function candidates(scene: LayoutScene, requests: LabelRequest[], { anchor, width, height }: LabelRequest) {
  const result: { placement: Placement; cost: number }[] = [];
  const { plot, points, segments, bars } = scene;
  if (width + 8 > plot.width || height + 8 > plot.height) return result;
  // 横向还可贴左右角；纵向多尝试一排，给相邻点让位。边缘裁齐后去重。
  const xs = [0, width / 2 - 10, 10 - width / 2, width / 2 + 14, -width / 2 - 14, width / 2 + 44, -width / 2 - 44];
  const ys = [0, -14, 14, -36, 36, -68, 68].map((dy) => dy + (Math.sign(dy) * height) / 2);
  const lefts = new Set(xs.map((dx) => clamp(anchor.x + dx - width / 2, plot.x + 4, plot.x + plot.width - width - 4)));
  const tops = new Set(ys.map((dy) => clamp(anchor.y + dy - height / 2, plot.y + 4, plot.y + plot.height - height - 4)));
  for (const x of lefts) {
    for (const y of tops) {
      const box = { x, y, width, height };
      if (requests.some((r) => contains(box, r.anchor, 10)) || points.some((p) => contains(box, p, 7)) || bars.some((bar) => overlaps(box, bar, 3)) || segments.some(([a, b]) => cuts(a, b, box, 3))) continue;
      const end = endpoint(anchor, box);
      // 框不能遮图元。引导线可越过数据，另有空位时优先绕开。
      let cost = Math.hypot(anchor.x - end.x, anchor.y - end.y) + Math.hypot(anchor.x - x - width / 2, anchor.y - y - height / 2) / 3;
      if (segments.some(([a, b]) => crosses(anchor, end, a, b)) || bars.some((bar) => cuts(anchor, end, bar, -1))) cost += 60;
      if (points.some((p) => !same(anchor, p) && cuts(anchor, end, p, 4))) cost += 60;
      result.push({ placement: { box, leader: [anchor, end] }, cost });
    }
  }
  return result.sort((a, b) => a.cost - b.cost);
}

function inside(scene: LayoutScene, requests: LabelRequest[]) {
  const lists = requests.map((r) => candidates(scene, requests, r));
  if (lists.some((list) => !list.length)) return;
  let best: Placement[] | undefined;
  let minCost = Infinity;
  const chosen: Placement[] = [];
  // 最多三张标签。按代价升序联合选位，剩余分支不可能更优时提前结束。
  function search(cost: number) {
    if (chosen.length === lists.length) {
      best = chosen.slice();
      minCost = cost;
      return;
    }
    for (const candidate of lists[chosen.length]) {
      const next = cost + candidate.cost;
      if (next >= minCost) break;
      if (chosen.some((p) => conflicts(p, candidate.placement))) continue;
      chosen.push(candidate.placement);
      search(next);
      chosen.pop();
    }
  }
  search(0);
  return best;
}

function permutations(indices: number[]): number[][] {
  if (indices.length <= 1) return [indices];
  return indices.flatMap((i) => permutations(indices.filter((j) => i !== j)).map((rest) => [i, ...rest]));
}

// 底排的所有引导线止于同一高度。更高的标签从左右外沿接入，竖段始终在底排标签之外。
function above(width: number, requests: LabelRequest[]) {
  const gap = 8;
  const baseline = -16;
  let best: { placements: Placement[]; extraTop: number; crossings: number; length: number } | undefined;
  for (const order of permutations(requests.map((_, i) => i))) {
    for (const leftFirst of [true, false]) {
      const placements: Placement[] = [];
      let count = 0;
      let occupied = gap;
      for (const i of order) {
        if (occupied + requests[i].width + gap > width) break;
        occupied += requests[i].width + gap;
        count++;
      }
      let left = gap;
      let top = baseline;
      for (const i of order.slice(0, count)) {
        const { anchor, width: w, height } = requests[i];
        const x = clamp(anchor.x - w / 2, left, width - occupied + gap);
        const box = { x, y: baseline - height, width: w, height };
        placements[i] = { box, leader: [anchor, { x: clamp(anchor.x, x + gap, x + w - gap), y: baseline }] };
        left = x + w + gap;
        occupied -= w + gap;
        top = Math.min(top, box.y);
      }
      for (const [j, i] of order.slice(count).entries()) {
        const { anchor, width: w, height } = requests[i];
        const onLeft = (j === 0) === leftFirst;
        const x = onLeft ? gap / 2 : width - gap / 2;
        top -= height + gap;
        const y = top + height / 2;
        const box = { x: onLeft ? gap : width - gap - w, y: top, width: w, height };
        placements[i] = { box, leader: [anchor, { x, y: baseline }, { x, y }, { x: onLeft ? gap : width - gap, y }] };
      }
      let crossings = 0;
      let length = 0;
      for (const [i, { leader }] of placements.entries()) {
        for (const { leader: other } of placements.slice(0, i)) if (crosses(leader[0], leader[1], other[0], other[1])) crossings++;
        for (let j = 1; j < leader.length; j++) length += Math.hypot(leader[j].x - leader[j - 1].x, leader[j].y - leader[j - 1].y);
      }
      const extraTop = gap - top;
      if (!best || crossings < best.crossings || (crossings === best.crossings && (extraTop < best.extraTop || (extraTop === best.extraTop && length < best.length)))) best = { placements, extraTop, crossings, length };
      if (count === requests.length) break;
    }
  }
  return { placements: best!.placements, extraTop: best!.extraTop };
}

function pathsCross(a: Point[], b: Point[]) {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) if (crosses(a[i - 1], a[i], b[j - 1], b[j])) return true;
  }
  return false;
}

// 外置标签与负值柱可能隔着整个柱身。先沿柱端走到相邻空隙，再从图顶接入标签。
function routeBetweenBars({ bars, plot }: LayoutScene, placements: Placement[]) {
  for (const placement of placements) {
    const [anchor, end] = placement.leader;
    if (!bars.some((bar) => cuts(anchor, end, bar, -0.1))) continue;
    const own = bars.find((bar) => contains(bar, anchor, 0.01) && Math.abs(bar.x + bar.width / 2 - anchor.x) < 0.01);
    if (!own) continue;
    const y = clamp(anchor.y + (anchor.y > own.y ? 2 : -2), plot.y, plot.y + plot.height);
    const right = own.x + own.width;
    const options = [own.x - 2, right + 2].sort((a, b) => Math.abs(a - end.x) - Math.abs(b - end.x));
    for (const x of options) {
      if (x < plot.x || x > plot.x + plot.width) continue;
      const corner = { x, y };
      const top = { x, y: 0 };
      if (bars.some((bar) => (bar !== own && cuts(anchor, corner, bar, 1)) || cuts(corner, top, bar, 1.75))) continue;
      const route = [anchor, corner, top, end];
      if (placements.some((other) => other !== placement && pathsCross(route, other.leader))) continue;
      placement.leader = route.concat(placement.leader.slice(2));
      break;
    }
  }
}

/** 输入的标签须可单独容纳在画布内。外置时整图连同标签一起下移 extraTop。 */
export function layoutAnnotations(scene: LayoutScene, requests: LabelRequest[]) {
  if (requests.length > 3 || requests.some((r) => r.width + 16 > scene.width)) throw new RangeError('最多标注三个点，每张标签左右须各留 8px。');
  const placements = inside(scene, requests);
  if (placements) return { placements, extraTop: 0 };
  const external = above(scene.width, requests);
  if (scene.bars.length) routeBetweenBars(scene, external.placements);
  return external;
}
