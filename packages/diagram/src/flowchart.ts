import { layered } from '@mermaid-js/core/layout';

import { Drawing } from './drawing';

import type { Dir, LayoutEdge, LayoutGroup, LayoutModelNode, Side } from '@mermaid-js/core/layout';
import type { MeasuredLabel } from '@mermaid-js/core/text';
import type { FlowModel, FlowVertex } from '@mermaid-js/diagram-flowchart';
import type { Box, Head, Point } from './drawing';
import type { ArchitectureOptions, DiagramContext } from './types';

interface NodeView {
  id: string;
  shape: string;
  title: MeasuredLabel;
  detail?: MeasuredLabel;
  tone: 'neutral' | 'primary' | 'secondary';
  width: number;
  height: number;
  parent?: string;
}

const toBox = ({ x, y, width, height }: LayoutModelNode): Box => ({ x: x - width / 2, y: y - height / 2, width, height });
const shapes = new Set(['square', 'round', 'stadium', 'diamond', 'circle', 'doublecircle', 'cylinder', 'hexagon']);
const isCircle = (shape: string) => shape === 'circle' || shape === 'doublecircle';
const directionOf = (dir?: string): Dir | undefined => (dir === 'TB' || dir === 'BT' || dir === 'LR' || dir === 'RL' ? dir : undefined);

function nodeView(vertex: FlowVertex, parent: string | undefined, draw: Drawing, context: DiagramContext, architecture?: ArchitectureOptions): NodeView {
  const { fontSize, detailSize, nodePadding } = context.theme;
  const id = vertex.id;
  const meta = architecture?.nodes && Object.hasOwn(architecture.nodes, id) ? architecture.nodes[id] : undefined;
  const tone = meta?.tone ?? (architecture?.mainPath?.includes(id) ? 'primary' : 'neutral');
  const shape = vertex.type ?? 'round';
  if (!shapes.has(shape)) context.warnings.push(`Node "${id}" uses shape "${shape}", drawn as a card.`);
  const title = draw.measureLabel(vertex.text, fontSize, 650, undefined, vertex.labelType === 'markdown');
  const detail = meta?.detail ? draw.measureLabel(meta.detail, detailSize, 450) : undefined;
  const textWidth = Math.max(title.width, detail?.width ?? 0);
  const textHeight = title.height + (detail ? detail.height + 4 : 0);

  let width = Math.max(architecture ? 130 : 94, textWidth + 2 * nodePadding);
  let height = Math.max(48, textHeight + 2 * Math.max(9, nodePadding / 2));

  if (shape === 'diamond') {
    width = Math.max(width, 2 * textWidth + nodePadding);
    height = Math.max(height, 2 * textHeight + nodePadding, width * 0.4);
  } else if (isCircle(shape)) {
    width = height = Math.max(height, Math.hypot(textWidth, textHeight) + 2 * nodePadding);
  } else if (shape === 'cylinder') {
    height += 14;
  } else if (shape === 'hexagon') {
    width += 20;
  }
  return { id, shape, title, detail, parent, tone, width, height };
}

function shapePort(point: Point, position: LayoutModelNode | undefined, shape: string | undefined, side: Side): Point {
  if (!position || !shape || (!isCircle(shape) && shape !== 'diamond')) return point;
  const { x, y, width, height } = position;
  const vertical = side === 'top' || side === 'bottom';
  const across = Math.min(1, vertical ? (2 * Math.abs(point.x - x)) / width : (2 * Math.abs(point.y - y)) / height);
  const factor = shape === 'diamond' ? 1 - across : Math.sqrt(1 - across * across);
  return vertical ? { x: point.x, y: y + (side === 'top' ? -1 : 1) * (height / 2) * factor } : { x: x + (side === 'left' ? -1 : 1) * (width / 2) * factor, y: point.y };
}

function drawNode(draw: Drawing, node: NodeView, position: LayoutModelNode) {
  const { colors: c, fontSize, detailSize } = draw.theme;
  const box = toBox(position);
  const fill = node.shape === 'diamond' ? c.decisionFill : node.tone === 'primary' ? c.primaryFill : node.tone === 'secondary' ? c.secondaryFill : c.surface;
  const border = node.shape === 'diamond' ? c.decisionBorder : node.tone === 'primary' ? c.primaryBorder : node.tone === 'secondary' ? c.secondaryBorder : c.border;
  const { x, y, width: w, height: h } = box;
  const cx = position.x;
  const cy = position.y;
  if (node.shape === 'diamond') {
    draw.path(`M ${cx} ${y} L ${x + w} ${cy} L ${cx} ${y + h} L ${x} ${cy} Z`, border, 1, undefined, fill);
  } else if (isCircle(node.shape)) {
    draw.circle(position, w / 2, fill, border);
    if (node.shape === 'doublecircle') draw.circle(position, w / 2 - 4, 'none', border);
  } else if (node.shape === 'hexagon') {
    draw.path(`M ${x + 10} ${y} H ${x + w - 10} L ${x + w} ${cy} L ${x + w - 10} ${y + h} H ${x + 10} L ${x} ${cy} Z`, border, 1, undefined, fill);
  } else if (node.shape === 'cylinder') {
    const top = y + 7;
    const bottom = y + h - 7;
    draw.path(`M ${x} ${top} A ${w / 2} 7 0 0 1 ${x + w} ${top} V ${bottom} A ${w / 2} 7 0 0 1 ${x} ${bottom} Z`, border, 1, undefined, fill);
    draw.path(`M ${x} ${top} A ${w / 2} 7 0 0 0 ${x + w} ${top}`, border, 1);
  } else {
    draw.rect(box, fill, border, node.shape === 'stadium' ? h / 2 : undefined);
  }

  const detailHeight = node.detail ? node.detail.height + 4 : 0;
  draw.label(node.title, { x: cx, y: cy - detailHeight / 2 }, node.shape === 'diamond' ? c.decision : c.text, fontSize, 650);
  if (node.detail) draw.label(node.detail, { x: cx, y: cy + node.title.height / 2 + 2 }, c.muted, detailSize, 450);
}

function headOf(type: string): Head | undefined {
  if (type.endsWith('_point')) return 'arrow';
  if (type.endsWith('_cross')) return 'cross';
  if (type.endsWith('_circle')) return 'circle';
}

function depthOf(id: string, parents: ReadonlyMap<string, string>): number {
  const seen = new Set([id]);
  for (let parent = parents.get(id); parent !== undefined; parent = parents.get(parent)) {
    if (seen.has(parent)) throw new Error(`Subgraph "${id}" has circular membership.`);
    seen.add(parent);
  }
  return seen.size;
}

export function drawFlowchart(model: FlowModel, context: DiagramContext, architecture?: ArchitectureOptions) {
  const { theme } = context;
  const { colors: c, padding, nodeGap, rankGap, detailSize } = theme;
  const draw = new Drawing(theme);
  const parents = new Map<string, string>();
  for (const group of model.subgraphs) {
    for (const child of group.nodes) parents.set(child, group.id);
  }
  const groups = model.subgraphs.map((group) => ({ ...group, depth: depthOf(group.id, parents), label: draw.measureLabel(group.title, detailSize, 650, undefined, group.labelType === 'markdown') })).sort((a, b) => a.depth - b.depth);
  const nodes = model.vertices.map((vertex) => nodeView(vertex, parents.get(vertex.id), draw, context, architecture));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const mainPath = architecture?.mainPath ?? [];
  const mainPairs = new Set(mainPath.slice(1).map((next, i) => JSON.stringify([mainPath[i], next])));

  const edges = model.edges.map((edge) => ({
    ...edge,
    main: mainPairs.size > 0 ? mainPairs.has(JSON.stringify([edge.start, edge.end])) : edge.stroke !== 'dotted',
    label: edge.text ? draw.measureLabel(edge.text, detailSize, 520, undefined, edge.labelType === 'markdown') : undefined,
    head: headOf(edge.type),
  }));

  const position = layered({
    direction: directionOf(model.direction) ?? 'TB',
    nodes: nodes.map(({ id, width, height, parent }) => ({ id, width, height, parent })),
    groups: groups.map(({ id, dir, label }): LayoutGroup => ({
      id,
      parent: parents.get(id),
      direction: directionOf(dir),
      padding: { top: label.height + 29, bottom: 20, left: 20, right: 20 },
      title: label,
      titlePosition: 'top-left',
    })),
    edges: edges.map(({ id, start, end, length, label, head, type }): LayoutEdge => ({
      id,
      source: start,
      target: end,
      minLen: length ?? 1,
      label: label && { width: label.width + 14, height: label.height + 8 },
      heads: { target: head !== undefined, source: type.startsWith('double_') },
    })),
    diagramPadding: padding,
    spacing: { node: nodeGap, rank: rankGap, edge: 11 },
    routing: 'stepped',
    headRoom: 6 + theme.strokeWidth,
  });

  for (const group of groups) {
    const box = position.groups.get(group.id);
    if (box) draw.rect(toBox(box), c.group, c.border, theme.radius + 4);
  }

  for (const edge of edges) {
    const path = position.edges.get(edge.id);
    if (!path || path.points.length < 2 || edge.stroke === 'invisible') continue;
    const points: Point[] = [...path.points];
    const last = points.length - 1;
    points[0] = shapePort(points[0], position.nodes.get(edge.start), byId.get(edge.start)?.shape, path.ports.source);
    points[last] = shapePort(points[last], position.nodes.get(edge.end), byId.get(edge.end)?.shape, path.ports.target);
    const dashed = edge.stroke === 'dotted';
    const color = edge.main ? c.primary : architecture ? c.secondary : c.line;
    draw.connector(points, color, edge.head, edge.type.startsWith('double_') ? edge.head : undefined, dashed ? '5,5' : undefined, theme.strokeWidth * (edge.stroke === 'thick' ? 1.55 : 1));
  }

  for (const node of nodes) {
    const box = position.nodes.get(node.id);
    if (box) drawNode(draw, node, box);
  }

  for (const edge of edges) {
    const point = position.edges.get(edge.id)?.label;
    if (!edge.label || !point || edge.stroke === 'invisible') continue;
    const { width, height } = edge.label;
    draw.rect({ x: point.x - width / 2 - 6, y: point.y - height / 2 - 3, width: width + 12, height: height + 6 }, c.surface, 'none', 4);
    draw.label(edge.label, point, edge.main ? c.primary : c.muted, detailSize, 520);
  }

  for (const group of groups) {
    const box = position.groups.get(group.id);
    if (box) draw.label(group.label, { x: box.x - box.width / 2 + 13, y: box.y - box.height / 2 + group.label.height / 2 + 9 }, c.muted, detailSize, 650, 'start');
  }

  const title = model.title ? draw.measureLabel(model.title, theme.fontSize, 650) : undefined;
  if (!title) return draw.finish({ x: 0, y: 0, width: position.width, height: position.height });

  const titleHeight = title.height + padding;
  const width = Math.max(position.width, title.width + padding * 2);
  draw.label(title, { x: position.width / 2, y: -titleHeight / 2 }, c.text, theme.fontSize, 650);
  return draw.finish({ x: (position.width - width) / 2, y: -titleHeight, width, height: position.height + titleHeight });
}
