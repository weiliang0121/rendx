// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, expect, it, vi } from 'vitest';

import { studyOrder } from '../../agent/src/reading-order';
import { READING_VERSION } from '../../agent/src/reading-results';
import { readingStats } from '../../agent/src/reading-stats';
import { PRACTICE_TASK, READING_TASKS, taskPresentation } from '../../agent/src/reading-tasks';
import { createReadingTimer } from '../../agent/src/reading-timer';

afterEach(() => vi.restoreAllMocks());

it('同一版本锁定题目、原表、答案、三种呈现和分组，防止旧记录按新题目计分', () => {
  const tasks = [PRACTICE_TASK, ...READING_TASKS].map((task) => {
    const { id, family, question, options, correct, plan, countUnit } = task;
    return { id, family, question, options, correct, plan, countUnit, stats: readingStats(taskPresentation(task, 'annotated')), plain: taskPresentation(task, 'plain'), annotated: taskPresentation(task, 'annotated'), adaptive: taskPresentation(task, 'adaptive') };
  });
  const groups = Array.from({ length: 6 }, (_, i) => studyOrder(i + 1).map((t) => t.mode));
  const fingerprint = createHash('sha256').update(JSON.stringify({ tasks, groups })).digest('hex');
  // v1 与 v2 共享题目、选项、原值和判分，单独锁定，不随展示改版而变。
  const scoring = tasks.map(({ id, family, question, options, correct, plain }) => ({ id, family, question, options, correct, chart: plain.format === 'chart' ? plain.chart : undefined }));
  expect.soft(createHash('sha256').update(JSON.stringify({ scoring, groups })).digest('hex')).toBe('271e4e95aeefe09a925b62a7175bd9d7a6e68867f70902e803f6fe49a0fcc84a');
  // v2 增加统计与多位置标注，单独包含实际呈现的计算结果。
  expect([READING_VERSION, fingerprint]).toEqual([2, 'e3787987a4da3d383766397ab731b4a81f1c2586092249297579f3dfe1414b16']);
});

it('同一组不重复出题，每种呈现各出现三次，每类任务各占一次', () => {
  const modes = ['adaptive', 'annotated', 'plain'];
  const assignments = Array.from({ length: 6 }, (_, i) => studyOrder(i + 1));
  expect(new Set([...READING_TASKS, PRACTICE_TASK].map((task) => task.id)).size).toBe(10);
  for (const order of assignments) {
    expect(order.map(({ task }) => task)).toEqual(READING_TASKS);
    for (const family of ['value', 'trend', 'difference']) {
      expect(
        order
          .filter(({ task }) => task.family === family)
          .map(({ mode }) => mode)
          .sort(),
      ).toEqual(modes);
    }
    for (let i = 0; i < 9; i += 3)
      expect(
        order
          .slice(i, i + 3)
          .map(({ mode }) => mode)
          .sort(),
      ).toEqual(modes);
    for (let i = 1; i < 9; i++) expect(order[i].mode).not.toBe(order[i - 1].mode);
  }
  // 每题分配给每种呈现两次，相邻两题的先后组合各一次。
  for (let i = 0; i < 9; i++) {
    expect(assignments.map((order) => order[i].mode).sort()).toEqual([...modes, ...modes].sort());
    if (i) expect(new Set(assignments.map((order) => order[i - 1].mode + ' → ' + order[i].mode)).size).toBe(6);
  }
  for (const group of [0, 7, NaN, 1.5]) expect(() => studyOrder(group)).toThrow();
});

it('等待绘制、暂停和恢复前的停留都不计时，打断的题保留标记', () => {
  let t = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => t);
  vi.spyOn(Date, 'now').mockImplementation(() => t);
  const timer = createReadingTimer();
  t = 2000;
  timer.start();
  t += 310;
  timer.start();
  timer.pause();
  expect(() => timer.finish()).toThrow();
  t += 6000;
  timer.pause();
  timer.start();
  t += 99.6;
  expect(timer.finish()).toEqual({ elapsedMs: 410, interrupted: true });
  expect(() => timer.finish()).toThrow();
});

it('时间戳不进入记录，系统时钟跳变时标记中断', () => {
  let t = 5;
  let wall = 100;
  vi.spyOn(performance, 'now').mockImplementation(() => t);
  vi.spyOn(Date, 'now').mockImplementation(() => wall);
  for (const interrupted of [false, true]) {
    const timer = createReadingTimer();
    timer.start();
    t += 240;
    wall += interrupted ? 50000 : 240;
    expect(timer.finish()).toEqual({ elapsedMs: 240, interrupted });
  }
});
