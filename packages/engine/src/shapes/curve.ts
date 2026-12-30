import { createShape } from '@weiliang0121/rendx-shape';
import { Path } from '@weiliang0121/rendx-path';

import { Shape } from '../core';
import { boxOfCurve } from './extent';

import type { Point } from '@weiliang0121/rendx-core';

export class CurveShape extends Shape {
  command = 'path' as const;

  segments: Point[][] = [];
  curve: string = 'linear';
  closed: boolean = false;

  options(curve: string, closed: boolean) {
    this.curve = curve;
    this.closed = closed;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  from(segments: Point[][]) {
    this.segments = segments;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  build() {
    if (!this.needUpdate) return;
    if (!this.creator) this.creator = new Path();
    else this.creator.clear();
    const { segments, curve, closed } = this;
    createShape(this.creator, 'segmentLine', { segments, curve, closed });
    this.d = this.creator.toString();
    this.p = null;
    this.box();
    this.needUpdate = false;
  }

  path() {
    return this.d;
  }

  box() {
    this.boundingBox = boxOfCurve(this.segments.flat(), this.curve, this.d);
    return this.boundingBox;
  }
}
