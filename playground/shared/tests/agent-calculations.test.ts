// @vitest-environment node

import { expect, it } from 'vitest';

import { calculations } from '../../../bench/agent-visualization/calculations';
import { dataset } from '../../../bench/agent-visualization/catalog';
import { grade } from '../../../bench/agent-visualization/grading';
import { calculationAnswer } from '../../agent/src/calculation';
import { readRequest } from '../../agent/src/resolve-chart';

const readings = calculations.map(({ id, initial, turns }) => {
  const [turn] = turns;
  if (turns.length !== 1 || initial?.source !== 'custom' || turn.tool !== 'text' || turn.intent !== 'read' || !turn.calculation) throw new Error(id);
  return { id, initial, turn, query: turn.calculation };
});

it('固定独立计算题的题目和判分指纹，每种运算三题，均覆盖整图和选区', () => {
  expect(dataset('calculations')).toMatchObject({ version: 1, hash: 'c7538b681628b1653bb0df3bc99546be8f66af4423b7eebb703d6863ef9dfa02' });
  expect(calculations).toHaveLength(15);
  expect(new Set(calculations.map(({ id }) => id)).size).toBe(15);
  for (const operation of ['sum', 'maxGap', 'difference', 'rank', 'share']) {
    const scopes = readings.filter(({ query }) => query.operation === operation).map(({ query }) => query.scope);
    expect(scopes).toHaveLength(3);
    expect(scopes).toEqual(expect.arrayContaining(['visible', 'selection']));
  }
});

it.each(readings)('$id 从单轮原图开始，普通回复和宿主计算均须符合独立答案', ({ id, initial, turn, query }) => {
  expect(id).toMatch(/^calc-/);
  const request = readRequest({ messages: [{ role: 'user', content: turn.question }], view: initial });
  expect(request.view).toEqual(initial);
  expect(turn.question).not.toContain(turn.reply);
  if (query.scope === 'selection') {
    expect(initial.selection.length).toBeGreaterThan(1);
    expect(initial.selection.length).toBeLessThan(initial.chart.labels.length);
  }
  const tool = { name: 'calculate_chart' as const, arguments: JSON.stringify(query) };
  const computed = calculationAnswer(tool, request.view);
  expect(turn.check(computed)).toBeNull();
  const response = grade(turn, [{ type: 'trace', trace: { model: 'offline', skill: false } }, { type: 'text', text: turn.reply }, { type: 'done' }]);
  expect(response.failure).toBeNull();
  expect(turn.check(turn.reply + ' 或 0')).not.toBeNull();
  expect(turn.check('答案是' + turn.reply)).not.toBeNull();
});

it.each(readings)('$id 拒绝错数、比例与百分数混淆、名次缺漏和并列换序', ({ initial, turn, query }) => {
  const { check, reply } = turn;
  const { series, operation } = query;
  const { chart } = initial;
  if (operation === 'rank') {
    const names = reply.split('、');
    const values = chart.series.find(({ name }) => name === series)!.values;
    const tied = names.findIndex((label, i) => i > 0 && values[chart.labels.indexOf(label)] === values[chart.labels.indexOf(names[i - 1])]);
    expect(tied).toBeGreaterThan(0);
    expect(check(names.slice(1).join('、'))).toBe('order');
    expect(check(names.join(','))).toBe('order');
    expect(check(names.join('、 ') + '、' + names[0])).toBe('order');
    [names[tied - 1], names[tied]] = [names[tied], names[tied - 1]];
    expect(check(names.join('、'))).toBe('order');
    return;
  }
  const value = Number(reply);
  expect(chart.series.flatMap(({ values }) => values)).not.toContain(value);
  const decimal = reply.replace('-', '−') + (reply.includes('.') ? '0' : '.0');
  expect(check(decimal)).toBeNull();
  expect(check(decimal + '00000000000000001')).toBe('answer-values');
  expect(check(String(-value))).toBe('answer-values');
  expect(check(String(value + 0.01))).toBe('answer-values');
  expect(check(reply + chart.unit)).toBe('answer-format');
  if (operation === 'share') {
    expect(check(reply + '%')).toBeNull();
    expect(check(reply + '％')).toBeNull();
    expect(check(String(value / 100))).toBe('answer-values');
    expect(check(reply + '%%')).toBe('answer-format');
  } else expect(check(reply + '%')).toBe('answer-format');
});
