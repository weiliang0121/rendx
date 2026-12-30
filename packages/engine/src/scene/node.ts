import { BoundingBox } from '@weiliang0121/rendx-bounding';
import { Graphics, Shape, Attributes } from '../core';
import { createShape } from '../shapes';

import type { ShapeMap, ShapeType } from '../shapes';
import type { Layer } from './layer';
import type { AnimationFrameState } from '../transforms';

import { isHit, isInClip } from '../core/canvas-hit';

import type { AO, Point } from '@weiliang0121/rendx-core';

/**
 * 叶子节点（type=3），场景图中的可渲染单元。
 * 每个 Node 持有一个 Shape（几何形状）和一个 Attributes（视觉属性）。
 *
 * @example
 * ```ts
 * const node = Node.create('circle', { fill: 'red', stroke: '#000' });
 * node.shape.from(100, 200, 50); // cx, cy, r
 * node.translate(10, 20);
 * scene.add(node);
 * ```
 */
export class Node<S extends Shape = Shape> extends Graphics {
  type: number = 3;

  /** Shape 注册类型名（如 'rect', 'circle' 等），序列化时使用 */
  shapeType: string = '';

  shape: S;
  attrs: Attributes;

  /**
   * 世界空间的保守包围盒（min / max 四个数）：本地包围盒按描边留出余量后，
   * 经 worldMatrix 变换得到。视口裁剪与命中预筛共用这一份，只在矩阵 / 形状 / 描边变了才重算
   * （以前裁剪每帧给每个节点重新变换四个角，命中检测则完全没有预筛）。
   *
   * 与 `getWorldBBox()` 不同：那个是几何本身的盒子（给选框这类视觉对齐用），这个故意偏大。
   *
   * 这几个字段每个节点每帧都要读，所以是普通的数字字段：不用 `#`（ES2020 目标下是 WeakMap 查找），
   * 也不用类型化数组（它的数据在对象之外，一万个节点就是一万次额外的缓存未命中）。
   */
  private _minX = 0;
  private _minY = 0;
  private _maxX = 0;
  private _maxY = 0;
  private _boundsValid = false;
  /** 算出包围盒时的输入：worldMatrix 的版本号与本地包围盒对象，用来判断要不要重算 */
  private _boundsVersion = -1;
  private _boundsBox: BoundingBox | null = null;

  /**
   * 创建指定类型的节点（推荐使用此工厂方法而非直接 new）
   *
   * 类型名必须与 `shapes/shape.ts` 里的注册表一致，当前共 14 种：
   * `text` `circle` `rect` `line` `path` `curve` `area` `polygon`
   * `sector` `arc` `symbol` `round` `rectBuffer` `image`
   *
   * 返回的节点带着具体的形状类型：`Node.create('circle').shape` 是 `CircleShape`，
   * `shape.from(cx, cy, r)` 少传、多传、传错类型都过不了编译；形状名拼错同理。
   * 类型名来自运行时数据（反序列化、配置）时，先收窄成 `ShapeType` 再传进来。
   *
   * @param type - 形状类型名（注册表键，大小写敏感）
   * @param values - 视觉属性（fill/stroke/opacity/fontSize 等）
   */
  static create<K extends ShapeType>(type: K, values: AO = {}): Node<ShapeMap[K]> {
    const shape = createShape(type);
    const attrs = new Attributes().from(values);
    // 泛型索引 `ShapeMap[K]` 在这里收不窄到 Shape 的约束，工厂内部转一次；对外的返回类型是准的
    const node = new Node(shape as Shape, attrs) as unknown as Node<ShapeMap[K]>;
    node.shapeType = type;
    return node;
  }

  constructor(shape: S, attrs: Attributes) {
    super();
    this.shape = shape;
    this.attrs = attrs;
  }

  tick(time: number, frame?: AnimationFrameState) {
    if (!this.ownDisplay) return;
    this.shape.tick(time, frame);
    this.attrs.tick(time, frame);
    super.tick(time, frame);
  }

  update() {
    if (!this.ownDisplay) return;
    super.update();
    this.shape.setAttrs(this.attrs.values, this.attrs.needUpdate);
    // 形状或属性（描边宽度）这一帧变过，世界包围盒就得重算——标记在 build / update 里会被清掉，先记下来
    const changed = this.shape.needUpdate || this.attrs.needUpdate;
    this.shape.build();
    this.attrs.setBox(this.shape.boundingBox);
    this.attrs.update();
    this._refreshBounds(changed);
  }

  /**
   * 描边向包围盒外凸出的最大距离（本地单位）。
   * 圆角 / 斜角连接与方头线帽不超过 √2 × 半宽；路径的斜接尖角最多到 miterLimit × 半宽。
   */
  private _strokePad(): number {
    const { stroke, strokeWidth, strokeLinejoin, strokeMiterlimit } = this.attrs.values;
    if (!stroke || stroke === 'none') return 0;
    const half = (typeof strokeWidth === 'number' && strokeWidth > 0 && Number.isFinite(strokeWidth) ? strokeWidth : 1) / 2;
    const mitered = this.shape.command === 'path' && strokeLinejoin !== 'round' && strokeLinejoin !== 'bevel';
    const limit = typeof strokeMiterlimit === 'number' && strokeMiterlimit > 0 && Number.isFinite(strokeMiterlimit) ? strokeMiterlimit : 10;
    return half * (mitered ? Math.max(Math.SQRT2, limit) : Math.SQRT2);
  }

  private _refreshBounds(changed: boolean) {
    const bb = this.shape.boundingBox;
    // 快路径：形状、属性、矩阵都没变，上一次算的还作数（绝大多数节点、绝大多数帧走这里）
    if (!changed && bb === this._boundsBox && this._boundsVersion === this.worldMatrixVersion) return;

    // 更新前仍有上一帧的描边范围。手动 node.update() 也要通知图层。
    let layer = this.parent;
    while (layer && layer.type !== 4) layer = layer.parent;
    if (layer) (layer as Layer).invalidateBounds(this);

    this._boundsVersion = this.worldMatrixVersion;
    this._boundsBox = bb;
    // 没有可用的包围盒（未测量的文本、水平 / 垂直的线……）：不裁剪、不预筛，按老路走
    if (!bb || bb.empty || !Number.isFinite(bb.width + bb.height + bb.x + bb.y)) {
      this._boundsValid = false;
      return;
    }

    const pad = this._strokePad();
    const m = this.worldMatrix;
    const x0 = bb.x - pad;
    const y0 = bb.y - pad;
    const x1 = bb.right + pad;
    const y1 = bb.bottom + pad;
    // 四个角变换后的范围：x 方向是 m0·x + m2·y + m4，两项各取极值即可（y 同理）
    const ax = m[0] * x0;
    const bx = m[0] * x1;
    const cx = m[2] * y0;
    const dx = m[2] * y1;
    const ay = m[1] * x0;
    const by = m[1] * x1;
    const cy = m[3] * y0;
    const dy = m[3] * y1;
    this._minX = Math.min(ax, bx) + Math.min(cx, dx) + m[4];
    this._minY = Math.min(ay, by) + Math.min(cy, dy) + m[5];
    this._maxX = Math.max(ax, bx) + Math.max(cx, dx) + m[4];
    this._maxY = Math.max(ay, by) + Math.max(cy, dy) + m[5];
    this._boundsValid = Number.isFinite(this._minX + this._minY + this._maxX + this._maxY);
  }

  /** @internal 写出与 hit / inViewport 一致的保守范围，避免为每次查询分配包围盒。 */
  writeRenderBounds(out: Float64Array, offset: number): boolean {
    if (!this._boundsValid) return false;
    out[offset] = this._minX;
    out[offset + 1] = this._minY;
    out[offset + 2] = this._maxX;
    out[offset + 3] = this._maxY;
    return true;
  }

  /**
   * 是否可能落在 `[0, width] × [0, height]` 的视口里（视口裁剪用）。
   * 没有可用包围盒的节点一律算「在」——宁可多画，不能漏画。
   */
  inViewport(width: number, height: number): boolean {
    if (!this._boundsValid) return true;
    return this._maxX > 0 && this._minX < width && this._maxY > 0 && this._minY < height;
  }

  sign() {
    return super.sign() || (this.ownDisplay && (this.shape.needUpdate || this.attrs.needUpdate));
  }

  /**
   * 计算节点在世界坐标系中的轴对齐包围盒 (AABB)。
   * 通过 worldMatrix 变换本地 boundingBox 的四个角点,
   * 返回变换后的包围盒。若本地包围盒不可用，返回 null。
   */
  getWorldBBox(): BoundingBox | null {
    const bb = this.shape.boundingBox;
    if (!bb || bb.empty) return null;

    const m = this.worldMatrix;
    const x0 = bb.x,
      y0 = bb.y,
      x1 = bb.right,
      y1 = bb.bottom;

    // 变换四角点，求世界空间 AABB
    let wx: number, wy: number;
    let minX: number, maxX: number, minY: number, maxY: number;

    wx = m[0] * x0 + m[2] * y0 + m[4];
    wy = m[1] * x0 + m[3] * y0 + m[5];
    minX = maxX = wx;
    minY = maxY = wy;

    wx = m[0] * x1 + m[2] * y0 + m[4];
    wy = m[1] * x1 + m[3] * y0 + m[5];
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;

    wx = m[0] * x1 + m[2] * y1 + m[4];
    wy = m[1] * x1 + m[3] * y1 + m[5];
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;

    wx = m[0] * x0 + m[2] * y1 + m[4];
    wy = m[1] * x0 + m[3] * y1 + m[5];
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
    if (wy < minY) minY = wy;
    if (wy > maxY) maxY = wy;

    return BoundingBox.fromPoints(minX, minY, maxX, maxY);
  }

  /**
   * 命中检测：将屏幕坐标通过逆世界矩阵变换为本地坐标，然后检测是否命中。
   *
   * 不可见的节点不参与命中——`visible=false` 的语义是「没画出来」，
   * 能点到一个看不见的东西只会让调用方困惑（`display` 与 `pointerEvents` 原本就拦了）。
   *
   * @param point - 画布像素坐标 [x, y]
   * @returns 命中时返回自身，否则 undefined
   */
  hit(point: Point) {
    if (!this.renderable() || !this.pointerEvents) return;
    // 预筛：点不在世界包围盒里就不可能命中，省掉求逆、坐标变换和 isPointInPath
    if (this._boundsValid) {
      const x = point[0];
      const y = point[1];
      if (x < this._minX || x > this._maxX || y < this._minY || y > this._maxY) return;
    }
    const local = this.worldToLocal(point);
    if (!local) return;
    const clip = this.attrs.clipPath;
    if (clip && this.attrs.values.clipPath === `url(#${clip.id})` && !isInClip(clip, local)) return;
    let flag = this.shape.hit(local);
    const { type, command } = this.shape;
    if (type === 0 && (command === 'path' || command === 'line')) {
      const { fill, stroke } = this.attrs.values;
      flag = isHit(this.shape.path2d(), local, fill, stroke, this.attrs.values);
    }
    return flag ? this : undefined;
  }
}
