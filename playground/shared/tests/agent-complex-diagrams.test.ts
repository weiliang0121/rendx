// @vitest-environment node

import { expect, it } from 'vitest';

import { complexDiagrams } from '../../../bench/agent-visualization/complex-diagrams.ts';
import { resolveDiagram } from '../../agent/src/diagram-spec.ts';
import { readRequest } from '../../agent/src/resolve-chart.ts';

import type { DiagramView } from '../../agent/src/protocol.ts';
import type { ChallengeTurn } from '../../../bench/agent-visualization/challenges.ts';

const [expense, pickup] = complexDiagrams;

function drawing(turn: ChallengeTurn) {
  if (turn.tool !== 'draw_diagram') throw new Error(turn.question);
  return { check: turn.check, view: resolveDiagram(turn.args).view };
}

it('从给定原图逐轮解析六个预设输出，忽略节点排列和流程图连线排列', () => {
  expect(complexDiagrams.map(({ id, turns }) => [id, turns.length])).toEqual([
    ['expense-flow', 3],
    ['pickup-sequence', 3],
  ]);
  for (const scenario of complexDiagrams) {
    let previous = scenario.initial!;
    for (const turn of scenario.turns) {
      const request = readRequest({ view: previous, messages: [{ role: 'user', content: turn.question }] });
      expect(request.view).toEqual(previous);
      const { check, view } = drawing(turn);
      expect(check(previous)).not.toBeNull();
      view.diagram.nodes.reverse();
      if (view.diagram.kind === 'flowchart') view.diagram.edges.reverse();
      expect(check(view), turn.question).toBeNull();
      previous = view;
    }
  }
});

it('改名须保留两条驳回分支，插入步骤不能留下直达路径，删主管后仍能重新提交', () => {
  const [rename, insert, remove] = expense.turns.map(drawing);
  const edges = rename.view.diagram.edges;
  const rejected = edges.filter((edge) => edge.label === '驳回');
  expect(rejected).toHaveLength(2);
  rejected[0].from = rejected[1].from;
  expect(rename.check(rename.view)).toBe('connections');

  const id = (view: DiagramView, label: string) => view.diagram.nodes.find((node) => node.label === label)!.id;
  insert.view.diagram.edges.push({ from: id(insert.view, '财务复核'), to: id(insert.view, '出纳打款'), label: '通过' });
  expect(insert.check(insert.view)).toBe('connections');
  remove.view.diagram.edges = remove.view.diagram.edges.filter((edge) => edge.to !== id(remove.view, '提交报销'));
  expect(remove.check(remove.view)).toBe('connections');
});

it('重试须在平台繁忙之后，只有重试和对应回执改走备用平台', () => {
  const [convert, retry, reroute] = pickup.turns.map(drawing);
  expect(convert.check(pickup.initial!)).toBe('kind');
  const messages = retry.view.diagram.edges;
  [messages[4], messages[5]] = [messages[5], messages[4]];
  expect(retry.check(retry.view)).toBe('order');
  messages.splice(4, 1);
  expect(retry.check(retry.view)).toBe('connections');

  const edges = reroute.view.diagram.edges;
  [edges[3].to, edges[5].to] = [edges[5].to, edges[3].to];
  expect(reroute.check(reroute.view)).toBe('order');
  [edges[3].to, edges[5].to] = [edges[5].to, edges[3].to];
  edges[6].from = edges[4].from;
  expect(reroute.check(reroute.view)).toBe('connections');
});
