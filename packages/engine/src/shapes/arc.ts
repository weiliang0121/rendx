import { createShape } from '@weiliang0121/rendx-shape';
import { Path } from '@weiliang0121/rendx-path';

import { Shape } from '../core';
import { ArcTransform } from '../transforms';
import { arcExtremes, boxOfPoints } from './extent';

import type { AnimationFrameState } from '../transforms';
import type { Point } from '@weiliang0121/rendx-core';

export class ArcShape extends Shape {
  command = 'path' as const;

  r: number = 1;
  startAngle: number = 0;
  endAngle: number = Math.PI * 2;
  radius: number = 1;

  transform: ArcTransform | null = null;

  from(r: number, startAngle: number, endAngle: number, radius: number) {
    this.r = r;
    this.startAngle = startAngle;
    this.endAngle = endAngle;
    this.radius = radius;
    if (this.transform) {
      this.transform.V.startAngle = startAngle;
      this.transform.V.endAngle = endAngle;
    }
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  build() {
    if (!this.needUpdate) return;
    if (!this.creator) this.creator = new Path();
    else this.creator.clear();
    const { r, startAngle, endAngle, radius } = this;
    createShape(this.creator, 'arc', { cx: 0, cy: 0, r, startAngle, endAngle, radius });
    this.d = this.creator.toString();
    this.p = null;
    this.box();
    this.needUpdate = false;
  }

  path() {
    return this.d;
  }

  box() {
    const { r, startAngle, endAngle, radius } = this;
    const points: Point[] = [];
    arcExtremes(r * radius, startAngle, endAngle, points);
    this.boundingBox = boxOfPoints(points);
    return this.boundingBox;
  }

  useTransform() {
    if (this.transform) return this;
    this.transform = new ArcTransform({ startAngle: this.startAngle, endAngle: this.endAngle });
    return this;
  }

  tick(time: number, frame?: AnimationFrameState) {
    if (this.transform) {
      this.transform.interpolate(time);
      if (frame && this.transform.active) frame.pending = true;
      if (this.transform.status === 'running' || this.transform.status === 'last') {
        const { startAngle, endAngle } = this.transform.values;
        if (startAngle !== undefined) this.startAngle = startAngle;
        if (endAngle !== undefined) this.endAngle = endAngle;
        this.needUpdate = true;
      }
    }
    return this;
  }
}
