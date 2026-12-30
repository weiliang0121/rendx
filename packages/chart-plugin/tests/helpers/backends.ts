import { App } from '@weiliang0121/rendx-engine';

/**
 * 双后端一致性回归：同一份场景在 canvas 与 SVG 上各画一遍，两边都归一成
 * 「按绘制顺序排列的节点表」，再逐节点比较。
 *
 * 为什么要在**渲染器输出**这一层比，而不是比调用参数：引擎给两个后端喂的是同一批数字，
 * 比参数等于比了个恒等式。真正会分叉的是每一步翻译——
 *
 * - canvas 只认 `attributes.ts` 里那张白名单（`strokeWidth` → `ctx.lineWidth`），
 *   不在名单里的键**静默丢弃**，画出来仍是默认值；
 * - SVG 把每个键都 kebab 化后 `setAttribute`（`strokeWidth` → `stroke-width`），
 *   写错的键会留下一个不存在的属性，浏览器同样静默忽略。
 *
 * 于是 `lineWidth` 这类错法两边都不报错、都画默认值，只有把「ctx 真实状态」与
 * 「DOM 真实属性」摆到一起逐节点对，才会露出来。
 *
 * 归一后的词汇：kind / geometry / matrix / fill / stroke / strokeWidth / alpha / align / baseline / clip。
 *
 * 两条口径：
 * - `fill` / `stroke` 为 `null` 表示这一侧**没有画**（canvas 根本没调 fill()、SVG 没有该属性或为 none）。
 *   注意 SVG 里 `fill` 缺省是黑色、canvas 里没调 fill 就是不填——图表层每个节点都显式给 fill 或 stroke，
 *   所以这份比对把「缺省」与「none」都记作没画，不替谁猜默认值。
 * - canvas 侧矩阵含构造时那次 `ctx.scale(dpr, dpr)`；测试环境的 `devicePixelRatio` 是 1，
 *   两边都从单位矩阵起步，才可以直接比。
 */

export type Matrix = [number, number, number, number, number, number];

export type Kind = 'rect' | 'circle' | 'line' | 'path' | 'text' | 'image';

export type Align = 'start' | 'middle' | 'end';

export type Baseline = 'alphabetic' | 'middle' | 'hanging' | 'ideographic';

export interface BackendNode {
  kind: Kind;
  /** 形状参数或文字内容；数字一律用同一套键名，两边才能逐字比 */
  geometry: Record<string, number | string>;
  /** 累积到这一节点的变换（未过 viewMatrix） */
  matrix: Matrix;
  fill: string | null;
  stroke: string | null;
  strokeWidth: number;
  /** 这一个节点实际画出来的透明度：canvas 是 paint 时的 globalAlpha */
  alpha: number;
  /** 段末裁剪路径的 `d`：两边各有一次定义、被 N 个节点引用 */
  clip?: string;
  fontSize?: number;
  fontFamily?: string;
  align: Align;
  baseline: Baseline;
}

export interface Collected {
  nodes: BackendNode[];
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** a × b（先 a 后 b，与 canvas 的 transform 叠加顺序一致） */
export const multiply = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

/** canvas 的 textAlign → 统一词汇 */
const ALIGN_FROM_CANVAS: Record<string, Align> = { start: 'start', left: 'start', center: 'middle', right: 'end', end: 'end' };

/** SVG 的 text-anchor → 统一词汇 */
const ALIGN_FROM_SVG: Record<string, Align> = { start: 'start', middle: 'middle', end: 'end' };

/**
 * dominant-baseline → canvas 的 textBaseline。
 *
 * 用的就是 canvas 侧那张映射表：canvas 是「把 SVG 的值折成 5 种」，SVG 保留了原值，
 * 所以比之前要把它也折一遍，否则 `auto` 与 `alphabetic` 会被当成两个不同的东西。
 */
const BASELINE_FROM_SVG: Record<string, Baseline> = {
  auto: 'alphabetic',
  'text-bottom': 'alphabetic',
  alphabetic: 'alphabetic',
  ideographic: 'ideographic',
  middle: 'middle',
  central: 'middle',
  mathematical: 'hanging',
  hanging: 'hanging',
  'text-top': 'alphabetic',
};

const BASELINE_FROM_CANVAS: Record<string, Baseline> = {
  alphabetic: 'alphabetic',
  ideographic: 'ideographic',
  middle: 'middle',
  hanging: 'hanging',
};

/* ────────────────────────────── canvas 侧 ────────────────────────────── */

interface PathArg {
  d: string;
}

interface RawOp {
  tag: string;
  paint: 'fill' | 'stroke';
  kind: Kind;
  geometry: Record<string, number | string>;
  matrix: Matrix;
  color: string | null;
  strokeWidth: number;
  alpha: number;
  clip?: string;
  fontSize?: number;
  fontFamily?: string;
  align: Align;
  baseline: Baseline;
}

interface Snapshot {
  matrix: Matrix;
  fillStyle: string | object;
  strokeStyle: string | object;
  lineWidth: number;
  globalAlpha: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  clip: string | undefined;
  dash: number[];
}

const FONT_SIZE = /(\d+(?:\.\d+)?)px/;
const FONT_FAMILY = /\d+(?:\.\d+)?px\s+(.+)$/;

/**
 * 记录型 2D 上下文：只记状态与调用，不做任何绘制。
 *
 * 状态快照发生在 `fill()/stroke()/fillText()/strokeText()/drawImage()` 这一刻——
 * 那正是光栅化器读 ctx 的时候，所以「某个属性没被 set 上」在这里表现为「仍是默认值」。
 */
class RecordingContext {
  #ops: RawOp[] = [];
  #matrix: Matrix = [...IDENTITY] as Matrix;
  #stack: Snapshot[] = [];
  #clip: string | undefined;
  #cmds: { type: string; args: number[] }[] = [];
  #pathToken = 0;
  #tags = new WeakMap<object, string>();
  #tagSeq = 0;
  #dash: number[] = [];

  fillStyle: string | object = '#000000';
  strokeStyle: string | object = '#000000';
  lineWidth = 1;
  lineCap = 'butt';
  lineJoin = 'miter';
  miterLimit = 10;
  lineDashOffset = 0;
  globalAlpha = 1;
  font = '10px sans-serif';
  textAlign = 'start';
  textBaseline = 'alphabetic';
  globalCompositeOperation = 'source-over';
  canvas: unknown = null;

  save(): void {
    this.#stack.push({
      matrix: [...this.#matrix] as Matrix,
      fillStyle: this.fillStyle,
      strokeStyle: this.strokeStyle,
      lineWidth: this.lineWidth,
      globalAlpha: this.globalAlpha,
      font: this.font,
      textAlign: this.textAlign,
      textBaseline: this.textBaseline,
      clip: this.#clip,
      dash: [...this.#dash],
    });
  }

  restore(): void {
    const saved = this.#stack.pop();
    if (!saved) return;
    this.#matrix = saved.matrix;
    this.fillStyle = saved.fillStyle;
    this.strokeStyle = saved.strokeStyle;
    this.lineWidth = saved.lineWidth;
    this.globalAlpha = saved.globalAlpha;
    this.font = saved.font;
    this.textAlign = saved.textAlign;
    this.textBaseline = saved.textBaseline;
    this.#clip = saved.clip;
    this.#dash = saved.dash;
  }

  translate(tx: number, ty: number): void {
    this.#matrix = multiply(this.#matrix, [1, 0, 0, 1, tx, ty]);
  }

  rotate(radian: number): void {
    const cos = Math.cos(radian);
    const sin = Math.sin(radian);
    this.#matrix = multiply(this.#matrix, [cos, sin, -sin, cos, 0, 0]);
  }

  scale(sx: number, sy: number): void {
    this.#matrix = multiply(this.#matrix, [sx, 0, 0, sy, 0, 0]);
  }

  transform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.#matrix = multiply(this.#matrix, [a, b, c, d, e, f]);
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.#matrix = [a, b, c, d, e, f];
  }

  /**
   * 一帧的开始。`CanvasRenderer.clear()` 走的就是它：一帧只保留最后一次绘制的结果，
   * 所以这里也要把之前记下的节点作废——否则先 `render()` 再 `advance(t)` 会把两帧叠成一份。
   * ctx 的视觉状态不重置，那和真实画布一致（属性跨帧保留）。
   */
  clearRect(): void {
    this.#ops = [];
    this.#cmds = [];
    this.#pathToken = 0;
    this.#clip = undefined;
  }

  beginPath(): void {
    this.#cmds = [];
    this.#pathToken += 1;
  }

  closePath(): void {}

  moveTo(x: number, y: number): void {
    this.#cmds.push({ type: 'moveTo', args: [x, y] });
  }

  lineTo(x: number, y: number): void {
    this.#cmds.push({ type: 'lineTo', args: [x, y] });
  }

  rect(x: number, y: number, width: number, height: number): void {
    this.#cmds.push({ type: 'rect', args: [x, y, width, height] });
  }

  arc(cx: number, cy: number, r: number, a0: number, a1: number): void {
    this.#cmds.push({ type: 'arc', args: [cx, cy, r, a0, a1] });
  }

  setLineDash(dash: number[]): void {
    this.#dash = [...dash];
  }

  getLineDash(): number[] {
    return [...this.#dash];
  }

  measureText(): { width: number } {
    return { width: 0 };
  }

  createLinearGradient(): { addColorStop: () => void } {
    return { addColorStop: () => {} };
  }

  createRadialGradient(): { addColorStop: () => void } {
    return { addColorStop: () => {} };
  }

  clip(pathArg?: PathArg): void {
    const d = pathArg?.d ?? this.#cmdsToPath();
    if (d) this.#clip = d;
  }

  fill(pathArg?: PathArg): void {
    this.#emit('fill', pathArg);
  }

  stroke(pathArg?: PathArg): void {
    this.#emit('stroke', pathArg);
  }

  fillText(text: string, x: number, y: number): void {
    this.#emitText('fill', text, x, y);
  }

  strokeText(text: string, x: number, y: number): void {
    this.#emitText('stroke', text, x, y);
  }

  drawImage(_source: unknown, x: number, y: number, width: number, height: number): void {
    this.#push({ tag: `img${this.#pathToken}`, paint: 'fill', kind: 'image', geometry: { x, y, width, height } });
  }

  /* ── 内部 ── */

  #tagFor(obj: object): string {
    const known = this.#tags.get(obj);
    if (known) return known;
    this.#tagSeq += 1;
    const tag = `arg${this.#tagSeq}`;
    this.#tags.set(obj, tag);
    return tag;
  }

  #colorOf(style: string | object): string | null {
    if (typeof style === 'string') return style === 'none' ? null : style;
    // 渐变：SVG 那边是 url(#id)，canvas 是建出来的 CanvasGradient 对象
    return '[gradient]';
  }

  #push(op: { tag: string; paint: 'fill' | 'stroke'; kind: Kind; geometry: Record<string, number | string> }): void {
    const size = FONT_SIZE.exec(this.font);
    const family = FONT_FAMILY.exec(this.font);
    this.#ops.push({
      ...op,
      matrix: [...this.#matrix] as Matrix,
      color: this.#colorOf(op.paint === 'fill' ? this.fillStyle : this.strokeStyle),
      strokeWidth: this.lineWidth,
      alpha: this.globalAlpha,
      clip: this.#clip,
      fontSize: size ? Number(size[1]) : undefined,
      fontFamily: family ? family[1] : undefined,
      align: ALIGN_FROM_CANVAS[this.textAlign] ?? 'start',
      baseline: BASELINE_FROM_CANVAS[this.textBaseline] ?? 'alphabetic',
    });
  }

  #emit(paint: 'fill' | 'stroke', pathArg?: PathArg): void {
    if (pathArg) {
      this.#push({ tag: this.#tagFor(pathArg), paint, kind: 'path', geometry: { d: pathArg.d } });
      return;
    }
    const cmds = this.#cmds;
    const tag = `path${this.#pathToken}`;
    if (cmds.length === 1 && cmds[0].type === 'rect') {
      const [x, y, width, height] = cmds[0].args;
      this.#push({ tag, paint, kind: 'rect', geometry: { x, y, width, height } });
      return;
    }
    if (cmds.length === 1 && cmds[0].type === 'arc') {
      const [cx, cy, r, a0, a1] = cmds[0].args;
      if (Math.abs(a1 - a0 - Math.PI * 2) < 1e-9) {
        this.#push({ tag, paint, kind: 'circle', geometry: { cx, cy, r } });
        return;
      }
      this.#push({ tag, paint, kind: 'path', geometry: { d: this.#cmdsToPath() } });
      return;
    }
    if (cmds.length === 2 && cmds[0].type === 'moveTo' && cmds[1].type === 'lineTo') {
      const [x1, y1] = cmds[0].args;
      const [x2, y2] = cmds[1].args;
      this.#push({ tag, paint, kind: 'line', geometry: { x1, y1, x2, y2 } });
      return;
    }
    this.#push({ tag, paint, kind: 'path', geometry: { d: this.#cmdsToPath() } });
  }

  #emitText(paint: 'fill' | 'stroke', text: string, x: number, y: number): void {
    // 同一次文字绘制会 fillText + strokeText，两次的实参一样，用内容做 tag 就能配成对
    this.#push({ tag: `text:${text}|${x}|${y}`, paint, kind: 'text', geometry: { text, x, y } });
  }

  #cmdsToPath(): string {
    let d = '';
    for (const cmd of this.#cmds) {
      const [a, b, c, e, f] = cmd.args;
      if (cmd.type === 'moveTo') d += `M${a},${b}`;
      else if (cmd.type === 'lineTo') d += `L${a},${b}`;
      else if (cmd.type === 'rect') d += `M${a},${b}h${c}v${e}h${-c}Z`;
      else if (cmd.type === 'arc') d += `A${c},${c} 0 0 1 ${a + c * Math.cos(f)},${b - c * Math.sin(f)}`;
    }
    return d;
  }

  /** fill + stroke 是同一次绘制，合成一个节点 */
  finish(): BackendNode[] {
    const nodes: BackendNode[] = [];
    const ops = this.#ops;
    for (let i = 0; i < ops.length; i += 1) {
      const op = ops[i];
      const next = ops[i + 1];
      const paired = op.paint === 'fill' && next !== undefined && next.paint === 'stroke' && next.tag === op.tag;
      const fillOp = op.paint === 'fill' ? op : undefined;
      const strokeOp = paired ? next : op.paint === 'stroke' ? op : undefined;
      if (paired) i += 1;
      const alpha = (fillOp ?? strokeOp)!;
      nodes.push({
        kind: op.kind,
        geometry: op.geometry,
        matrix: op.matrix,
        fill: fillOp?.color ?? null,
        stroke: strokeOp?.color ?? null,
        strokeWidth: strokeOp?.strokeWidth ?? 1,
        alpha: alpha.alpha,
        clip: op.clip,
        fontSize: op.fontSize,
        fontFamily: op.fontFamily,
        align: op.align,
        baseline: op.baseline,
      });
    }
    return nodes;
  }
}

const PathCtor = () =>
  class Path2DStub implements PathArg {
    readonly d: string;
    constructor(d: string) {
      this.d = d;
    }
  };

/**
 * 把真场景在 canvas 后端上画一遍，收集归一后的节点表。
 *
 * 每个图层各有一个 `CanvasRenderer`、各自一块画布，所以每次 `getContext('2d')` 都发一个新的
 * 录制上下文——共用一个的话，后一层的 `clearRect` 会把前一层记下的节点一起抹掉。
 * 图层按创建顺序（= `layerIndex` 升序）创建，和 SVG 侧遍历 `app.scene.layers` 的顺序一致；
 * 事件层先建但没有节点，落在这张表最前面且为空。
 */
export function collectCanvas(width: number, height: number, build: (app: App) => void): Collected {
  const contexts: RecordingContext[] = [];
  const proto = HTMLCanvasElement.prototype as unknown as { getContext: unknown };
  const original = proto.getContext;
  const originalPath2D = globalThis.Path2D;
  proto.getContext = () => {
    const ctx = new RecordingContext();
    contexts.push(ctx);
    return ctx;
  };
  globalThis.Path2D = PathCtor() as unknown as typeof Path2D;
  const app = new App({ width, height, renderer: 'canvas' });
  try {
    build(app);
    app.render();
    return { nodes: contexts.flatMap((ctx) => ctx.finish()) };
  } finally {
    proto.getContext = original;
    globalThis.Path2D = originalPath2D;
  }
}

/* ────────────────────────────── SVG 侧 ────────────────────────────── */

const LEAVES = new Set(['rect', 'circle', 'line', 'path', 'text', 'image']);
const TRANSFORM_RE = /(translate|rotate|scale|matrix)\s*\(([^)]*)\)/g;

const numbers = (value: string): number[] =>
  value
    .trim()
    .split(/[\s,]+/)
    .filter((part) => part.length > 0)
    .map(Number);

/** 解析 `transform` 串并叠到 base 上：SVG 的 transform 列表是「先写的先作用」 */
const applyTransform = (value: string, base: Matrix): Matrix => {
  let matrix = base;
  TRANSFORM_RE.lastIndex = 0;
  let match = TRANSFORM_RE.exec(value);
  while (match) {
    const args = numbers(match[2]);
    if (match[1] === 'translate') matrix = multiply(matrix, [1, 0, 0, 1, args[0] ?? 0, args[1] ?? 0]);
    else if (match[1] === 'scale') matrix = multiply(matrix, [args[0] ?? 1, 0, 0, args[1] ?? args[0] ?? 1, 0, 0]);
    else if (match[1] === 'rotate') {
      const rad = ((args[0] ?? 0) * Math.PI) / 180;
      matrix = multiply(matrix, [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0]);
    } else if (match[1] === 'matrix') matrix = multiply(matrix, [args[0], args[1], args[2], args[3], args[4], args[5]]);
    match = TRANSFORM_RE.exec(value);
  }
  return matrix;
};

const attrNum = (el: Element, name: string, fallback: number): number => {
  const value = el.getAttribute(name);
  if (value === null || value === '') return fallback;
  const num = Number(value);
  return Number.isNaN(num) ? fallback : num;
};

/** 读成统一词汇：没有属性 / none → null（这一侧没画） */
const attrPaint = (el: Element, name: string): string | null => {
  const value = el.getAttribute(name);
  if (value === null || value === 'none' || value === '') return null;
  return value.startsWith('url(') ? '[gradient]' : value;
};

const readLeaf = (el: Element, matrix: Matrix, clips: Map<string, string>): BackendNode => {
  const tagName = el.tagName;
  const kind = tagName as Kind;
  let geometry: Record<string, number | string> = {};
  if (tagName === 'rect') {
    geometry = { x: attrNum(el, 'x', 0), y: attrNum(el, 'y', 0), width: attrNum(el, 'width', 0), height: attrNum(el, 'height', 0) };
  } else if (tagName === 'circle') {
    geometry = { cx: attrNum(el, 'cx', 0), cy: attrNum(el, 'cy', 0), r: attrNum(el, 'r', 0) };
  } else if (tagName === 'line') {
    geometry = { x1: attrNum(el, 'x1', 0), y1: attrNum(el, 'y1', 0), x2: attrNum(el, 'x2', 0), y2: attrNum(el, 'y2', 0) };
  } else if (tagName === 'path') {
    geometry = { d: el.getAttribute('d') ?? '' };
  } else if (tagName === 'text') {
    geometry = { text: el.textContent ?? '', x: attrNum(el, 'x', 0), y: attrNum(el, 'y', 0) };
  } else if (tagName === 'image') {
    geometry = { x: attrNum(el, 'x', 0), y: attrNum(el, 'y', 0), width: attrNum(el, 'width', 0), height: attrNum(el, 'height', 0) };
  }

  const fill = attrPaint(el, 'fill');
  const stroke = attrPaint(el, 'stroke');
  const opacity = attrNum(el, 'opacity', 1);
  const alpha = fill !== null ? opacity * attrNum(el, 'fill-opacity', 1) : opacity * attrNum(el, 'stroke-opacity', 1);

  const clipAttr = el.getAttribute('clip-path');
  const clipId = clipAttr?.match(/url\(#(.*)\)/)?.[1];
  const clip = clipId ? clips.get(clipId) : undefined;

  const fontSize = el.getAttribute('font-size');
  return {
    kind,
    geometry,
    matrix,
    fill,
    stroke,
    strokeWidth: attrNum(el, 'stroke-width', 1),
    alpha,
    clip,
    fontSize: fontSize === null ? undefined : Number(fontSize),
    fontFamily: el.getAttribute('font-family') ?? undefined,
    align: ALIGN_FROM_SVG[el.getAttribute('text-anchor') ?? 'start'] ?? 'start',
    baseline: BASELINE_FROM_SVG[el.getAttribute('dominant-baseline') ?? 'auto'] ?? 'alphabetic',
  };
};

/** 遍历一棵 SVG 树：跳过 defs，累积祖先 <g> 的 transform，按文档顺序收叶子节点 */
export function collectSvgTree(svg: SVGSVGElement): Collected {
  const clips = new Map<string, string>();
  for (const clipPath of [...svg.querySelectorAll('defs clipPath')]) {
    const id = clipPath.getAttribute('id');
    const pathEl = clipPath.querySelector('path');
    if (id && pathEl) clips.set(id, pathEl.getAttribute('d') ?? '');
  }

  const nodes: BackendNode[] = [];
  const walk = (el: Element, matrix: Matrix) => {
    if (el.tagName === 'defs') return;
    const local = el.getAttribute('transform');
    const next = local ? applyTransform(local, matrix) : matrix;
    if (LEAVES.has(el.tagName)) {
      nodes.push(readLeaf(el, next, clips));
      return;
    }
    for (const child of [...el.children]) walk(child, next);
  };
  walk(svg, [...IDENTITY] as Matrix);
  return { nodes };
}

/** 把真场景在 SVG 后端上画一遍，按图层顺序拼接各层节点 */
export function collectSvgBackend(width: number, height: number, build: (app: App) => void): Collected & { root: SVGSVGElement } {
  const app = new App({ width, height, renderer: 'svg' });
  build(app);
  app.render();
  const nodes: BackendNode[] = [];
  for (const layer of app.scene.layers) {
    const el = layer.renderer.el as unknown as SVGSVGElement;
    nodes.push(...collectSvgTree(el).nodes);
  }
  return { nodes, root: app.scene.layers[0].renderer.el as unknown as SVGSVGElement };
}

/** 所有图层里的 SVG 根元素（用来查非标准属性） */
export function svgRoots(app: App): SVGSVGElement[] {
  return app.scene.layers.map((layer) => layer.renderer.el as unknown as SVGSVGElement);
}

/* ────────────────────────────── 比对 ────────────────────────────── */

const EPS = 1e-6;

const fmt = (value: unknown): string => (typeof value === 'number' ? String(Math.round(value * 1e6) / 1e6) : String(value));

const compareGeometry = (left: Record<string, number | string>, right: Record<string, number | string>): string[] => {
  const diffs: string[] = [];
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    const a = left[key];
    const b = right[key];
    if (typeof a === 'number' && typeof b === 'number') {
      if (Math.abs(a - b) > EPS) diffs.push(`${key}: canvas ${fmt(a)} ≠ svg ${fmt(b)}`);
    } else if (a !== b) {
      diffs.push(`${key}: canvas ${fmt(a)} ≠ svg ${fmt(b)}`);
    }
  }
  return diffs;
};

/**
 * 逐节点比较两份节点表，返回人类可读的差异列表（空数组 = 一致）。
 *
 * 比的是「画出来的东西」：形状、几何、累积矩阵、四种视觉属性、裁剪。
 * `fontFamily` 不参与：canvas 侧是从 CSS 简写里反解出来的，字体名带不带引号不改变任何像素。
 */
export function diffBackends(canvas: BackendNode[], svg: BackendNode[]): string[] {
  const diffs: string[] = [];
  if (canvas.length !== svg.length) {
    diffs.push(`节点数不同：canvas ${canvas.length} ≠ svg ${svg.length}`);
  }
  const total = Math.min(canvas.length, svg.length);
  for (let i = 0; i < total; i += 1) {
    const a = canvas[i];
    const b = svg[i];
    const where = `#${i}(${a.kind}/${b.kind})`;
    if (a.kind !== b.kind) {
      diffs.push(`${where} 形状类型不同：canvas ${a.kind} ≠ svg ${b.kind}`);
      continue;
    }
    for (const diff of compareGeometry(a.geometry, b.geometry)) diffs.push(`${where} 几何 ${diff}`);
    for (let k = 0; k < 6; k += 1) {
      if (Math.abs(a.matrix[k] - b.matrix[k]) > EPS) {
        diffs.push(`${where} 矩阵 [${a.matrix.map(fmt).join(',')}] ≠ [${b.matrix.map(fmt).join(',')}]`);
        break;
      }
    }
    if (a.fill !== b.fill) diffs.push(`${where} fill：canvas ${fmt(a.fill)} ≠ svg ${fmt(b.fill)}`);
    if (a.stroke !== b.stroke) diffs.push(`${where} stroke：canvas ${fmt(a.stroke)} ≠ svg ${fmt(b.stroke)}`);
    if (a.stroke !== null && Math.abs(a.strokeWidth - b.strokeWidth) > EPS) {
      diffs.push(`${where} strokeWidth：canvas ${fmt(a.strokeWidth)} ≠ svg ${fmt(b.strokeWidth)}`);
    }
    if (Math.abs(a.alpha - b.alpha) > EPS) diffs.push(`${where} alpha：canvas ${fmt(a.alpha)} ≠ svg ${fmt(b.alpha)}`);
    if (a.clip !== b.clip) diffs.push(`${where} clip：canvas ${fmt(a.clip)} ≠ svg ${fmt(b.clip)}`);
    if (a.kind === 'text') {
      if (a.fontSize !== b.fontSize) diffs.push(`${where} fontSize：canvas ${fmt(a.fontSize)} ≠ svg ${fmt(b.fontSize)}`);
      if (a.align !== b.align) diffs.push(`${where} textAnchor：canvas ${a.align} ≠ svg ${b.align}`);
      if (a.baseline !== b.baseline) diffs.push(`${where} baseline：canvas ${a.baseline} ≠ svg ${b.baseline}`);
    }
  }
  return diffs;
}

/** 同一份场景跑两遍（canvas / SVG），返回两边的节点表 */
export function collectBoth(width: number, height: number, build: (app: App) => void): { canvas: BackendNode[]; svg: BackendNode[]; roots: SVGSVGElement[] } {
  const canvas = collectCanvas(width, height, build).nodes;
  let roots: SVGSVGElement[] = [];
  const svg = collectSvgBackend(width, height, (app) => {
    build(app);
    roots = svgRoots(app);
  }).nodes;
  return { canvas, svg, roots };
}
