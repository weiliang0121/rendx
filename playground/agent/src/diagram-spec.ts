import { ChartActionError } from './protocol.ts';

import type { DiagramOptions } from '@weiliang0121/rendx-diagram';
import type { DiagramSpec, DiagramView } from './protocol.ts';

export const diagramNames: Record<DiagramSpec['kind'], string> = { flowchart: '流程图', architecture: '架构图', sequence: '时序图' };

function fields(value: unknown, allowed: string[]): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).every((key) => allowed.includes(key));
}

// 标签会出现在引号、连线或消息内部。限定单行纯文本，保留常见技术名词及中文标点。
function label(value: unknown, limit = 32): value is string {
  return typeof value === 'string' && value.length <= limit && !!value.trim() && !value.includes('%%') && /^[\p{L}\p{M}\p{N} ._+/:,!?@%&()，、。？！：（）·—–-]+$/u.test(value);
}

function readDiagram(value: unknown, source: 'tool' | 'view'): DiagramSpec {
  if (!fields(value, ['kind', 'direction', 'nodes', 'edges', 'title'])) throw new ChartActionError('配图仅接受 kind、title、nodes、edges 和可选的 direction。');
  const { kind, direction, nodes, edges, title } = value;
  if (kind !== 'flowchart' && kind !== 'architecture' && kind !== 'sequence') throw new ChartActionError('配图类型无效。请选择 flowchart、architecture 或 sequence。');
  if (direction !== undefined && (kind === 'sequence' || (direction !== 'LR' && direction !== 'TD'))) throw new ChartActionError('流程图和架构图可设 LR 或 TD，时序图请省略 direction。');
  if (!label(title, 60)) throw new ChartActionError('请给配图一个不超过 60 字的单行纯文本标题。');
  const max = kind === 'sequence' ? 6 : 12;
  if (!Array.isArray(nodes) || nodes.length < 2 || nodes.length > max) throw new ChartActionError('请提供 2 到 ' + max + ' 个节点。');
  if (!Array.isArray(edges) || edges.length < 1 || edges.length > 20) throw new ChartActionError('请提供 1 到 20 条连线或消息。');
  const ids = new Set<string>();
  const participants = Array.from(nodes, (node) => {
    if (!fields(node, ['id', 'label']) || typeof node.id !== 'string' || !/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(node.id) || ids.has(node.id)) throw new ChartActionError('每个节点需要不同的 id，以字母开头，限 24 位字母、数字或下划线。');
    if (!label(node.label)) throw new ChartActionError('节点名须为 1 到 32 字单行纯文本，请移除标记或语法符号。');
    ids.add(node.id);
    return { id: node.id, label: node.label };
  });
  const connections = Array.from(edges, (edge) => {
    if (!fields(edge, ['from', 'to', 'label']) || typeof edge.from !== 'string' || typeof edge.to !== 'string' || !ids.has(edge.from) || !ids.has(edge.to)) throw new ChartActionError('每条连线的 from 和 to 都必须引用已定义的节点 id。');
    const { from, to } = edge;
    // 模型有时用空字符串表示无说明。仅在工具入口归一化，存档和时序消息仍按原契约校验。
    if (kind !== 'sequence' && (edge.label === undefined || (source === 'tool' && edge.label === ''))) return { from, to };
    if (!label(edge.label)) throw new ChartActionError('连线说明须为 1 到 32 字单行纯文本。时序图的每条消息都需要 label。');
    return { from, to, label: edge.label };
  });
  return { title, kind, ...(direction && { direction }), nodes: participants, edges: connections };
}

export function readDiagramView(value: unknown): DiagramView {
  if (!fields(value, ['source', 'diagram']) || value.source !== 'diagram') throw new ChartActionError('配图上下文无效。');
  return { source: 'diagram', diagram: readDiagram(value.diagram, 'view') };
}

export function resolveDiagram(args: unknown): { view: DiagramView; caption: string } {
  const diagram = readDiagram(args, 'tool');
  const { kind, edges } = diagram;
  const [, from, to, action] = diagramTable(diagram).rows[0];
  const first = from + ' → ' + to + (action ? '（' + action + '）' : '');
  const caption = kind === 'sequence' ? '共 ' + edges.length + ' 条消息，第一条是 ' + first + '。' : '可以先看 ' + first + '。';
  return { view: { source: 'diagram', diagram }, caption };
}

export function diagramTable(spec: DiagramSpec) {
  const names = new Map(spec.nodes.map(({ id, label }) => [id, label]));
  const headers = spec.kind === 'sequence' ? ['顺序', '发送方', '接收方', '消息'] : ['序号', '起点', '终点', '说明'];
  const rows = spec.edges.map(({ from, to, label }, i) => [String(i + 1), names.get(from)!, names.get(to)!, label ?? '']);
  return { headers, rows };
}

/** 仅编译已校验的声明。使用本地编号隔离用户的 id 与 Mermaid 保留字。 */
export function diagramData(spec: DiagramSpec): { source: string; options: DiagramOptions } {
  const { kind, nodes, edges, direction } = spec;
  const ids = new Map(nodes.map(({ id }, i) => [id, 'N' + i]));
  const sequence = kind === 'sequence';
  const lines = [sequence ? 'sequenceDiagram' : 'flowchart ' + (direction ?? (kind === 'architecture' ? 'LR' : 'TD'))];
  for (const { id, label: name } of nodes) {
    const key = ids.get(id)!;
    lines.push(sequence ? 'participant ' + key + ' as ' + name : key + '["' + name + '"]');
  }
  for (const { from, to, label: text } of edges) {
    const start = ids.get(from)!;
    const finish = ids.get(to)!;
    lines.push(sequence ? start + '->>' + finish + ': ' + text : start + ' -->' + (text ? '|"' + text + '"|' : '') + ' ' + finish);
  }
  const options: DiagramOptions = { kind };
  if (kind === 'architecture') {
    const destinations = new Set(edges.map(({ to }) => to));
    options.architecture = { nodes: Object.fromEntries(nodes.filter(({ id }) => !destinations.has(id)).map(({ id }) => [ids.get(id)!, { tone: 'primary' }])) };
  }
  return { source: lines.join('\n'), options };
}
