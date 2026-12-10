import { pathBBox } from '@weiliang0121/rendx-path';
import { extent } from '@weiliang0121/rendx-core';
import { BoundingBox } from '@weiliang0121/rendx-bounding';

import type { Point } from '@weiliang0121/rendx-core';

const QUARTER = Math.PI / 2;

/**
 * 把半径 r 的圆弧 [start, end] 的极值点收进 out：两个端点，加上弧扫过的每个坐标轴方向
 * （0、π/2、π、3π/2 …）。角度不限范围——负角、超过一圈都按实际扫过的区间算。
 *
 * 只取端点（或再加一个中点）不够：四分之一圆以上的弧，最外侧的点在轴方向上，不在端点上。
 */
export function arcExtremes(r: number, start: number, end: number, out: Point[]) {
  const a0 = Math.min(start, end);
  const a1 = Math.max(start, end);
  out.push([r * Math.cos(a0), r * Math.sin(a0)], [r * Math.cos(a1), r * Math.sin(a1)]);
  // 扫过整圈之后再多转也不会出现新的极值
  const last = Math.min(a1, a0 + 2 * Math.PI);
  for (let k = Math.ceil(a0 / QUARTER); k * QUARTER <= last; k++) {
    out.push([r * Math.cos(k * QUARTER), r * Math.sin(k * QUARTER)]);
  }
}

/** 一组点的包围盒 */
export function boxOfPoints(points: Point[]): BoundingBox {
  const [x0, x1] = extent(points.map(([x]) => x));
  const [y0, y1] = extent(points.map(([, y]) => y));
  return BoundingBox.fromPoints(x0, y0, x1, y1);
}

/**
 * 经过曲线插值的点集的包围盒。
 *
 * `linear` 下曲线就是折线，点集的范围就是精确范围。其余插值（natural / cardinal / catmull-rom …）
 * 画出来的曲线会越过数据点，点集范围比实际图形小——这时改用生成出来的路径：
 * `pathBBox` 把贝塞尔的控制点一并计入，控制点的凸包一定包住曲线。
 */
export function boxOfCurve(points: Point[], curve: string, d: string): BoundingBox {
  if (curve !== 'linear') {
    const box = pathBBox(d);
    if (box) return BoundingBox.fromPoints(box[0], box[1], box[2], box[3]);
  }
  return boxOfPoints(points);
}
