import { Path } from '@weiliang0121/rendx-path';

import { BaseTransform } from './base';

import type { BoundingBox } from '@weiliang0121/rendx-bounding';
import type { ClipPath } from '@weiliang0121/rendx-core';

/** 揭露动画在延迟的首帧写入零面积裁剪，终帧移除裁剪。 */
export class ClipBoxTransform extends BaseTransform {
  type: 'lr' | 'rl' | 'tb' | 'bt' | undefined = undefined;
  boundingBox: BoundingBox | null = null;
  clipPath: ClipPath;
  #path: Path | null = null;

  private readonly _commit?: (clip: ClipPath | undefined) => void;

  constructor(clipPath: ClipPath, commit?: (clip: ClipPath | undefined) => void) {
    super();
    this._commit = commit;
    this.clipPath = clipPath;
  }

  direction(type: 'lr' | 'rl' | 'tb' | 'bt') {
    this.type = type;
    return this;
  }

  box(box: BoundingBox) {
    this.start();
    this.boundingBox = box;
    return this;
  }

  // 保留原有的终值展示窗口，再移除裁剪。
  protected override _hold = 16;

  override get active() {
    return this.boundingBox !== null && super.active;
  }

  protected apply(t: number) {
    if (!this.boundingBox) return;
    if (!this.#path) this.#path = new Path();
    else this.#path.clear();
    const { x, y, width, height } = this.boundingBox;
    const x0 = x,
      y0 = y,
      x1 = x + width,
      y1 = y + height;
    if (this.type === 'lr') {
      const px = x0 + (x1 - x0) * t;
      this.#path.M(px, y0);
      this.#path.L(px, y1);
      this.#path.L(x0, y1);
      this.#path.L(x0, y0);
      this.#path.Z();
    } else if (this.type === 'rl') {
      const px = x1 + (x0 - x1) * t;
      this.#path.M(px, y1);
      this.#path.L(px, y0);
      this.#path.L(x1, y0);
      this.#path.L(x1, y1);
      this.#path.Z();
    } else if (this.type === 'tb') {
      const py = y0 + (y1 - y0) * t;
      this.#path.M(x0, py);
      this.#path.L(x1, py);
      this.#path.L(x1, y0);
      this.#path.L(x0, y0);
      this.#path.Z();
    } else if (this.type === 'bt') {
      const py = y1 + (y0 - y1) * t;
      this.#path.M(x1, py);
      this.#path.L(x0, py);
      this.#path.L(x0, y1);
      this.#path.L(x1, y1);
      this.#path.Z();
    }
    this.clipPath.path = this.#path.toString();
    this._commit?.(this.clipPath);
  }

  protected override wait() {
    if (this.status !== 'start') return super.wait();
    this.status = 'init';
    this.apply(0);
  }

  protected override last() {
    this.status = 'clear';
    if (this._commit) this._commit(undefined);
    else this.apply(1);
  }
}
