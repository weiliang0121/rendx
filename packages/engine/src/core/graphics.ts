import { mat2d, vec2 } from 'gl-matrix';

import { uid8, uniqueArray, isNil } from '@weiliang0121/rendx-core';

import { GraphicsTransform } from '../transforms';
import type { AnimationFrameState } from '../transforms';
import { EventTarget } from '../events/target';

import type { AO, GF, Mat2d, Point } from '@weiliang0121/rendx-core';

function transformPoint(matrix: mat2d, [x, y]: Point): Point {
  return [matrix[0] * x + matrix[2] * y + matrix[4], matrix[1] * x + matrix[3] * y + matrix[5]];
}

/**
 * 场景图所有节点的基类。提供树操作、变换、脏标记、动画驱动等核心能力。
 * type 编号：0=Graphics 基类，1=Scene，2=Group，3=Node，4=Layer
 */
export class Graphics extends EventTarget {
  type: number = 0;
  uid: string = uid8();

  name: string = '';
  className: string = '';

  parent: Graphics | null = null;
  children: Graphics[] = [];

  #nameMap: Map<string, Graphics> = new Map();

  z: number = 0;

  /**
   * 三个可继承状态的「自己这一层」的值。对外读到的 `visible` / `display` / `pointerEvents`
   * 是沿父链**求**出来的有效值，不是父级写进来的副本：
   *
   * - `visible` / `pointerEvents`：`null` = 跟随父级；写了布尔值就是显式覆盖
   *   （与 CSS 的 `visibility` / `pointer-events` 同一套规矩，子级可以在隐藏的父级下单独显示）
   * - `display`：任何一级为 `false`，整棵子树都不参与渲染（CSS 的 `display: none`，子级覆盖不了）
   *
   * 之前是父级把值「推」给子级再配三个 `autoX` 标记：节点换父级后带着旧父级的值走，
   * 显式设置过一次就再也回不到「跟随」。求值没有副本，也就没有同步问题。
   */
  // 这三个故意不用 `#` 私有字段：构建目标是 ES2020，`#x` 会被降级成 WeakMap 查找，
  // 而它们在每个节点、每一帧的遍历里都要读（renderable / sign / tick / update）。
  private _visible: boolean | null = null;
  private _display: boolean = true;
  private _pointerEvents: boolean | null = null;

  /** 有效可见性（沿父链求值）。赋值等同 `setVisible()` */
  get visible(): boolean {
    if (this._visible !== null) return this._visible;
    for (let g = this.parent; g; g = g.parent) {
      if (g._visible !== null) return g._visible;
    }
    return true;
  }

  set visible(visible: boolean) {
    this.setVisible(visible);
  }

  /** 有效 display：自己与所有祖先都为 true 才是 true。赋值等同 `setDisplay()` */
  get display(): boolean {
    if (!this._display) return false;
    for (let g = this.parent; g; g = g.parent) {
      if (!g._display) return false;
    }
    return true;
  }

  set display(display: boolean) {
    this.setDisplay(display);
  }

  /** 有效 pointerEvents（沿父链求值）。赋值等同 `setPointerEvents()` */
  get pointerEvents(): boolean {
    if (this._pointerEvents !== null) return this._pointerEvents;
    for (let g = this.parent; g; g = g.parent) {
      if (g._pointerEvents !== null) return g._pointerEvents;
    }
    return true;
  }

  set pointerEvents(pointerEvents: boolean) {
    this.setPointerEvents(pointerEvents);
  }

  /** 自己这一层显式设置的可见性；`null` = 跟随父级（序列化存的是它，不是有效值） */
  get ownVisible(): boolean | null {
    return this._visible;
  }

  /** 自己这一层的 display（不看祖先）。自顶向下的遍历用它：祖先已经在上一层判过了 */
  get ownDisplay(): boolean {
    return this._display;
  }

  /** 自己这一层显式设置的 pointerEvents；`null` = 跟随父级 */
  get ownPointerEvents(): boolean | null {
    return this._pointerEvents;
  }

  autoNeedUpdate: boolean = true;
  autoWorldMatrixNeedUpdate: boolean = true;
  needUpdate: boolean = true;
  worldMatrixNeedUpdate: boolean = true;

  /**
   * 独立变换：worldMatrix 不乘 parent 的 worldMatrix，直接使用自身 matrix。
   * 典型场景：selection overlay 层不跟随 Scene 的缩放平移，使用屏幕像素坐标绘制。
   */
  independentTransform: boolean = false;

  data: AO = {};

  ez: number = 0;

  dirty: boolean = true;

  #classlist: string[] = [];

  _translate: vec2 = vec2.fromValues(0, 0);
  _rotate: number = 0;
  _scale: vec2 = vec2.fromValues(1, 1);

  /** 当前平移值 [tx, ty]（只读） */
  get translation(): Readonly<vec2> {
    return this._translate;
  }

  /** 当前旋转弧度（只读） */
  get rotation(): number {
    return this._rotate;
  }

  /** 当前缩放值 [sx, sy]（只读） */
  get scaling(): Readonly<vec2> {
    return this._scale;
  }

  matrix: mat2d = mat2d.create();
  worldMatrix: mat2d = mat2d.create();

  /**
   * worldMatrix 每被改写一次就加一。依赖 worldMatrix 的缓存（节点的世界包围盒）拿它判断过没过期：
   * 比一个整数，不必把矩阵的六个数读出来逐个比。
   */
  worldMatrixVersion: number = 0;

  /**
   * `setMatrix()` 写入的基准矩阵。TRS 在它之上叠加，见 `#updateMat2d()`。
   * 用途：视口映射这类「不是靠 translate/rotate/scale 表达」的变换。
   */
  #baseMatrix: mat2d | null = null;
  #inverseVersion = -1;
  #inverse: mat2d | null = null;

  /** 显式设置的本地基准矩阵副本，尚未叠加平移、旋转和缩放。 */
  get baseMatrix(): Mat2d | null {
    const m = this.#baseMatrix;
    return m ? [m[0], m[1], m[2], m[3], m[4], m[5]] : null;
  }

  /** 按最近一次更新的世界矩阵将本地坐标转换为画布像素坐标。 */
  localToWorld(point: Point): Point {
    return transformPoint(this.worldMatrix, point);
  }

  /** 画布像素坐标转本地坐标。零缩放等不可逆变换返回 null。 */
  worldToLocal(point: Point): Point | null {
    // 成功和失败都按世界矩阵版本缓存，父级变换、直接设置世界矩阵也会使缓存失效。
    if (this.#inverseVersion !== this.worldMatrixVersion) {
      this.#inverse = mat2d.invert(this.#inverse ?? mat2d.create(), this.worldMatrix);
      this.#inverseVersion = this.worldMatrixVersion;
    }
    return this.#inverse && transformPoint(this.#inverse, point);
  }

  transform: GraphicsTransform | null = null;

  /**
   * 重命名。父节点的名称索引会跟着改——否则 `find()` 会一直返回旧名字，
   * 而新名字永远查不到（`#nameMap` 不会自己发现 `name` 字段变了）。
   */
  setName(name: string) {
    if (this.name === name) return this;
    const parent = this.parent;
    if (parent) {
      const existing = parent.#nameMap.get(name);
      if (existing && existing !== this) throw new Error(`The name "${name}" is already used.`);
      parent.#removeFromNameMap(this);
      if (name) parent.#nameMap.set(name, this);
    }
    this.name = name;
    return this;
  }

  setClassName(className: string) {
    this.className = className;
    this.#classlist = uniqueArray(className.split(' ').filter(Boolean));
    return this;
  }

  addClassName(className: string) {
    if (this.#classlist.includes(className)) return this;
    this.#classlist.push(className);
    this.className = this.#classlist.join(' ');
    return this;
  }

  hasClassName(className: string) {
    return this.#classlist.includes(className);
  }

  /**
   * 设置可见性。`null` 表示回到「跟随父级」。
   * 不可见的节点不画、也点不中，但仍然参与 tick / update（与 `display` 的区别）。
   */
  setVisible(visible: boolean | null) {
    this._visible = visible;
    this.setDirty(true);
    return this;
  }

  /** 设置 display。`false` 时整棵子树不 tick、不 update、不画、不参与命中 */
  setDisplay(display: boolean) {
    this._display = display;
    this.setDirty(true);
    return this;
  }

  /** 设置是否响应指针。`null` 表示回到「跟随父级」 */
  setPointerEvents(pointerEvents: boolean | null) {
    this._pointerEvents = pointerEvents;
    return this;
  }

  setDirty(dirty: boolean) {
    this.dirty = dirty;
    if (this.parent && this.dirty) this.parent.setDirty(this.dirty);
    if (!this.dirty) this.children.forEach((child) => child.setDirty(this.dirty));
    return this;
  }

  #removeFromNameMap(g: Graphics) {
    // 同名只可能指向一个节点，但仍要比一次身份：改名时旧名字可能已经被别的节点占用
    if (this.#nameMap.get(g.name) === g) this.#nameMap.delete(g.name);
  }

  /**
   * 添加子节点。若 child 已有 parent 会先移除。
   *
   * `index` 给「同一条层里还要维持分组顺序」的调用方用：绘制顺序就是 `children` 的顺序，
   * 晚到的节点必须插回自己那一段，一律追加到末尾会让它压到本该在它上面的东西之上。
   * 越界或负数按追加处理（不抛错：算错位置时画错顺序比抛错更难查，所以越界是明确的“放最上层”）。
   *
   * @param child - 要添加的场景图节点
   * @param index - 插入位置，缺省追加到末尾
   */
  add(child: Graphics, index?: number) {
    // 重名先查、后落结构：插进去再抛错会留下一个「已挂上、却没进名称索引」的节点——
    // 调用方看到异常以为没加成，画面上却多了一个，`find()` 还找不到它。
    this.#assertNameFree(child);
    if (child.parent) child.parent.remove(child);
    child.parent = this;
    if (index === undefined || index < 0 || index >= this.children.length) this.children.push(child);
    else this.children.splice(index, 0, child);
    if (child.name) this.#nameMap.set(child.name, child);
    // 换了父节点 = 换了一条变换链，之前算出来的 worldMatrix 对新父级不成立
    child.worldMatrixNeedUpdate = true;
    this.setDirty(true);
    return this;
  }

  unshift(child: Graphics) {
    this.#assertNameFree(child);
    if (child.parent) child.parent.remove(child);
    child.parent = this;
    this.children.unshift(child);
    // 与 add() 同一条规矩：进来就登记进名称索引（之前这里只删不登记，unshift 之后 find() 永远拿不到）
    if (child.name) this.#nameMap.set(child.name, child);
    child.worldMatrixNeedUpdate = true;
    this.setDirty(true);
    return this;
  }

  /** 名称被别的节点占了就抛错（同名的自己不算）。在动 children 之前调。 */
  #assertNameFree(child: Graphics) {
    if (!child.name) return;
    const existing = this.#nameMap.get(child.name);
    if (existing && existing !== child) throw new Error(`The name "${child.name}" is already used.`);
  }

  remove(child: Graphics) {
    const index = this.children.indexOf(child);
    if (index !== -1) {
      const node = this.children[index];
      this.children.splice(index, 1);
      this.#removeFromNameMap(node);
      node.parent = null;
      this.setDirty(true);
    }
    return this;
  }

  removeChildren() {
    this.children.forEach((child) => (child.parent = null));
    this.children = [];
    this.#nameMap.clear();
    this.setDirty(true);
    return this;
  }

  equals(target: Graphics) {
    return this.uid === target.uid;
  }

  /**
   * 按名称查找子节点
   * @param name - 节点名称
   * @param deep - 是否递归搜索子树（默认 false 仅搜索直接children）
   */
  find(name: string, deep: boolean = false) {
    let node = this.#nameMap.get(name);
    if (node) return node;
    if (deep) {
      const queue: Graphics[] = [...this.children];
      while (queue.length > 0) {
        const current = queue.shift();
        node = current!.#nameMap.get(name);
        if (node) return node;
        queue.push(...current!.children);
      }
    }
    return null;
  }

  /**
   * 按 className 查询节点列表
   * @param className - CSS 风格的类名
   * @param deep - 是否递归搜索子树
   */
  query(className: string, deep: boolean = false) {
    const result: Graphics[] = [];
    const queue: Graphics[] = [...this.children];

    while (queue.length > 0) {
      const node = queue.shift()!;
      if (node.hasClassName(className)) result.push(node);
      if (deep) queue.push(...node.children);
    }

    return result;
  }

  has(name: string, deep: boolean = false) {
    return this.find(name, deep) != null;
  }

  root(): Graphics {
    return this.parent ? this.parent.root() : this;
  }

  /** 根到当前节点的完整路径（从 root 到 this） */
  path(): Graphics[] {
    return this.parent ? this.parent.path().concat(this) : [this];
  }

  source(target: Graphics) {
    return this.path().includes(target);
  }

  /** 深度优先遍历子树，包含自身 */
  traverse(fn: GF) {
    fn(this);
    for (let i = 0; i < this.children.length; i++) {
      this.children[i].traverse(fn);
    }
  }

  /**
   * 设置层级。渲染队列按 `ez` 排序，所以改 z 必须让上层重新排队：
   * `getQueue()` 带缓存，不标脏的话新 z 要等到下一次别的原因重排才生效。
   */
  setZ(z: number) {
    this.z = z;
    if (this.parent) this.#updateEZ();
    this.setDirty(true);
    return this;
  }

  getZIndex() {
    return this.ez;
  }

  /**
   * 设置本地基准矩阵。替换基准（如视口尺寸变化）时保留已有的 TRS。
   *
   * @param matrix - [a, b, c, d, e, f] 2x3 仿射矩阵，传 null 清除基准矩阵
   * @param needUpdate - 是否触发世界矩阵更新（默认 true）
   */
  setMatrix(matrix: Mat2d | null, needUpdate: boolean = true) {
    this.#baseMatrix = matrix ? mat2d.fromValues(...matrix) : null;
    this.needUpdate = true;
    this.#updateMat2d();
    this.worldMatrixNeedUpdate = needUpdate;
    return this;
  }

  setWorldMatrix(matrix: Mat2d, needUpdate: boolean = true) {
    this.worldMatrix = mat2d.fromValues(...matrix);
    this.worldMatrixVersion += 1;
    this.worldMatrixNeedUpdate = needUpdate;
    return this;
  }

  /**
   * 设置平移
   * @param tx - X 方向平移量（像素）
   * @param ty - Y 方向平移量（像素）
   */
  translate(tx: number, ty: number) {
    this._translate = vec2.fromValues(tx, ty);
    if (this.transform) {
      this.transform.V.tx = tx;
      this.transform.V.ty = ty;
    }
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  translateXY(tx: number, ty: number) {
    this._translate[0] += tx;
    this._translate[1] += ty;
    if (this.transform) {
      this.transform.V.tx = this._translate[0];
      this.transform.V.ty = this._translate[1];
    }
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  rotate(radian: number) {
    this._rotate = radian;
    if (this.transform) this.transform.V.rotate = radian;
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  scale(sx: number, sy: number) {
    this._scale = vec2.fromValues(sx, sy);
    if (this.transform) {
      this.transform.V.sx = sx;
      this.transform.V.sy = sy;
    }
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  /** 启用几何变换动画（GraphicsTransform），可链式配置 duration/delay/easing */
  useTransform() {
    if (this.transform) return this;
    const [tx, ty] = this._translate;
    const [sx, sy] = this._scale;
    const rotate = this._rotate;
    this.transform = new GraphicsTransform({ tx, ty, sx, sy, rotate });
    return this;
  }

  /** 这个节点现在会不会被画出来：有效 display 与有效 visible 同时为 true（一趟父链走完） */
  renderable() {
    if (!this._display) return false;
    let visible = this._visible;
    for (let g = this.parent; g; g = g.parent) {
      if (!g._display) return false;
      if (visible === null) visible = g._visible;
    }
    return visible ?? true;
  }

  /** 检查是否需要重绘（自身或子树有脏标记/更新标记） */
  sign(): boolean {
    if (this.dirty) return true;
    if (!this._display) return false;
    if (this.needUpdate || this.worldMatrixNeedUpdate) return true;
    for (let i = 0; i < this.children.length; i++) if (this.children[i].sign()) return true;
    return false;
  }

  #updateMat2d() {
    if (!this.needUpdate) return;
    mat2d.identity(this.matrix);
    mat2d.translate(this.matrix, this.matrix, this._translate);
    mat2d.rotate(this.matrix, this.matrix, this._rotate);
    mat2d.scale(this.matrix, this.matrix, this._scale);
    // 有基准矩阵时（如 Scene 的 viewport 映射），TRS 是叠在它之上的场景变换
    if (this.#baseMatrix) mat2d.multiply(this.matrix, this.#baseMatrix, this.matrix);
    this.needUpdate = false;
    this.worldMatrixNeedUpdate = true;
  }

  #updateWorldMatrix() {
    if (!this.worldMatrixNeedUpdate) return;
    if (this.parent && !this.independentTransform) {
      mat2d.multiply(this.worldMatrix, this.parent.worldMatrix, this.matrix);
    } else {
      mat2d.copy(this.worldMatrix, this.matrix);
    }
    this.worldMatrixVersion += 1;
    this.worldMatrixNeedUpdate = false;
  }

  /**
   * 仅更新当前节点的 local matrix 和 world matrix，不递归子节点。
   *
   * 典型场景：Scene 的 translate/scale 被外部（如 zoom-plugin）修改后，
   * 需要在 render 前刷新 Scene 的矩阵，以便子层读取到最新的 worldMatrix。
   *
   * @returns 这一趟是否重算了矩阵。调用方（App.render / advance）据此决定要不要让
   * 子层跟着重算 worldMatrix——方法本身不递归，正是因为「要不要往下传」由调用方知道。
   */
  updateMatrix(): boolean {
    const changed = this.needUpdate || this.worldMatrixNeedUpdate;
    this.#updateMat2d();
    this.#updateWorldMatrix();
    return changed;
  }

  #updateEZ() {
    this.ez = this.parent ? this.parent.ez + this.z : this.z;
  }

  tick(time: number, frame?: AnimationFrameState) {
    if (!this._display) return;
    if (this.transform) {
      this.transform.interpolate(time);
      if (frame && this.transform.active) frame.pending = true;
      if (this.transform.status === 'running' || this.transform.status === 'last') {
        const { tx, ty, sx, sy, rotate } = this.transform.values;
        if (!isNil(tx) && !isNil(ty)) this.translate(tx, ty);
        if (!isNil(rotate)) this.rotate(rotate);
        if (!isNil(sx) && !isNil(sy)) this.scale(sx, sy);
      }
    }

    for (let i = 0; i < this.children.length; i++) {
      this.children[i].tick(time, frame);
    }
  }

  update() {
    if (!this._display) return;

    const needUpdateWorldMatrix = this.needUpdate || this.worldMatrixNeedUpdate;

    this.#updateMat2d();
    this.#updateWorldMatrix();

    this.#updateEZ();

    for (let i = 0; i < this.children.length; i++) {
      const child = this.children[i];
      // 用或、不要直接赋值：子节点自己也可能有未处理的变化（刚挂上来、刚 setMatrix），
      // 一律写成父节点的状态会把这些标记抹掉
      child.worldMatrixNeedUpdate = child.worldMatrixNeedUpdate || needUpdateWorldMatrix;
      child.update();
    }
  }

  clear() {
    this.data = {};
    this.removeChildren();
  }

  dispose() {
    this.clear();
    this.parent = null;
  }
}
