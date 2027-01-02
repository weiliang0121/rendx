// @vitest-environment node
import { createDiagram } from '@weiliang0121/rendx-diagram';
import { describe, expect, it } from 'vitest';

import { diagramData, diagramTable, readDiagramView, resolveDiagram } from '../../agent/src/diagram-spec';
import { ChartActionError, orderChart } from '../../agent/src/protocol';
import { createAgentFigures, projectSession } from '../../agent/src/replay';
import { canReplaceView, isSession, validView } from '../../agent/src/session';
import { examples } from '../../agent/src/suggestions';

import type { DiagramSpec, View } from '../../agent/src/protocol';
import type { Answer, Question, Session } from '../../agent/src/session';

const spec: DiagramSpec = {
  title: '用户登录',
  kind: 'sequence',
  nodes: [
    { id: 'end', label: 'Web App' },
    { id: 'constructor', label: '登录服务' },
  ],
  edges: [
    { from: 'end', to: 'constructor', label: '提交申请' },
    { from: 'constructor', to: 'end', label: '返回结果' },
  ],
};
const { view } = resolveDiagram(spec);
const flow = resolveDiagram({ ...spec, kind: 'flowchart', direction: 'LR' }).view;
const chart: View = { source: 'daily', chart: orderChart('daily', ['周一'], 'line'), selection: [] };
const target = { figure: 0, revision: 0 };
const ask: Question = { type: 'ask', at: 1, text: '改成流程图', skill: true, target, view };
const answer: Answer = { type: 'answer', at: 2, text: '已修改', modelText: '', status: 'ok', elapsedMs: 5, trace: { model: '模拟模型', skill: true, tool: { name: 'draw_diagram', arguments: '仅供核对' } }, view: flow, activate: true, replace: target };
const session: Session = { version: 1, id: '配图', createdAt: 0, updatedAt: 2, initial: { answer: '', view }, skill: true, events: [ask, answer] };

describe('配图的受限声明', () => {
  it.each(['architecture', 'flowchart'])('%s 工具调用的空串等同于省略连线说明，归档只接受规范形式', (kind) => {
    const edge = { from: 'end', to: 'constructor' };
    const input = { ...spec, kind, edges: [{ ...edge, label: '' }, spec.edges[1]] };
    const result = resolveDiagram(input);
    expect(result).toEqual(resolveDiagram({ ...input, edges: [edge, spec.edges[1]] }));
    expect(result.view.diagram.edges[0]).not.toHaveProperty('label');
    expect(readDiagramView(result.view)).toEqual(result.view);
    expect(() => readDiagramView({ source: 'diagram', diagram: input })).toThrow(ChartActionError);
    for (const label of [null, ' ', '\n', 0]) expect(() => resolveDiagram({ ...input, edges: [{ ...edge, label }] })).toThrow(ChartActionError);
  });

  it('时序消息和节点名始终拒绝空字符串', () => {
    expect(() => resolveDiagram({ ...spec, edges: [{ ...spec.edges[0], label: '' }] })).toThrow(ChartActionError);
    expect(() => resolveDiagram({ ...spec, kind: 'flowchart', nodes: [{ ...spec.nodes[0], label: '' }, spec.nodes[1]] })).toThrow(ChartActionError);
  });

  it('本地示例和转换结果使用与模型相同的校验，均能在 Node 完成布局', () => {
    const kinds = new Set<string>();
    for (const { action } of examples()) {
      if (!('kind' in action)) continue;
      const initial = resolveDiagram(action).view;
      kinds.add(initial.diagram.kind);
      if (initial.diagram.kind === 'flowchart') expect(examples(initial).map(({ text }) => text)).not.toContain('改成时序图');
      for (const spec of [action, ...examples(initial).map((item) => item.action)]) {
        const { view } = resolveDiagram(spec);
        const { source, options } = diagramData(view.diagram);
        const rendered = createDiagram(source, options);
        expect(rendered.kind).toBe(view.diagram.kind);
        expect(rendered.width).toBeGreaterThan(0);
        expect(rendered.height).toBeGreaterThan(0);
        expect(rendered.warnings).toEqual([]);
        expect(diagramTable(view.diagram).rows).toEqual(diagramTable(initial.diagram).rows);
      }
    }
    expect([...kinds].sort()).toEqual(['architecture', 'flowchart', 'sequence']);
  });

  it('本地编号隔离语法关键字。连接表保留顺序和原始文字', () => {
    expect(diagramTable(spec).rows).toEqual([
      ['1', 'Web App', '登录服务', '提交申请'],
      ['2', '登录服务', 'Web App', '返回结果'],
    ]);
    const { source, options } = diagramData(spec);
    expect(source).not.toContain('constructor');
    expect(source).toContain('N0->>N1: 提交申请');
    expect(createDiagram(source, options).warnings).toEqual([]);
    const plain = resolveDiagram({ ...spec, kind: 'architecture', edges: [{ from: 'end', to: 'constructor' }] }).view;
    expect(diagramTable(plain.diagram).rows[0]).toEqual(['1', 'Web App', '登录服务', '']);
    expect(examples(plain).some(({ text }) => text.includes('时序图'))).toBe(false);
  });

  it.each([{ kind: 'graph' }, { direction: 'TD' }, { title: ' ' }, { title: '长'.repeat(61) }, { source: 'sequenceDiagram' }, { figure: 0 }, { edges: [] }, { nodes: [] }, { nodes: [spec.nodes[0], spec.nodes[0]] }, { nodes: Array.from({ length: 7 }, (_, i) => ({ id: 'n' + i, label: String(i) })) }, { nodes: [spec.nodes[0], { id: 'bad id', label: '标签' }] }, { nodes: [spec.nodes[0], { id: 'constructor', label: '语法\nend' }] }, { edges: [{ from: 'end', to: 'unknown', label: '未定义' }] }, { edges: [{ from: 'end', to: 'constructor' }] }, { edges: Array(21).fill(spec.edges[0]) }, { edges: [{ ...spec.edges[0], label: '消息;end' }] }, { edges: [{ ...spec.edges[0], label: '%%指令' }] }, { edges: [{ ...spec.edges[0], label: '<b>消息</b>' }] }, { edges: [{ ...spec.edges[0], extra: true }] }])('拒绝格式、引用或大小无效的声明 %#', (change) => {
    const diagram = { ...spec, ...change };
    expect(() => resolveDiagram(diagram)).toThrow(ChartActionError);
    expect(validView({ source: 'diagram', diagram })).toBe(false);
    expect(isSession({ ...session, initial: { answer: '', view: { source: 'diagram', diagram } }, events: [] })).toBe(false);
  });
});

describe('配图跨轮更新与归档', () => {
  it('切换图种保留图号，版本快照与原始参数隔离', () => {
    const input = structuredClone(session);
    expect(isSession(input)).toBe(true);
    const frames = projectSession(input);
    expect(frames.map(({ figure, view }) => [figure, view.source === 'diagram' && view.diagram.kind])).toEqual([
      [0, 'sequence'],
      [0, 'flowchart'],
    ]);
    expect(JSON.stringify(frames)).not.toContain('仅供核对');
    expect(readDiagramView(view)).not.toBe(view);
    expect(() => readDiagramView({ ...view, chart: chart.chart })).toThrow();
    expect(canReplaceView(view, chart)).toBe(false);
    expect(canReplaceView(chart, view)).toBe(false);
    expect(isSession({ ...session, events: [ask, { ...answer, view: chart }] })).toBe(false);
    expect(isSession({ ...session, events: [{ ...ask, view: flow }, answer] })).toBe(false);
  });
  it('查看关系表会推进版本，导出不推进，拒绝对配图进行订单操作', () => {
    const figures = createAgentFigures();
    figures.draw(view);
    figures.interact({ type: 'table', figure: 0, open: true });
    expect(figures.preview(target, flow)).toMatchObject({ ok: false, reason: 'stale' });
    expect(() => figures.interact({ type: 'select', figure: 0, labels: [] })).toThrow();
    const valid = (action: object) => isSession({ ...session, events: [{ ...action, figure: 0, at: 1 }] });
    expect(valid({ type: 'export' })).toBe(true);
    expect(valid({ type: 'table', open: true })).toBe(true);
    expect(valid({ type: 'table', open: true, panel: 'related' })).toBe(false);
    expect(valid({ type: 'select', labels: [] })).toBe(false);
    expect(valid({ type: 'detail', detail: { type: 'dispatch', percent: 30 } })).toBe(false);
    expect(isSession({ ...session, events: [ask, { type: 'export', at: 1, figure: 0 }, answer] })).toBe(true);
    expect(isSession({ ...session, events: [ask, { type: 'table', open: true, at: 1, figure: 0 }, answer] })).toBe(false);
  });
});
