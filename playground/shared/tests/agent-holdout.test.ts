// @vitest-environment node
import { expect, it } from 'vitest';

import { assessmentPlan, runAssessment, suites } from '../../../bench/agent-visualization/assess';
import { grade } from '../../../bench/agent-visualization/grading';
import { holdout } from '../../../bench/agent-visualization/holdout';
import { resolveDiagram } from '../../agent/src/diagram-spec';
import { resolveChart } from '../../agent/src/resolve-chart';

import type { FigureView } from '../../agent/src/protocol';

function turn(id: string, number: number) {
  return holdout.find((item) => item.id === id)!.turns[number - 1];
}

function chart(id: string, number: number) {
  const step = turn(id, number);
  const initial = holdout.find((item) => item.id === id)!.initial;
  if (step.tool !== 'draw_chart' || initial?.source === 'diagram') throw new Error(step.question);
  return { check: step.check, view: resolveChart(structuredClone(step.args), initial).view };
}

function diagram(id: string, number: number) {
  const step = turn(id, number);
  if (step.tool !== 'draw_diagram') throw new Error(step.question);
  return { check: step.check, view: resolveDiagram(step.args).view };
}

it('验收集 v1 的题号、问句不与基础和复杂题重合，组内不超过五轮', () => {
  const existing = [...suites.basic, ...suites.complex];
  const ids = new Set(existing.map((item) => item.id));
  const questions = new Set(existing.flatMap((item) => item.turns.map((step) => step.question)));
  for (const { id, turns } of holdout) {
    expect(ids.has(id), id).toBe(false);
    ids.add(id);
    expect(turns.length).toBeGreaterThan(0);
    expect(turns.length).toBeLessThanOrEqual(5);
    for (const { question } of turns) {
      expect(questions.has(question), question).toBe(false);
      questions.add(question);
    }
  }
});

it('离线逐轮通过，读图后仍沿用初测选区，最后切回复测原图', async () => {
  const views: (FigureView | undefined)[] = [];
  const plan = assessmentPlan(['--suite', 'holdout']);
  expect(plan).toMatchObject({ live: false, maxRequests: 0, turns: 19 });
  const result = await runAssessment(plan, ({ sample, request }) => {
    if (sample.id === 'rehearsal-takes') views.push(request.view);
  });
  expect(result.summary).toMatchObject({ scenarios: 8, passedScenarios: 8, passed: 19, passedRead: 3, passedClarify: 3, drawTurns: 13, skipped: 0 });
  expect(views[1]).toMatchObject({ chart: { title: '初测' }, selection: ['序曲', '合唱'] });
  expect(views[2]).toEqual(views[1]);
  expect(views[3]).toMatchObject({ chart: { title: '复测', series: [{ values: [0.25, -1, 3.5] }] }, selection: [] });
});

it('旧图、选区和联动焦点都参与判分', () => {
  const revised = chart('rehearsal-takes', 4);
  expect(revised.check(chart('rehearsal-takes', 1).view)).toBe('values');
  expect(revised.check(chart('rehearsal-takes', 3).view)).toBe('labels');
  const swap = chart('linked-swap', 1);
  expect(swap.check({ ...swap.view, detail: { type: 'linked', focus: 'related' } })).toBe('mode');
  expect(swap.check({ ...swap.view, selection: ['周一', '周四'] })).toBe('selection');
});

it('要求上下布局、反向拉取和更换终点，不能串换同文回复或改错分支', () => {
  const insert = diagram('weather-hub', 1);
  const reverse = diagram('weather-hub', 2);
  const reroute = diagram('weather-hub', 3);
  expect(reverse.check(insert.view)).toBe('connections');
  expect(reroute.check(reverse.view)).toBe('connections');
  reroute.view.diagram.direction = 'LR';
  expect(reroute.check(reroute.view)).toBe('direction');
  const sequence = diagram('stage-cues', 2);
  const messages = sequence.view.diagram.edges;
  [messages[2], messages[3]] = [messages[3], messages[2]];
  expect(sequence.check(sequence.view)).toBe('order');
  const flow = diagram('proofread-edge', 2);
  const edges = flow.view.diagram.edges;
  [edges[0].label, edges[1].label] = [edges[1].label, edges[0].label];
  expect(flow.check(flow.view)).toBe('connections');
});

it('补充后须采纳新数据，不能保留冲突记录或把百分数写成小数', () => {
  const lap = chart('lap-conflict', 2);
  for (const time of [51, 54, 57]) {
    lap.view.chart.series[0].values[1] = time;
    expect(lap.check(lap.view)).toBe('values');
  }
  const attendance = chart('attendance-base', 2);
  attendance.view.chart.series[0].values = [0.75, 0.8];
  expect(attendance.check(attendance.view)).toBe('values');
});

it('缺报项已明确排除，不能再追问、丢掉零值或打乱排序', () => {
  const survey = turn('survey-scope', 1);
  const question = '请补充林地只数。';
  const result = grade(survey, [{ type: 'trace', trace: { model: 'mock', skill: true, tool: { name: 'ask_clarification', arguments: JSON.stringify({ question }) } } }, { type: 'text', text: question }, { type: 'done' }]);
  expect(result.failure).toBe('wrong-tool');
  const { check, view } = chart('survey-scope', 1);
  view.chart.labels.reverse();
  view.chart.series[0].values.reverse();
  expect(check(view)).toBe('order');
  view.chart.labels.shift();
  view.chart.series[0].values.shift();
  expect(check(view)).toBe('labels');
});

it('读数只接收单个正确数值，澄清须具体指出待确认的内容', () => {
  for (const step of holdout.flatMap(({ turns }) => turns)) {
    if (step.tool !== 'text') continue;
    if (step.intent === 'read') {
      expect(step.check(String(Number(step.reply) + 0.01))).toBe('answer-values');
      expect(step.check(String(-Number(step.reply)))).toBe('answer-values');
      expect(step.check(step.reply + '，0')).toBe('answer-format');
    } else {
      expect(step.check('请再提供一些信息好吗？')).toBe('missing-subject');
      expect(step.check('陶艺班报名人数、次圈、内文校对。')).toBe('no-question');
    }
  }
});
