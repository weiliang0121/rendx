import { createShape } from '@weiliang0121/rendx-shape';
import { Path } from '@weiliang0121/rendx-path';

import { Shape } from '../core';
import { boxOfCurve } from './extent';

import type { Point } from '@weiliang0121/rendx-core';

export class PolygonShape extends Shape {
  command = 'path' as const;

  points: Point[] = [];
  curve: string = 'linear';
  closed: boolean = true;

  options(curve: string, closed: boolean = true) {
    this.curve = curve;
    this.closed = closed;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  from(points: Point[]) {
    this.points = points;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  build() {
    if (!this.needUpdate) return;
    if (!this.creator) this.creator = new Path();
    else this.creator.clear();
    const { points, curve, closed } = this;
    createShape(this.creator, 'line', { points, curve, closed });
    this.d = this.creator.toString();
    this.p = null;
    this.box();
    this.needUpdate = false;
  }

  path() {
    return this.d;
  }

  box() {
    this.boundingBox = boxOfCurve(this.points, this.curve, this.d);
    return this.boundingBox;
  }
}
