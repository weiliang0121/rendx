import { createShape } from '@weiliang0121/rendx-shape';
import { Path } from '@weiliang0121/rendx-path';

import { Shape } from '../core';
import { boxOfCurve } from './extent';

import type { Point } from '@weiliang0121/rendx-core';

export class AreaShape extends Shape {
  command = 'path' as const;

  upperSegments: Point[][] = [];
  lowerSegments: Point[][] = [];
  curve: string = 'linear';

  options(curve: string) {
    this.curve = curve;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  from(upperSegments: Point[][], lowerSegments: Point[][]) {
    this.upperSegments = upperSegments;
    this.lowerSegments = lowerSegments;
    if (this.autoNeedUpdate) this.needUpdate = true;
  }

  build() {
    if (!this.needUpdate) return;
    if (!this.creator) this.creator = new Path();
    else this.creator.clear();
    const { upperSegments, lowerSegments, curve } = this;
    createShape(this.creator, 'segmentArea', { upperSegments, lowerSegments, curve });
    this.d = this.creator.toString();
    this.p = null;
    this.box();
    this.needUpdate = false;
  }

  path() {
    return this.d;
  }

  box() {
    const points = this.upperSegments.flat().concat(this.lowerSegments.flat());
    this.boundingBox = boxOfCurve(points, this.curve, this.d);
    return this.boundingBox;
  }
}
