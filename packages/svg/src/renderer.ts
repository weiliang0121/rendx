import { createSvgEl, getSvgElByTag, setSVGAttrs, setStyles, convertSVGAttrs } from '@weiliang0121/rendx-dom';
import { createSVGGradient } from '@weiliang0121/rendx-gradient';

import { r2d, svgPaintAttributes, uid } from '@weiliang0121/rendx-core';

import type { IGraphicsRenderer, ClipPath, GradientOptions, AO, Size } from '@weiliang0121/rendx-core';

const DEFAULT_SIZE: Size = { width: 300, height: 150 };

/** 属性名换算（驼峰 → SVG 写法）带缓存：同一批属性名每个节点、每一帧都要换一遍 */
const attrNames = new Map<string, string>();
const attrName = (key: string): string => {
  let name = attrNames.get(key);
  if (name === undefined) {
    name = convertSVGAttrs(key);
    attrNames.set(key, name);
  }
  return name;
};

/** 渐变定义的签名：签名没变就不必重建 `<linearGradient>` */
const gradientSignature = (options: GradientOptions): string => {
  const { type, direction, stops } = options;
  return `${type}|${direction.join(',')}|${stops.map((s) => `${s[0]}:${s[1]}`).join(',')}`;
};

interface ClipDef {
  el: SVGClipPathElement;
  pathEl: SVGPathElement;
  path: string;
}

interface GradientDef {
  el: SVGElement;
  signature: string;
}

/**
 * SVG 后端——**保留模式**。
 *
 * 接口是立即模式的（每帧 `clear()` 之后把场景从头画一遍），但 DOM 不跟着每帧推倒重建：
 * `clear()` 重置样式并把复用游标拨回开头，之后每次绘制按顺序认领上一帧的元素，
 * 标签对得上就复用、只写变了的属性；画完由 `flush()` 把这一帧没用到的元素摘掉。
 * 场景没变的一帧因此不产生任何 DOM 写入。
 *
 * 一帧 = `clear()` → 若干绘制 → `flush()`。引擎会调 `flush()`；单独使用这个类而没调的话，
 * `clear()` 排的微任务会兜底收尾（绘制是同步的，微任务一定排在它们后面）。
 */
export class SvgRenderer implements IGraphicsRenderer {
  #size: Size;
  #element: SVGSVGElement;
  #group: SVGGElement;
  #g: SVGGElement;
  #defs: SVGDefsElement;
  #stack: SVGGElement[] = [];
  #attributes: AO = {};

  /** 每个容器里「下一个可复用的子元素」。容器不在表里 = 这一帧它是新建的，直接追加 */
  #cursor = new Map<Element, Element | null>();
  /** 每个元素上一次写进去的属性（换算后的名字 → 字符串值），用来只写差异 */
  #applied = new WeakMap<Element, Record<string, string>>();
  /** 这一帧每个 `<g>` 想要的 transform，以及已经写进 DOM 的那一份 */
  #wantTransform = new Map<SVGGElement, string>();
  #appliedTransform = new WeakMap<SVGGElement, string>();

  /** url(#id) 在整个文档内解析。DOM id 按渲染器和资源类型隔离，外部仍使用原始 id。 */
  #scope = `rendx-${uid()}`;
  /** 跨帧保留的定义，按 id 复用 */
  #clips = new Map<string, ClipDef>();
  #gradients = new Map<string, GradientDef>();
  /** 这一帧用到的定义元素；`flush()` 时不在里面的摘掉 */
  #usedDefs = new Set<Element>();
  /** 调用方的 id → 本帧绘制时使用的 DOM id */
  #clipIds = new Map<string, string>();
  #gradientIds = new Map<string, string>();
  #gradientSeq = 0;

  /** 有一帧开着、还没 `flush()` */
  #pending = false;
  #frame = 0;

  constructor(size: Size = DEFAULT_SIZE) {
    this.#size = size;
    this.#element = createSvgEl('svg');
    this.#defs = getSvgElByTag(this.#element, 'defs');
    this.#group = getSvgElByTag(this.#element, 'g');
    this.#g = createSvgEl('g');
    setSVGAttrs(this.#element, this.#size);
    setStyles(this.#element, { width: `${this.#size.width}px`, height: `${this.#size.height}px`, userSelect: 'none' });
    setStyles(this.#group, { pointerEvents: 'none' });
    this.#group.setAttribute('fill', 'none');
    this.#group.appendChild(this.#g);
    this.#stack.push(this.#g);
  }

  get el(): SVGSVGElement {
    return this.#element;
  }

  getSize(): Size {
    return this.#size;
  }

  resize(size: Size) {
    this.#size = size;
    setSVGAttrs(this.#element, this.#size);
    setStyles(this.#element, { width: `${this.#size.width}px`, height: `${this.#size.height}px` });
  }

  dispose(): void {
    this.el.remove();
  }

  /**
   * 开始新的一帧。重置绘制属性和复用游标，上一帧的 DOM 元素留着等这一帧认领。
   * 想立刻看到「空的」，接着调 `flush()`。
   */
  clear(): void {
    // 上一帧没人收尾（单独使用、又连着 clear 了两次）：先把它收掉，游标才是干净的
    if (this.#pending) this.flush();

    this.#cursor.set(this.#group, this.#group.firstElementChild);
    this.#g = this.#acquireGroup(this.#group);
    this.#stack = [this.#g];
    this.#attributes = {};
    this.#clipIds.clear();
    this.#gradientIds.clear();
    this.#usedDefs.clear();

    this.#pending = true;
    const frame = (this.#frame += 1);
    queueMicrotask(() => {
      if (this.#frame === frame) this.flush();
    });
  }

  /** 一帧画完：把这一帧没认领的元素与定义摘掉 */
  flush(): void {
    if (!this.#pending) return;
    this.#pending = false;

    // 还没 restore() 的 <g>（至少有根那个）：这一帧没设 transform 的话，上一帧留下的要去掉
    for (const g of this.#stack) this.#commitTransform(g);
    this.#wantTransform.clear();

    for (const [, first] of this.#cursor) {
      let el = first;
      while (el) {
        const next = el.nextElementSibling;
        el.remove();
        el = next;
      }
    }
    this.#cursor.clear();

    for (const [id, def] of this.#clips) {
      if (!this.#usedDefs.has(def.el)) this.#clips.delete(id);
    }
    for (const [id, def] of this.#gradients) {
      if (!this.#usedDefs.has(def.el)) this.#gradients.delete(id);
    }
    let def = this.#defs.firstElementChild;
    while (def) {
      const next = def.nextElementSibling;
      if (!this.#usedDefs.has(def)) def.remove();
      def = next;
    }
  }

  /**
   * 在 parent 里认领一个 tag 元素：游标指着的元素标签对得上就复用，否则新建并插到游标前面
   * （对不上的那个留在原地，可能被后面的绘制认领，也可能在 `flush()` 时被摘掉）。
   */
  #acquire<T extends SVGElement>(parent: Element, tag: string): T {
    const candidate = this.#cursor.get(parent) ?? null;
    if (candidate && candidate.localName === tag) {
      this.#cursor.set(parent, candidate.nextElementSibling);
      return candidate as unknown as T;
    }
    const el = createSvgEl<T>(tag);
    parent.insertBefore(el, candidate);
    return el;
  }

  #acquireGroup(parent: Element): SVGGElement {
    const g = this.#acquire<SVGGElement>(parent, 'g');
    // 复用来的 <g> 里可能有上一帧的子元素：从头开始认领。新建的没有，这一行等于登记一个空游标
    this.#cursor.set(g, g.firstElementChild);
    this.#wantTransform.set(g, '');
    return g;
  }

  save(createChild?: boolean): void {
    const last = this.#stack[this.#stack.length - 1];
    const parent = createChild ? last : (last.parentNode as Element | null);
    // 根 <g> 被调用方摘走了才会没有父级：退回到直接建一个游离的 <g>，与以前的行为一致
    const g = parent ? this.#acquireGroup(parent) : createSvgEl<SVGGElement>('g');
    this.#g = g;
    this.#stack.push(g);
  }

  restore(): void {
    if (this.#stack.length > 1) {
      const g = this.#stack.pop()!;
      this.#commitTransform(g);
      this.#wantTransform.delete(g);
    }
    this.#g = this.#stack[this.#stack.length - 1];
  }

  /** 把这一帧想要的 transform 写进 DOM——只在和已经写进去的不一样时写 */
  #commitTransform(g: SVGGElement) {
    const want = this.#wantTransform.get(g) ?? '';
    const applied = this.#appliedTransform.get(g) ?? '';
    if (want === applied) return;
    if (want) g.setAttribute('transform', want);
    else g.removeAttribute('transform');
    this.#appliedTransform.set(g, want);
  }

  #transform(transform: string): void {
    const current = this.#wantTransform.get(this.#g) ?? this.#appliedTransform.get(this.#g) ?? '';
    this.#wantTransform.set(this.#g, current ? `${current} ${transform}` : transform);
    this.#commitTransform(this.#g);
  }

  /** 只改本帧已登记资源的片段引用，允许引用页面上其他 SVG 定义。 */
  #resolveReference(name: string, value: string): string {
    if (!value.startsWith('url(')) return value;
    const match = /^url\(\s*(['"]?)#([^'")]+)\1\s*\)/.exec(value);
    if (!match) return value;
    const clip = name === 'clip-path';
    if (!clip && name !== 'fill' && name !== 'stroke') return value;
    const id = (clip ? this.#clipIds : this.#gradientIds).get(match[2]);
    return id ? `url(#${id})${value.slice(match[0].length)}` : value;
  }

  /** 把属性写到元素上，只写和上一次不一样的；上一次有、这一次没有的摘掉 */
  #apply(el: Element, shared: AO, own: AO) {
    const prev = this.#applied.get(el);
    const next: Record<string, string> = {};
    for (const key in shared) {
      const value = shared[key];
      if (value != null && !(key in own)) {
        const name = attrName(key);
        next[name] = this.#resolveReference(name, `${value}`);
      }
    }
    for (const key in own) {
      const value = own[key];
      if (value != null) next[attrName(key)] = `${value}`;
    }
    for (const name in next) {
      if (!prev || prev[name] !== next[name]) el.setAttribute(name, next[name]);
    }
    if (prev) {
      for (const name in prev) {
        if (!(name in next)) el.removeAttribute(name);
      }
    }
    this.#applied.set(el, next);
  }

  #draw<T extends SVGElement>(tag: string, attributes: AO): T {
    const el = this.#acquire<T>(this.#g, tag);
    this.#apply(el, tag === 'image' ? this.#attributes : svgPaintAttributes(this.#attributes), attributes);
    return el;
  }

  translate(tx: number, ty: number): void {
    this.#transform(`translate(${tx} ${ty})`);
  }

  rotate(radian: number): void {
    this.#transform(`rotate(${radian * r2d})`);
  }

  scale(sx: number, sy: number): void {
    this.#transform(`scale(${sx} ${sy})`);
  }

  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.#wantTransform.set(this.#g, `matrix(${a} ${b} ${c} ${d} ${e} ${f})`);
    this.#commitTransform(this.#g);
  }

  setAttributes(attrs: AO): void {
    this.#attributes = attrs;
  }

  rect(x: number, y: number, width: number, height: number): void {
    this.#draw('rect', { x, y, width, height });
  }

  line(x1: number, y1: number, x2: number, y2: number): void {
    this.#draw('line', { x1, y1, x2, y2 });
  }

  circle(x: number, y: number, radius: number): void {
    this.#draw('circle', { cx: x, cy: y, r: radius });
  }

  text(text: string, x: number, y: number): void {
    const el = this.#draw<SVGTextElement>('text', { x, y });
    if (el.textContent !== text) el.textContent = text;
  }

  path(path: string): void {
    this.#draw('path', { d: path });
  }

  image(source: CanvasImageSource | string, x: number, y: number, width: number, height: number): void {
    const href = typeof source === 'string' ? source : ((source as HTMLImageElement).src ?? '');
    this.#draw('image', { href, x, y, width, height, preserveAspectRatio: 'none' });
  }

  /**
   * 登记一份 `<clipPath>` 定义。
   *
   * 按 id 去重：`draw()` 是逐节点调过来的，一张图上 N 个节点共用一个裁剪框时，
   * 每个节点都会走一次这里——不去重就是 N 份同 id 的 defs（`url(#id)` 在文档里按第一个解析，
   * 多出来的既是垃圾节点，数量还会随节点数线性膨胀）。id 是标识，同 id 就该是同一份定义。
   *
   * 定义跨帧保留：路径没变不动 DOM，变了只改那一个 `d`。没有 id 的裁剪框没有身份可言，每次都新写。
   */
  clipPath(clipPath: ClipPath): void {
    const { id, path } = clipPath;
    if (id) {
      if (this.#clipIds.has(id)) return;
      const def = this.#clips.get(id);
      if (def) {
        this.#clipIds.set(id, def.el.id);
        if (def.path !== path) {
          def.pathEl.setAttribute('d', path);
          def.path = path;
        }
        this.#usedDefs.add(def.el);
        return;
      }
    }

    const el = createSvgEl<SVGClipPathElement>('clipPath');
    el.setAttribute('id', id ? `${this.#scope}-clip-${id}` : id);
    const pathEl = createSvgEl<SVGPathElement>('path');
    pathEl.setAttribute('d', path);
    el.appendChild(pathEl);
    this.#defs.appendChild(el);
    this.#usedDefs.add(el);
    if (id) {
      this.#clipIds.set(id, el.id);
      this.#clips.set(id, { el, pathEl, path });
    }
  }

  /**
   * 同一渐变可以用于不同大小或位置的节点。按实际绘制区域区分定义，
   * 同一区域只处理一次，跨帧继续按色标与方向签名复用。
   */
  gradient(options: GradientOptions): void {
    const { id, region } = options;
    const key = `${region?.join(',') ?? ''}|${id}`;
    const def = id ? this.#gradients.get(key) : undefined;
    if (def && (this.#usedDefs.has(def.el) || def.signature === gradientSignature(options))) {
      this.#gradientIds.set(id, def.el.id);
      this.#usedDefs.add(def.el);
      return;
    }

    const el = createSVGGradient(id ? { ...options, id: def?.el.id ?? `${this.#scope}-gradient-${++this.#gradientSeq}` } : options);
    // 造不出来就不登记：这个 id 之后还能再试
    if (!el) return;
    if (def) this.#defs.replaceChild(el, def.el);
    else this.#defs.appendChild(el);
    this.#usedDefs.add(el);
    if (id) {
      this.#gradientIds.set(id, el.id);
      this.#gradients.set(key, { el, signature: gradientSignature(options) });
    }
  }
}
