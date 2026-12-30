import type { App, Plugin } from '@weiliang0121/rendx-engine';

export interface GridPluginOptions {
  /** 点阵间距（px），必须是有限正数，默认 20。超过单帧点数预算时按原间距的整数倍抽样。 */
  spacing?: number;
  /** 点半径（px），默认 1 */
  dotRadius?: number;
  /** 点颜色，默认 '#d0d0d0' */
  color?: string;
  /** 层级 z-index，默认 -1（在所有渲染层下方） */
  zIndex?: number;
}

const DEFAULTS: Required<GridPluginOptions> = {
  spacing: 20,
  dotRadius: 1,
  color: '#d0d0d0',
  zIndex: -1,
};

const MAX_DOTS = 65536;

function validateSpacing(spacing: number) {
  if (!Number.isFinite(spacing) || spacing <= 0) throw new RangeError('[rendx-grid-plugin] spacing must be a finite positive number');
}

class GridPlugin implements Plugin {
  name = 'grid';

  #app: App | null = null;
  #canvas: HTMLCanvasElement | null = null;
  #ctx: CanvasRenderingContext2D | null = null;
  #options: Required<GridPluginOptions>;
  // 点阵画多大，由插件自己记着：resize(w, h) 的入参只改位图的话，
  // 位图变大了而点还按旧尺寸铺——调用方说 200×200，画出来却是 100×100
  #width = 0;
  #height = 0;

  constructor(options: GridPluginOptions = {}) {
    this.#options = { ...DEFAULTS, ...options };
    validateSpacing(this.#options.spacing);
  }

  install(app: App) {
    this.#app = app;
    const container = app.container;
    if (!container) {
      throw new Error('[rendx-grid-plugin] App must be mounted before calling use(). ' + 'Call app.mount(el) first, then app.use(gridPlugin(...)).');
    }
    this.#createCanvas(container);
    this.draw();
  }

  #createCanvas(container: HTMLDivElement) {
    // width / height 在 AppConfig 上是必填的，App 构造时由 Renderer 的默认值填满；
    // 再写 `?? 800` 是一段永远走不到的兜底
    const { width, height } = this.#app!.cfg;
    this.#width = width;
    this.#height = height;

    const canvas = document.createElement('canvas');
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    canvas.style.zIndex = String(this.#options.zIndex);
    canvas.style.pointerEvents = 'none';

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('[rendx-grid-plugin] Could not get 2d context');
    ctx.scale(ratio, ratio);

    // 取得上下文后再挂载，安装失败时容器里不留下空画布。
    container.insertBefore(canvas, container.firstChild);
    this.#canvas = canvas;
    this.#ctx = ctx;
  }

  /** 绘制点阵网格 */
  draw() {
    const ctx = this.#ctx;
    const canvas = this.#canvas;
    if (!ctx || !canvas) return;

    const w = this.#width;
    const h = this.#height;
    const { spacing, dotRadius, color } = this.#options;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = color;

    // 极小的正数同样会卡住画布。两轴同步隔点取样，保留网格原点和比例。
    let step = spacing;
    while (step < w && step < h && (w / step) * (h / step) > MAX_DOTS) step *= 2;
    if (step >= w || step >= h) return;

    for (let x = step; x < w; x += step) {
      for (let y = step; y < h; y += step) {
        ctx.beginPath();
        ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** 调整网格 Canvas 尺寸并重绘（由 App.resize 或外部触发） */
  resize(width: number, height: number) {
    const canvas = this.#canvas;
    const ctx = this.#ctx;
    if (!canvas || !ctx) return;

    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    this.#width = width;
    this.#height = height;
    ctx.scale(ratio, ratio);
    this.draw();
  }

  /** 更新配置并重绘 */
  update(options: Partial<GridPluginOptions>) {
    const next = { ...this.#options, ...options };
    validateSpacing(next.spacing);
    this.#options = next;
    if (options.zIndex !== undefined && this.#canvas) {
      this.#canvas.style.zIndex = String(options.zIndex);
    }
    this.draw();
  }

  dispose() {
    if (this.#canvas) {
      this.#canvas.remove();
      this.#canvas = null;
      this.#ctx = null;
    }
    this.#app = null;
  }
}

/**
 * 创建点阵网格背景插件
 *
 * @example
 * ```ts
 * import {gridPlugin} from '@weiliang0121/rendx-grid-plugin';
 *
 * const app = new App({width: 800, height: 600});
 * app.mount(container);
 * app.use(gridPlugin({spacing: 20, color: '#ccc'}));
 * ```
 */
export function gridPlugin(options?: GridPluginOptions): GridPlugin {
  return new GridPlugin(options);
}
