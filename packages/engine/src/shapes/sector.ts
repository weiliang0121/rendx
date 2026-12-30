import { createShape } from '@weiliang0121/rendx-shape';
import { Path } from '@weiliang0121/rendx-path';

import { Shape } from '../core';
import { SectorTransform } from '../transforms';
import { arcExtremes, boxOfPoints } from './extent';

import type { AnimationFrameState } from '../transforms';
import type { Point } from '@weiliang0121/rendx-core';

export class SectorShape extends Shape {
  command = 'path' as const;

  r: number = 1;
  startAngle: number = 0;
  endAngle: number = Math.PI * 2;
  padAngle: number | undefined = undefined;
  innerRadius: number = 0;
  outerRadius: number = 1;
  rc: number | number[] | undefined = undefined;

  transform: SectorTransform | null = null;

  options(rc: number | number[] | undefined) {
    this.rc = rc;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  from(r: number, startAngle: number, endAngle: number, innerRadius: number, outerRadius: number, padAngle?: number) {
    this.r = r;
    this.startAngle = startAngle;
    this.endAngle = endAngle;
    this.innerRadius = innerRadius;
    this.outerRadius = outerRadius;
    this.padAngle = padAngle;
    if (this.transform) {
      this.transform.V.startAngle = startAngle;
      this.transform.V.endAngle = endAngle;
      this.transform.V.innerRadius = innerRadius;
      this.transform.V.outerRadius = outerRadius;
    }
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  build() {
    if (!this.needUpdate) return;
    if (!this.creator) this.creator = new Path();
    else this.creator.clear();
    const { r, startAngle, endAngle, innerRadius, outerRadius, padAngle, rc } = this;
    createShape(this.creator, 'sector', { cx: 0, cy: 0, r, startAngle, endAngle, innerRadius, outerRadius, padAngle, rc });
    this.d = this.creator.toString();
    this.p = null;
    this.box();
    this.needUpdate = false;
  }

  path() {
    return this.d;
  }

  box() {
    const { r, startAngle, endAngle, innerRadius, outerRadius } = this;
    const points: Point[] = [[0, 0]];
    arcExtremes(outerRadius * r, startAngle, endAngle, points);
    arcExtremes(innerRadius * r, startAngle, endAngle, points);
    this.boundingBox = boxOfPoints(points);
    return this.boundingBox;
  }

  useTransform() {
    if (this.transform) return this;
    const { startAngle, endAngle, innerRadius, outerRadius } = this;
    this.transform = new SectorTransform({ startAngle, endAngle, innerRadius, outerRadius });
    return this;
  }

  tick(time: number, frame?: AnimationFrameState) {
    if (this.transform) {
      this.transform.interpolate(time);
      if (frame && this.transform.active) frame.pending = true;
      if (this.transform.status === 'running' || this.transform.status === 'last') {
        const { startAngle, endAngle, innerRadius, outerRadius } = this.transform.values;
        if (startAngle !== undefined) this.startAngle = startAngle;
        if (endAngle !== undefined) this.endAngle = endAngle;
        if (innerRadius !== undefined) this.innerRadius = innerRadius;
        if (outerRadius !== undefined) this.outerRadius = outerRadius;
        this.needUpdate = true;
      }
    }
    return this;
  }
}
