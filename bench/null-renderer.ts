/**
 * 基准用的空渲染后端：满足 IGraphicsRenderer 的形状，但所有绘制都空实现。
 * 这样基准只度量引擎自身的开销（矩阵、脏标记、裁剪、命令派发），
 * 不受真实 Canvas 光栅化 / 机器 GPU 差异影响，也能在 happy-dom 下运行。
 */
export class NullRenderer {
  #el = document.createElement('canvas');
  #size = { width: 1920, height: 1080 };

  /** 本轮 clear 之后真正下发的绘制命令数，便于断言基准确实画了东西 */
  draws = 0;

  get el() {
    return this.#el;
  }

  getSize() {
    return this.#size;
  }

  resize(size: { width: number; height: number }) {
    this.#size = size;
  }

  dispose() {}

  clear() {
    this.draws = 0;
  }

  save() {}

  restore() {}

  translate() {}

  rotate() {}

  scale() {}

  setTransform() {}

  setAttributes() {}

  rect() {
    this.draws++;
  }

  line() {
    this.draws++;
  }

  circle() {
    this.draws++;
  }

  text() {
    this.draws++;
  }

  path() {
    this.draws++;
  }

  image() {
    this.draws++;
  }

  clipPath() {}

  gradient() {}
}
