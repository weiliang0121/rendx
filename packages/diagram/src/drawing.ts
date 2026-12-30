import { layoutLabel, Style, tableMeasurer } from '@mermaid-js/core/text';
import { Group, Node } from '@weiliang0121/rendx-engine';

import type { Measurer, MeasuredLabel } from '@mermaid-js/core/text';
import type { ResolvedDiagramTheme } from './theme';

export interface Point {
  x: number;
  y: number;
}

export interface Box extends Point {
  width: number;
  height: number;
}

export type Head = 'arrow' | 'open' | 'circle' | 'cross' | 'solidTop' | 'solidBottom' | 'stickTop' | 'stickBottom';

export function createMeasurer(): Measurer {
  // SVG uses real fonts in a browser. The table provides deterministic metrics in Node.
  const canvas = typeof OffscreenCanvas === 'undefined' ? undefined : new OffscreenCanvas(1, 1);
  const ctx = canvas?.getContext('2d');
  if (!ctx) return tableMeasurer;
  return {
    id: 'rendx-diagram-canvas',
    metrics: (font) => tableMeasurer.metrics(font),
    width(text, font, style) {
      ctx.font = `${style & Style.Bold ? 700 : font.weight} ${font.size}px ${style & Style.Mono ? 'monospace' : font.family}`;
      return ctx.measureText(text).width;
    },
  };
}

function distance(a: Point, b: Point) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function toward(from: Point, to: Point, length: number): Point {
  const factor = length / distance(from, to);
  return { x: from.x + (to.x - from.x) * factor, y: from.y + (to.y - from.y) * factor };
}

const xy = ({ x, y }: Point) => `${x} ${y}`;

export class Drawing {
  readonly drawing = new Group();
  readonly measure = createMeasurer();

  constructor(readonly theme: ResolvedDiagramTheme) {}

  finish({ x, y, width, height }: Box) {
    const scene = new Group();
    const background = Node.create('rect', { fill: this.theme.colors.background });
    background.shape.from(0, 0, width, height);
    scene.add(background);
    this.drawing.translate(-x, -y);
    scene.add(this.drawing);
    return { scene, width, height };
  }

  measureLabel(text: string, size: number, weight: number, width = this.theme.maxLabelWidth, markdown = false) {
    return layoutLabel(text, { family: this.theme.fontFamily, size, weight }, width, this.measure, { markup: markdown ? 'markdown' : 'plain' });
  }

  rect({ x, y, width, height }: Box, fill: string, stroke = 'none', radius = this.theme.radius, dash?: string) {
    const node = Node.create('round', { fill, stroke, strokeWidth: 1, ...(dash ? { strokeDasharray: dash } : {}) });
    node.shape.from(x, y, width, height);
    node.shape.options(Math.min(radius, width / 2, height / 2));
    this.drawing.add(node);
  }

  circle({ x, y }: Point, radius: number, fill: string, stroke = 'none') {
    const node = Node.create('circle', { fill, stroke, strokeWidth: 1 });
    node.shape.from(x, y, radius);
    this.drawing.add(node);
  }

  path(data: string, stroke: string, width = this.theme.strokeWidth, dash?: string, fill = 'none') {
    const node = Node.create('path', {
      fill,
      stroke,
      strokeWidth: width,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      ...(dash ? { strokeDasharray: dash } : {}),
    });
    node.shape.from(data);
    this.drawing.add(node);
  }

  text(text: string, { x, y }: Point, color: string, size: number, weight: number, align: 'start' | 'middle' = 'middle') {
    const node = Node.create('text', {
      fill: color,
      fontFamily: this.theme.fontFamily,
      fontSize: size,
      fontWeight: weight,
      textAnchor: align,
      dominantBaseline: 'alphabetic',
    });
    node.shape.from(text, x, y);
    this.drawing.add(node);
  }

  label(label: MeasuredLabel, center: Point, color: string, size: number, weight: number, align: 'start' | 'middle' = 'middle') {
    const { lines, height, baseline, lineHeight, baselines } = label;
    for (const [index, line] of lines.entries()) {
      const left = label.left || align === 'start';
      const x = (align === 'start' ? center.x : label.left ? center.x - label.width / 2 : center.x) + (left ? label.indents[index] : 0);
      const y = center.y - height / 2 + (baselines?.[index] ?? baseline + index * lineHeight);
      this.text(line.map((span) => span.text).join(''), { x, y }, color, size, weight, left ? 'start' : 'middle');
    }
  }

  line(a: Point, b: Point, color: string, dash?: string, width = this.theme.strokeWidth) {
    this.path(`M ${xy(a)} L ${xy(b)}`, color, width, dash);
  }

  connector(raw: readonly Point[], color: string, end?: Head, start?: Head, dash?: string, width = this.theme.strokeWidth) {
    const points = raw.filter((point, index) => index === 0 || distance(point, raw[index - 1]) > 0.001);
    if (points.length < 2) return;
    const first = points[0];
    const last = points[points.length - 1];
    const before = points[points.length - 2];
    let path = `M ${xy(first)}`;

    for (let index = 1; index < points.length - 1; index++) {
      const corner = points[index];
      const prev = points[index - 1];
      const next = points[index + 1];
      const radius = Math.min(this.theme.radius, distance(corner, prev) / 2, distance(corner, next) / 2);
      path += ` L ${xy(toward(corner, prev, radius))} Q ${xy(corner)} ${xy(toward(corner, next, radius))}`;
    }

    this.path(`${path} L ${xy(last)}`, color, width, dash);
    if (start) this.head(first, points[1], color, start, width);
    if (end) this.head(last, before, color, end, width);
  }

  private head(tip: Point, before: Point, color: string, kind: Head, width: number) {
    const base = toward(tip, before, 6 + width);
    const off = { x: (tip.y - base.y) * 0.46, y: (base.x - tip.x) * 0.46 };
    const left = { x: base.x - off.x, y: base.y - off.y };
    const right = { x: base.x + off.x, y: base.y + off.y };
    const center = { x: (tip.x + base.x) / 2, y: (tip.y + base.y) / 2 };
    if (kind === 'cross') {
      this.line(left, { x: tip.x + off.x, y: tip.y + off.y }, color, undefined, width);
      this.line(right, { x: tip.x - off.x, y: tip.y - off.y }, color, undefined, width);
    } else if (kind === 'circle') {
      this.circle(toward(tip, before, 3.2), 3.2, this.theme.colors.background, color);
    } else if (kind === 'open') {
      this.path(`M ${xy(left)} L ${xy(tip)} L ${xy(right)}`, color, width);
    } else if (kind === 'stickTop' || kind === 'stickBottom') {
      this.line(kind === 'stickTop' ? right : left, tip, color, undefined, width);
    } else {
      const a = kind === 'solidTop' ? center : left;
      const b = kind === 'solidBottom' ? center : right;
      this.path(`M ${xy(a)} L ${xy(tip)} L ${xy(b)} Z`, 'none', 0, undefined, color);
    }
  }
}
