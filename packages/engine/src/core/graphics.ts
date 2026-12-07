import {mat2d, vec2} from 'gl-matrix';

import {uid8, uniqueArray, isNil} from 'rendx-core';

import {GraphicsTransform} from '../transforms';
import {EventTarget} from '../events/target';

import type {AO, GF, Mat2d} from 'rendx-core';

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

  visible: boolean = true;
  display: boolean = true;
  pointerEvents: boolean = true;
  // 决定是否收到父级的影响
  autoVisible: boolean = true;
  autoDisplay: boolean = true;
  autoPointerEvents: boolean = true;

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
   * `setMatrix()` 写入的基准矩阵。TRS 在它之上叠加，见 `#updateMat2d()`。
   * 用途：视口映射这类「不是靠 translate/rotate/scale 表达」的变换。
   */
  #baseMatrix: mat2d | null = null;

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

  setVisible(visible: boolean, bySelf: boolean = true) {
    if (!bySelf && !this.autoVisible) return this;
    this.visible = visible;
    if (bySelf) this.autoVisible = false;
    if (this.children.length) {
      for (let i = 0; i < this.children.length; i++) {
        this.children[i].setVisible(visible, false);
      }
    }
    this.setDirty(true);
    return this;
  }

  setDisplay(display: boolean, bySelf: boolean = true) {
    if (!bySelf && !this.autoDisplay) return this;
    this.display = display;
    if (bySelf) this.autoDisplay = false;
    if (this.children.length) {
      for (let i = 0; i < this.children.length; i++) {
        this.children[i].setDisplay(display, false);
      }
    }
    this.setDirty(true);
    return this;
  }

  setPointerEvents(pointerEvents: boolean, bySelf: boolean = true) {
    if (!bySelf && !this.autoPointerEvents) return this;
    this.pointerEvents = pointerEvents;
    if (bySelf) this.autoPointerEvents = false;
    if (this.children.length) {
      for (let i = 0; i < this.children.length; i++) {
        this.children[i].setPointerEvents(pointerEvents, false);
      }
    }
    return this;
  }

  setDirty(dirty: boolean) {
    this.dirty = dirty;
    if (this.parent && this.dirty) this.parent.setDirty(this.dirty);
    if (!this.dirty) this.children.forEach(child => child.setDirty(this.dirty));
    return this;
  }

  #removeFromNameMap(g: Graphics) {
    // 同名只可能指向一个节点，但仍要比一次身份：改名时旧名字可能已经被别的节点占用
    if (this.#nameMap.get(g.name) === g) this.#nameMap.delete(g.name);
  }

  /**
   * 将父节点的可继承状态（visible / display / pointerEvents）传播给新增子节点。
   * 模拟 DOM 中 CSS 继承属性的行为：
   * - 父级 pointer-events: none → 子级默认继承 none，除非子级显式覆盖
   * - 父级 visibility: hidden → 同上
   * - 父级 display: none → 整棵子树不渲染
   *
   * 使用 bySelf=false 调用，尊重子节点的 autoX 标记：
   * - autoX=true（默认）→ 接受父级值
   * - autoX=false（子节点显式设置过）→ 保持自身值不变
   */
  #inheritState(child: Graphics) {
    if (!this.visible) child.setVisible(false, false);
    if (!this.display) child.setDisplay(false, false);
    if (!this.pointerEvents) child.setPointerEvents(false, false);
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
    if (child.parent) child.parent.remove(child);
    child.parent = this;
    if (index === undefined || index < 0 || index >= this.children.length) this.children.push(child);
    else this.children.splice(index, 0, child);
    if (this.#nameMap.has(child.name)) throw new Error(`The name "${child.name}" is already used.`);
    if (child.name) this.#nameMap.set(child.name, child);
    this.#inheritState(child);
    // 换了父节点 = 换了一条变换链，之前算出来的 worldMatrix 对新父级不成立
    child.worldMatrixNeedUpdate = true;
    this.setDirty(true);
    return this;
  }

  unshift(child: Graphics) {
    if (child.parent) child.parent.remove(child);
    child.parent = this;
    this.children.unshift(child);
    // 与 add() 同一条规矩：进来就登记进名称索引（之前这里只删不登记，unshift 之后 find() 永远拿不到）
    if (this.#nameMap.has(child.name)) throw new Error(`The name "${child.name}" is already used.`);
    if (child.name) this.#nameMap.set(child.name, child);
    this.#inheritState(child);
    child.worldMatrixNeedUpdate = true;
    this.setDirty(true);
    return this;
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
    this.children.forEach(child => (child.parent = null));
    this.children = [];
    this.#nameMap.clear();
    this.setDirty(true);
    return this;
  }

  is(name: string) {
    return this.name === name;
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
   * 设置本地矩阵，作为 TRS 的基准（之后的 translate/scale 在它之上叠加）。
   *
   * 这里刻意不动 `needUpdate`：它表示「local matrix 需要由 TRS 重算」，而传进来的矩阵
   * 已经算好了。写成 `this.needUpdate = needUpdate` 会让下一次 `update()` 把矩阵按
   * TRS（默认全零/单位）重算一遍，等于丢掉这次设置——之前 viewport 映射就是这样静默失效的。
   *
   * @param matrix - [a, b, c, d, e, f] 2x3 仿射矩阵
   * @param needUpdate - 是否触发世界矩阵更新（默认 true）
   */
  setMatrix(matrix: Mat2d, needUpdate: boolean = true) {
    this.#baseMatrix = mat2d.fromValues(...matrix);
    this.matrix = mat2d.fromValues(...matrix);
    this.needUpdate = false;
    this.worldMatrixNeedUpdate = needUpdate;
    return this;
  }

  setWorldMatrix(matrix: Mat2d, needUpdate: boolean = true) {
    this.worldMatrix = mat2d.fromValues(...matrix);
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

  translateX(tx: number) {
    this._translate[0] += tx;
    if (this.transform) this.transform.V.tx = this._translate[0];
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  translateY(ty: number) {
    this._translate[1] += ty;
    if (this.transform) this.transform.V.ty = this._translate[1];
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

  rotateZ(radian: number) {
    this._rotate += radian;
    if (this.transform) this.transform.V.rotate = this._rotate;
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

  scaleX(sx: number) {
    this._scale[0] *= sx;
    if (this.transform) this.transform.V.sx = this._scale[0];
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  scaleY(sy: number) {
    this._scale[1] *= sy;
    if (this.transform) this.transform.V.sy = this._scale[1];
    if (this.autoNeedUpdate) this.needUpdate = true;
    return this;
  }

  scaleXY(sx: number, sy: number) {
    this._scale[0] *= sx;
    this._scale[1] *= sy;
    if (this.transform) {
      this.transform.V.sx = this._scale[0];
      this.transform.V.sy = this._scale[1];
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
    this.transform = new GraphicsTransform({tx, ty, sx, sy, rotate});
    return this;
  }

  renderable() {
    return this.visible && this.display;
  }

  /** 检查是否需要重绘（自身或子树有脏标记/更新标记） */
  sign(): boolean {
    if (this.dirty) return true;
    if (!this.display) return false;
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

  tick(time: number) {
    if (!this.display) return;
    if (this.transform) {
      this.transform.interpolate(time);
      if (this.transform.status === 'running' || this.transform.status === 'last') {
        const {tx, ty, sx, sy, rotate} = this.transform.values;
        if (!isNil(tx) && !isNil(ty)) this.translate(tx, ty);
        if (!isNil(rotate)) this.rotate(rotate);
        if (!isNil(sx) && !isNil(sy)) this.scale(sx, sy);
      }
    }

    for (let i = 0; i < this.children.length; i++) {
      this.children[i].tick(time);
    }
  }

  update() {
    if (!this.display) return;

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
