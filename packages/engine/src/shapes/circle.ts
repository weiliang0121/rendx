import { BoundingBox } from '@weiliang0121/rendx-bounding';

import { Shape } from '../core';

import { Point } from '@weiliang0121/rendx-core';

/** 圆形形状，用于 Scene Graph 中的圆形节点 */
export class CircleShape extends Shape {
  command = 'circle' as const;

  cx: number = 0;
  cy: number = 0;
  r: number = 1;

  /**
   * 设置圆形参数。
   * 修改参数就把 `needUpdate` 标记回去——`build()` 只在标记为脏时重算包围盒，
   * 不标记的话 bbox 会停在上一组参数上（命中、裁剪、getWorldBBox 就全错了）。
   * @param cx - 圆心 X
   * @param cy - 圆心 Y
   * @param r - 半径
   */
  from(cx: number, cy: number, r: number) {
    this.cx = cx;
    this.cy = cy;
    this.r = r;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  hit(point: Point) {
    const dx = point[0] - this.cx;
    const dy = point[1] - this.cy;
    return Math.sqrt(dx * dx + dy * dy) <= this.r;
  }

  box() {
    const { cx, cy, r } = this;
    this.boundingBox = BoundingBox.fromPoints(cx - r, cy - r, cx + r, cy + r);
    return this.boundingBox;
  }
}
