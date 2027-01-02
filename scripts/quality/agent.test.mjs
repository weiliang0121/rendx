import assert from 'node:assert/strict';
import { test } from 'node:test';

import { changedFields, offlineSummary } from './agent.mjs';

const hash = 'a'.repeat(64);
const plan = { suite: 'example', version: 1, hash, repeat: 1, cases: ['first', 'next'], live: false, maxRequests: 0 };
const complete = { attempted: 2, passed: 2, misses: [] };
const report = { ...plan, model: null, ...complete };

test('离线检查拒绝仅输出计划、重复题号、实测、漏跑、错题与最后一题中断的批次', () => {
  assert.deepEqual(offlineSummary('example', report), { version: 1, hash, cases: 2, passed: 2 });
  for (const changes of [{ live: true }, { model: 'deepseek' }, { cases: [] }, { cases: ['same', 'same'] }, { attempted: 1 }, { passed: 1 }, { misses: [{ round: 1 }] }, { interrupted: true }, { levels: [{ attempted: 1, passed: 1 }] }]) {
    assert.throws(() => offlineSummary('example', { ...report, ...changes }));
  }
  assert.throws(() => offlineSummary('example', plan));
  assert.throws(() => offlineSummary('example', { ...plan, model: null }));
});

test('绑定必须包含两个完整组，忽略原始请求、时延和用量', () => {
  const original = { ...complete, variant: 'original', question: '私有问题', p50Ms: 42, tokens: { total: 123 } };
  const renamed = { ...complete, variant: 'renamed' };
  const check = (groups) => offlineSummary('binding', { ...plan, suite: 'binding', model: null, groups });
  assert.deepEqual(check([original, renamed]), { version: 1, hash, cases: 2, passed: 4 });
  for (const groups of [[original], [renamed, original], [original, { ...renamed, passed: 1 }]]) assert.throws(() => check(groups));
});

test('对话总数一致时依然检查每个题号与轮次，重复结果不能填补漏跑', () => {
  const dataset = { suite: 'basic', hash, version: 1, cases: [{ id: 'a', turns: 2 }] };
  const metrics = { planned: 2, attempted: 2, passed: 2, completed: 1 };
  const run = (turns) => offlineSummary('agent', { live: false, repeat: 1, model: 'offline', dataset, groups: [{ metrics, results: turns.map((turn) => ({ id: 'a', round: 1, turn, failure: null })) }] });
  assert.equal(run([1, 2]).passed, 2);
  assert.throws(() => run([1, 1]));
  assert.throws(() => run([1]));
});

test('读者成绩不能充当题序自检，布局和标注检查保留可定位的变化', () => {
  const reading = { kind: 'self-check', version: 2, groups: 6, tasks: 9, presentations: 27 };
  assert.equal(offlineSummary('reading', reading).presentations, 27);
  assert.throws(() => offlineSummary('reading', { ...reading, kind: 'summary' }));
  const auto = { labels: 10, external: 1, maxExtraTop: 34, overflow: 0, overlaps: 0, obstructed: 0 };
  const layout = { suite: 'annotations', samples: 1, comparisons: 2, auto, bySize: [{ comparisons: 2 }] };
  const previous = offlineSummary('annotations', layout);
  const next = offlineSummary('annotations', { ...layout, auto: { ...auto, external: 2 } });
  assert.deepEqual(changedFields({ layout: previous, removed: {} }, { layout: next, added: {} }), ['layout.auto.external', 'removed', 'added']);
  assert.throws(() => offlineSummary('annotations', { ...layout, auto: { ...auto, overflow: 1 } }));
  const mode = { width: 320, mode: 'compact', checked: 2, labels: 0, steps: 0, lenses: 0, tooFew: 1, tooMany: 0 };
  const density = { ...report, suite: 'density', widths: [320], modes: ['compact', 'adaptive'], byMode: [mode, { ...mode, mode: 'adaptive' }] };
  assert.equal(offlineSummary('density', density).layouts['320/compact'].tooFew, 1);
  assert.throws(() => offlineSummary('density', { ...density, byMode: [mode, mode] }));
});
