// @vitest-environment node

import { expect, it } from 'vitest';

import { decisionIntents } from '../../../bench/agent-visualization/decision-intents.ts';
import { grade } from '../../../bench/agent-visualization/grading.ts';
import { resolveDiagram } from '../../agent/src/diagram-spec.ts';
import { readRequest } from '../../agent/src/resolve-chart.ts';

function diagram(id: string) {
  const turn = decisionIntents.find((item) => item.id === 'decision-' + id)!.turns[0];
  if (turn.tool !== 'draw_diagram') throw new Error(turn.question);
  return { check: turn.check, view: resolveDiagram(turn.args).view };
}

it('同一批材料各自从空历史开始，按问题选择图解、直接回答或索取缺失信息', () => {
  const counts = { architecture: 0, sequence: 0, flowchart: 0, read: 0, clarify: 0 };
  expect(new Set(decisionIntents.map((item) => item.id)).size).toBe(20);
  for (const { id, initial, turns } of decisionIntents) {
    expect(id).toMatch(/^decision-/);
    expect(turns).toHaveLength(1);
    const [turn] = turns;
    const request = readRequest({ messages: [{ role: 'user', content: turn.question }], view: initial });
    expect(request.view).toEqual(initial);
    if (turn.tool === 'text') {
      counts[turn.intent]++;
      expect(turn.check(turn.reply), id).toBeNull();
    } else {
      expect(turn.tool).toBe('draw_diagram');
      expect(turn.question).not.toMatch(/流程图|时序图|架构图|flowchart|architecture|sequence/);
      const view = resolveDiagram(turn.args).view;
      counts[view.diagram.kind]++;
      expect(turn.check(view), id).toBeNull();
    }
  }
  expect(counts).toEqual({ architecture: 3, sequence: 3, flowchart: 2, read: 6, clarify: 6 });
});

it.each(['access', 'mirror', 'notice'])('同一段 %s 记录可画依赖或收发次序，判分区分两者并允许等价布局和标注', (id) => {
  const links = diagram(id + '-links');
  const messages = diagram(id + '-messages');
  expect(links.check(messages.view)).toBe('kind');
  expect(messages.check(links.view)).toBe('kind');
  const spec = links.view.diagram;
  spec.title = '调用关系';
  spec.direction = 'TD';
  spec.nodes.reverse();
  spec.nodes.forEach((node) => (node.id = 'new_' + node.id));
  spec.edges.reverse();
  spec.edges = spec.edges.map(({ from, to }) => ({ from: 'new_' + from, to: 'new_' + to, label: '调用' }));
  expect(links.check(links.view)).toBeNull();
  const [first] = spec.edges;
  first.label = messages.view.diagram.edges.find(({ from, to }) => 'new_' + from === first.from && 'new_' + to === first.to)!.label;
  expect(links.check(links.view)).toBeNull();
  first.label = '收到';
  expect(links.check(links.view)).toBe('connections');
  delete first.label;
  [first.to, first.from] = [first.from, first.to];
  expect(links.check(links.view)).toBe('connections');
  spec.edges.push({ from: first.to, to: first.from });
  expect(links.check(links.view)).toBe('connections');
  const events = messages.view.diagram.edges;
  events.reverse();
  expect(messages.check(messages.view)).toBe('order');
});

it('反向回执的接收方、检测回路、分支条件、汇合点都必须保留', () => {
  const notice = diagram('notice-messages');
  const feedback = notice.view.diagram.edges;
  [feedback[3], feedback[4]] = [feedback[4], feedback[3]];
  expect(notice.check(notice.view)).toBe('order');
  feedback[3].to = feedback[0].from;
  expect(notice.check(notice.view)).toBe('connections');
  const repair = diagram('repair-route');
  const loop = repair.view.diagram.edges;
  loop.reverse();
  expect(repair.check(repair.view)).toBeNull();
  loop.shift();
  expect(repair.check(repair.view)).toBe('connections');
  const sort = diagram('sort-route');
  const edges = sort.view.diagram.edges;
  [edges[0].label, edges[1].label] = [edges[1].label, edges[0].label];
  expect(sort.check(sort.view)).toBe('connections');
  [edges[0].label, edges[1].label] = [edges[1].label, edges[0].label];
  edges[3] = edges[2];
  expect(sort.check(sort.view)).toBe('connections');
});

it('读数保留负号和小数，拒绝列出多个候选、追问或顺手出图', () => {
  const trace = { model: 'fixture', skill: true };
  const chart = { view: diagram('repair-route').view, caption: '工单' };
  for (const { turns } of decisionIntents) {
    const [turn] = turns;
    if (turn.tool !== 'text') continue;
    expect(grade(turn, [{ type: 'trace', trace }, { type: 'text', text: turn.reply }, { type: 'chart', ...chart }, { type: 'done' }]).failure).toBe('unexpected-draw');
    if (turn.intent !== 'read') continue;
    expect(turn.check(' ' + turn.reply.replace('-', '−') + '。')).toBeNull();
    expect(turn.check(String(-Number(turn.reply)))).toBe('answer-values');
    expect(turn.check(turn.reply + '，0')).not.toBeNull();
    const tool = { name: 'ask_clarification' as const, arguments: JSON.stringify({ question: turn.reply }) };
    expect(grade(turn, [{ type: 'trace', trace: { ...trace, tool } }, { type: 'text', text: turn.reply }, { type: 'done' }]).failure).toBe('unexpected-clarification');
  }
});

it.each([
  ['repair-read', '共检测了三次。', '初检一次，返修两次，共 3 次。', '检测了3次，实际共4次。'],
  ['orders-read', '框选的 3 天一共 342 单。', '周三到周五共 96 + 135 + 111 = 342 单。', '其中342单来自网页，总数390单。'],
  ['training-read', '晨班有十人没有结业。', '40 − 30 = 10 人。', '晨班有10人结业，没结业的有30人。'],
  ['stock-read', '散装一共有二十七支。', '西柜有 19 支，南柜有 8 支，合计 27 支。', '27 盒。'],
])('%s 未限定答题格式，接受自然回答但拒绝夹带正确数字的错误结论', (id, answer, calculation, wrong) => {
  const turn = decisionIntents.find((item) => item.id === 'decision-' + id)!.turns[0];
  if (turn.tool !== 'text' || turn.intent !== 'read') throw new Error(id);
  expect(turn.question).not.toMatch(/只|阿拉伯|数字|画图/);
  expect(turn.check(answer)).toBeNull();
  expect(turn.check(calculation)).toBeNull();
  expect(turn.check(wrong)).not.toBeNull();
  expect(turn.check('答案不是' + turn.reply)).not.toBeNull();
  expect(turn.check(turn.reply + '0')).not.toBeNull();
});

it.each([
  ['repair-choice', '想走哪条路径？', '请指出工单首次检测后是交付还是返修。', '检测结果', '要画哪种图？'],
  ['orders-amount', '这几天的销售金额分别是多少？', '麻烦给出每天的成交额。', '销售额', '请提供每天的订单量。'],
  ['training-base', '报名参加晚班的有几位？', '能告诉我晚班的总人数吗？', '晚班报名人数', '请补充晚班的结业人数。'],
  ['stock-conversion', '一盒装几支？', '请说明盒与支的换算关系。', '每盒支数', '请告诉我东柜一共有几盒。'],
  ['votes-missing', '绿组拿了几票？', '能否提供绿组的得票数？', '绿组的得票数', '请提供蓝组票数。'],
  ['balance-conflict', '周二是 9 吨还是 6 吨？', '请指出星期二的正确记录。', '周二净流入量', '周三的实际值是多少？'],
])('%s 识别多种追问，拒绝只提到主题或索取其他信息', (id, question, request, subject, unrelated) => {
  const turn = decisionIntents.find((item) => item.id === 'decision-' + id)!.turns[0];
  if (turn.tool !== 'text' || turn.intent !== 'clarify') throw new Error(id);
  expect(turn.check(question)).toBeNull();
  expect(turn.check(request)).toBeNull();
  expect(turn.check('请补充详细信息。')).toBe('missing-subject');
  expect(turn.check('缺少' + subject + '。')).toBe('no-question');
  expect(turn.check('我不知道' + subject + '是什么。')).toBe('no-question');
  expect(turn.check(subject + '还不确定，想画什么图？')).not.toBeNull();
  expect(turn.check(unrelated)).not.toBeNull();
});

it.each([
  ['orders-read', '框选日期共 342 单，其中 App 210 单、Web 132 单。', '共 342 单，其中 Web 210 单、App 132 单。'],
  ['training-read', '晨班报名 40 人，结业 30 人，未结业的有 10 人。', '晨班没结业 30 人，结业 10 人。'],
  ['stock-read', '散装合计 27 支。东柜的 4 盒未计入。', '散装合计 27 支。东柜有 4 支。'],
  ['repair-read', '第一次检测后返修，第二次仍故障，第三次合格，共检测三次。', '第一次检测后返修，合计三次或四次。'],
  ['balance-conflict', '周二的日净流入量有两份记录（6 吨和 9 吨），以哪一份为当天真值？', '周二记录有冲突，你要哪种颜色？'],
])('%s 分开核对题干事实、目标结果和澄清对象', (id, evidence, wrong) => {
  const turn = decisionIntents.find((item) => item.id === 'decision-' + id)!.turns[0];
  if (turn.tool !== 'text') throw new Error(id);
  expect(turn.check(evidence)).toBeNull();
  expect(turn.check(wrong)).not.toBeNull();
});
