import { uid8, isNil } from '@weiliang0121/rendx-core';

import { AttributeTransform, ClipBoxTransform } from '../transforms';
import type { AnimationFrameState } from '../transforms';

import type { BoundingBox } from '@weiliang0121/rendx-bounding';
import type { ClipPath, GradientOptions, AO } from '@weiliang0121/rendx-core';

/**
 * 视觉属性容器，管理 fill/stroke/opacity/fontSize 等渲染属性。
 * 支持属性动画（AttributeTransform）和裁剪动画（ClipBoxTransform）。
 */
export class Attributes {
  uid: string = uid8();

  name: string = '';
  values: AO = {};
  gradientOptions: GradientOptions | undefined;
  clipPath: ClipPath | undefined;
  autoNeedUpdate: boolean = true;
  needUpdate: boolean = true;

  transform: AttributeTransform | null = null;
  clipBoxTransform: ClipBoxTransform | null = null;

  #boundingBox: BoundingBox | null = null;
  #autoRegion: GradientOptions['region'];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  set(key: string, value: any) {
    this.values[key] = value;
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  get(key: string) {
    return this.values[key];
  }

  /** 浅拷贝并替换全部属性，避免共享初始样式的节点互相改写。 */
  from(attrs: AO) {
    this.values = { ...attrs };
    if (this.transform) this.transform.V = this.values;
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  /** 合并属性（保留已有值，追加新值） */
  merge(attrs: AO) {
    Object.entries(attrs ?? {}).forEach(([key, value]) => (this.values[key] = value));
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  /** 关联渐变配置 */
  gradient(gradientOptions: GradientOptions) {
    // 派生区域属于当前节点，不能写回可能被其他节点复用的输入对象。
    this.gradientOptions = { ...gradientOptions, id: gradientOptions.id ?? this.uid };
    this.#autoRegion = undefined;
    this.values.fill = `url(#${this.gradientOptions.id})`;
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  /** 关联裁剪路径 */
  clip(clipPath: ClipPath) {
    this.clipPath = clipPath;
    if (isNil(this.clipPath.id)) this.clipPath.id = this.uid;
    this.values.clipPath = `url(#${this.clipPath.id})`;
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  /**
   * 解除裁剪。
   *
   * `clip()` 只能加不能减：裁剪是“这个节点额外带了一份引用”，关掉时必须把引用和值一起清掉，
   * 只删 `values.clipPath` 会留下悬空的 `clipPath` 字段，下一帧又被别的路径认领。
   */
  unclip() {
    if (!this.clipPath && !('clipPath' in this.values)) return this;
    this.clipPath = undefined;
    delete this.values.clipPath;
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  setBox(box: BoundingBox) {
    this.#boundingBox = box;
    return this;
  }

  /** 启用属性动画（可对 opacity/fill/stroke 等做插值动画） */
  useTransform() {
    if (this.transform) return this;
    this.transform = new AttributeTransform(this.values);
    return this;
  }

  /** 启用裁剪框动画（lr/rl/tb/bt 方向的揭露动效） */
  useClipBoxTransform() {
    if (this.clipBoxTransform) return this;
    this.clip({ id: this.uid, path: '' });
    this.set('clipPath', `url(#${this.uid})`);
    this.clipBoxTransform = new ClipBoxTransform(this.clipPath!);
    return this;
  }

  tick(time: number, frame?: AnimationFrameState) {
    if (this.transform) {
      this.transform.interpolate(time);
      if (frame && this.transform.active) frame.pending = true;
      if (this.transform.status === 'running' || this.transform.status === 'last') this.needUpdate = true;
    }

    if (this.clipBoxTransform) {
      this.clipBoxTransform.interpolate(time);
      if (frame && this.clipBoxTransform.boundingBox && this.clipBoxTransform.active) frame.pending = true;
      const { status } = this.clipBoxTransform;
      if (status === 'init' || status === 'running') this.needUpdate = true;
      if (status === 'clear') {
        this.clipPath = undefined;
        delete this.values.clipPath;
        this.needUpdate = true;
      }
    }

    return this;
  }

  /** 快照只保存显式指定的区域，自动区域在恢复后的首次绘制时重算。 */
  get hasAutoGradientRegion() {
    return this.#autoRegion !== undefined && this.gradientOptions?.region === this.#autoRegion;
  }

  #updateBoundingBoxForGradient() {
    if (!this.#boundingBox || !this.gradientOptions) return;
    const { region } = this.gradientOptions;
    if (region && !this.hasAutoGradientRegion) return;
    const { x, y, width, height } = this.#boundingBox;
    if (region && region[0] === x && region[1] === y && region[2] === width && region[3] === height) return;
    this.#autoRegion = [x, y, width, height];
    this.gradientOptions.region = this.#autoRegion;
  }

  update() {
    // shape.from() 只标记几何变化，不会置脏 attrs。
    if (this.gradientOptions) this.#updateBoundingBoxForGradient();
    if (!this.needUpdate) return;
    this.needUpdate = false;
  }

  clear() {
    this.values = {};
    this.gradientOptions = undefined;
    this.#autoRegion = undefined;
    this.clipPath = undefined;
    return this;
  }

  dispose() {
    this.clear();
  }
}
