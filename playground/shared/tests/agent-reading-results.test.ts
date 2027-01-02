// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';

import { evaluateReading } from '../../../bench/agent-visualization/reading';
import { studyOrder } from '../../agent/src/reading-order';
import { READING_VERSION, readReadingReport, summarizeReading } from '../../agent/src/reading-results';

import type { ReadingReport } from '../../agent/src/reading-results';

function report(group = 1): ReadingReport {
  const trials = studyOrder(group).map(({ task, mode }, i) => ({ id: task.id, mode, choice: task.correct, elapsedMs: 100 + i, interrupted: false }));
  return { version: READING_VERSION, session: crypto.randomUUID(), group, trials };
}

it('拒绝不完整、换组、错序、夹带评分和未知字段的记录', () => {
  const raw = report();
  const trial = raw.trials[0];
  const patch = (fields: object) => ({ ...raw, trials: [{ ...trial, ...fields }, ...raw.trials.slice(1)] });
  const parsed = readReadingReport(raw);
  expect(parsed).toEqual(raw);
  expect(parsed.trials[0]).not.toBe(trial);
  for (const input of [null, [], {}, ...[0, 1.5, 3, '1', '2', null].map((version) => ({ ...raw, version })), { ...raw, name: '读者' }, { ...raw, session: 'name' }, { ...raw, session: raw.session + ' ' }, ...[-1, 0, 1.5, 2, 7, '1'].map((group) => ({ ...raw, group })), { ...raw, trials: raw.trials.slice(1) }, { ...raw, trials: raw.trials.concat(trial) }, { ...raw, trials: [...raw.trials].reverse() }, { ...raw, trials: new Array(9) }, patch({ id: raw.trials[1].id }), patch({ mode: 'other' }), patch({ correct: true }), patch({ interrupted: 1 }), ...[-1, 4, 0.5, '2', true, undefined].map((choice) => patch({ choice })), ...[-1, 0.1, '1', null, Number.MAX_SAFE_INTEGER + 1, NaN, Infinity].map((elapsedMs) => patch({ elapsedMs }))]) expect(() => readReadingReport(input)).toThrow();
});

it('v1 沿用原题库判分并保留版本，两版记录不能混合统计', () => {
  const old: ReadingReport = { ...report(2), version: 1 };
  old.trials[0].choice = null;
  const current = report(3);
  expect(readReadingReport(old)).toEqual(old);
  expect(() => readReadingReport({ ...old, trials: old.trials.slice(1) })).toThrow('全部正式题');
  const summary = summarizeReading([old]);
  expect(summary.version).toBe(1);
  expect(summary.modes.map((mode) => mode.correct)).toEqual([3, 2, 3]);
  expect(() => summarizeReading([old, current])).toThrow('按版本分别汇总');
  expect(() => summarizeReading([current, old])).toThrow('按版本分别汇总');
});

it('答对但中断只计正确，跳过和错误保留在分母里，偶数中位数保留半毫秒', () => {
  const data = report();
  const plain = data.trials.filter((t) => t.mode === 'plain');
  plain[0].elapsedMs = 0;
  plain[1].elapsedMs = 301;
  plain[2].interrupted = true;
  const annotated = data.trials.filter((t) => t.mode === 'annotated');
  annotated[0].choice = null;
  annotated[1].choice = (annotated[1].choice! + 1) % 4;
  annotated[2].elapsedMs = 555;
  for (const t of data.trials.filter((t) => t.mode === 'adaptive')) t.choice = null;
  const summary = summarizeReading([data]);
  expect(summary.modes).toEqual([
    { mode: 'plain', total: 3, correct: 3, accuracy: 1, skipped: 0, interrupted: 1, timed: 2, medianMs: 150.5 },
    { mode: 'annotated', total: 3, correct: 1, accuracy: 1 / 3, skipped: 1, interrupted: 0, timed: 1, medianMs: 555 },
    { mode: 'adaptive', total: 3, correct: 0, accuracy: 0, skipped: 3, interrupted: 0, timed: 0, medianMs: null },
  ]);
  expect(summary.tasks[0].modes.map((m) => m.accuracy)).toEqual([1, null, null]);
  expect(summary.groups).toEqual([1, 0, 0, 0, 0, 0]);
  expect(summary.warnings).toHaveLength(2);
  expect(summary.families.map((item) => item.family)).toEqual(['value', 'trend', 'difference']);
  for (const family of summary.families) expect(family.modes.map((m) => m.total)).toEqual([1, 1, 1]);
});

it('按场次去重并校验，六组齐全且均衡时不再提示分组差异', () => {
  const reports = Array.from({ length: 6 }, (_, i) => report(i + 1));
  const first = reports[0];
  expect(() => summarizeReading([...reports, { ...first, session: first.session.toUpperCase() }])).toThrow('重复');
  expect(() => summarizeReading([{ ...first, trials: [] }])).toThrow();
  const summary = summarizeReading(reports);
  expect(summary).toMatchObject({ sessions: 6, groups: [1, 1, 1, 1, 1, 1], warnings: [] });
  for (const mode of summary.modes) expect(mode).toMatchObject({ total: 18, correct: 18, timed: 18, medianMs: 104 });
  for (const family of summary.families) expect(family.modes.map((m) => m.total)).toEqual([6, 6, 6]);
  expect(summary.tasks.map((item) => item.id)).toEqual(first.trials.map((t) => t.id));
  for (const [i, item] of summary.tasks.entries()) for (const m of item.modes) expect(m).toMatchObject({ total: 2, medianMs: 100 + i });
  expect(summarizeReading([...reports, report()]).warnings).toHaveLength(1);
});

it('无文件时只做自检。汇总和报错均不披露原始作答、场次号或路径', ({ onTestFinished }) => {
  const checked = evaluateReading([]);
  expect(checked).toMatchObject({ kind: 'self-check', version: 2, groups: 6, tasks: 9, presentations: 27 });
  expect(checked).not.toHaveProperty('modes');
  const folder = mkdtempSync(join(tmpdir(), 'rendx-reading-'));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  const data = report();
  const file = join(folder, data.session + '.json');
  writeFileSync(file, JSON.stringify(data));
  const output = evaluateReading([file]);
  expect(output).toMatchObject({ kind: 'summary', version: 2, sessions: 1 });
  expect(JSON.stringify(output)).not.toMatch(/session"|trials|choice/);
  expect(JSON.stringify(output)).not.toContain(data.session);
  expect(() => evaluateReading([file, file])).toThrow('重复');
  const legacy = join(folder, 'v1.json');
  writeFileSync(legacy, JSON.stringify({ ...report(), version: 1 }));
  expect(evaluateReading([legacy])).toMatchObject({ kind: 'summary', version: 1, sessions: 1 });
  expect(() => evaluateReading([legacy, file])).toThrow('按版本分别汇总');
  writeFileSync(file, data.session);
  expect(() => evaluateReading([file])).toThrow(/^第 1 份文件无效，请检查文件和读图记录格式。$/);
});
