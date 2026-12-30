import { svgPaintAttributes, uid } from '@weiliang0121/rendx-core';

import type { AO, ClipPath, IGraphicsRenderer, Size } from '@weiliang0121/rendx-core';

// 只输出 ChartSpec 的内置图形与辅助元素使用的属性。属性名固定，文本和属性值分别转义。
const ATTRS = {
  fill: 'fill',
  stroke: 'stroke',
  strokeWidth: 'stroke-width',
  strokeDasharray: 'stroke-dasharray',
  opacity: 'opacity',
  fillOpacity: 'fill-opacity',
  strokeOpacity: 'stroke-opacity',
  fontFamily: 'font-family',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  textAnchor: 'text-anchor',
  dominantBaseline: 'dominant-baseline',
};

function escapeXml(value: string) {
  return value
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '\ufffd')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function attr(name: string, value: unknown) {
  return ` ${name}="${escapeXml(String(value))}"`;
}

/**
 * 静态图层只接收引擎的单帧绘制指令。由 App 处理几何、可见性、层顺序和世界矩阵，
 * 这里不测量文字，不创建 SVG DOM，也不向进程注入 document 或 window。
 */
export class ChartSvgLayer implements IGraphicsRenderer {
  // 未挂载的 Layer 只写入样式。此后端仅由 renderChartSVG 在内部使用。
  readonly el = { style: {} } as SVGSVGElement;
  readonly commands: string[] = [];
  readonly clips = new Map<string, string>();
  #attrs = '';
  #matrix = '';
  #clip = '';

  constructor(private size: Size) {}

  getSize() {
    return this.size;
  }
  resize(size: Size) {
    this.size = size;
  }
  dispose() {
    this.clear();
  }
  clear() {
    this.commands.length = 0;
    this.clips.clear();
    this.restore();
  }

  // Renderer.draw() 每个节点只下一组 save → setTransform → draw → restore。
  save() {}
  restore() {
    this.#attrs = this.#matrix = this.#clip = '';
  }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) {
    this.#matrix = a === 1 && b === 0 && c === 0 && d === 1 && e === 0 && f === 0 ? '' : ` transform="matrix(${a} ${b} ${c} ${d} ${e} ${f})"`;
  }
  setAttributes(values: AO) {
    const attrs = svgPaintAttributes(values);
    for (const key of Object.keys(attrs)) {
      if (attrs[key] != null && Object.prototype.hasOwnProperty.call(ATTRS, key)) this.#attrs += attr(ATTRS[key as keyof typeof ATTRS], attrs[key]);
    }
  }
  clipPath(clip: ClipPath) {
    let id = this.clips.get(clip.path);
    if (!id) {
      id = 'chart-clip-' + uid();
      this.clips.set(clip.path, id);
    }
    this.#clip = ` clip-path="url(#${id})"`;
  }
  #draw(tag: string, geometry: string, text?: string) {
    const end = text === undefined ? '/>' : `>${escapeXml(text)}</${tag}>`;
    this.commands.push(`<${tag}${geometry}${this.#matrix}${this.#clip}${this.#attrs}${end}`);
  }
  rect(x: number, y: number, width: number, height: number) {
    this.#draw('rect', ` x="${x}" y="${y}" width="${width}" height="${height}"`);
  }
  line(x1: number, y1: number, x2: number, y2: number) {
    this.#draw('line', ` x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"`);
  }
  circle(cx: number, cy: number, r: number) {
    this.#draw('circle', ` cx="${cx}" cy="${cy}" r="${r}"`);
  }
  text(text: string, x: number, y: number) {
    this.#draw('text', ` x="${x}" y="${y}"`, text);
  }
  path(path: string) {
    this.#draw('path', attr('d', path));
  }

  // 内置图表没有图片和渐变，所有变换均通过 setTransform 传入。
  image(): never {
    throw new Error('Chart SVG does not support images');
  }
  gradient(): never {
    throw new Error('Chart SVG does not support gradients');
  }
  translate(): never {
    throw new Error('Use setTransform for chart SVG');
  }
  rotate(): never {
    throw new Error('Use setTransform for chart SVG');
  }
  scale(): never {
    throw new Error('Use setTransform for chart SVG');
  }
}

export function svgDocument(layers: readonly ChartSvgLayer[], { width, height }: Size, title?: string, description?: string) {
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`];
  if (title) out.push(`<title>${escapeXml(title)}</title>`);
  if (description) out.push(`<desc>${escapeXml(description)}</desc>`);
  const defs: string[] = [];
  for (const layer of layers) {
    for (const [path, id] of layer.clips) defs.push(`<clipPath id="${id}"><path${attr('d', path)}/></clipPath>`);
  }
  if (defs.length) out.push('<defs>', defs.join(''), '</defs>');
  for (const layer of layers) if (layer.commands.length) out.push('<g fill="none">', layer.commands.join(''), '</g>');
  out.push('</svg>');
  return out.join('');
}
