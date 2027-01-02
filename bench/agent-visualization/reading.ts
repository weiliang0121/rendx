import { readFileSync } from 'node:fs';

import { studyOrder } from '../../playground/agent/src/reading-order.ts';
import { READING_VERSION, readReadingReport, summarizeReading } from '../../playground/agent/src/reading-results.ts';
import { PRACTICE_TASK, READING_TASKS, taskPresentation } from '../../playground/agent/src/reading-tasks.ts';

// 只检查任务与呈现方式，不合成作答、正确率或阅读时间。
function checkStudy() {
  const groups = Array.from({ length: 6 }, (_, i) => studyOrder(i + 1));
  const ids = new Set(READING_TASKS.map((task) => task.id));
  if (ids.size !== 9 || READING_TASKS.length !== 9 || ids.has(PRACTICE_TASK.id)) throw new Error('练习题与九道正式题须互不重复。');
  for (const order of groups) {
    const pairs = new Set(order.map(({ task, mode }) => task.family + '/' + mode));
    if (order.length !== 9 || pairs.size !== 9 || new Set(order.map(({ task }) => task.id)).size !== 9) throw new Error('每组应覆盖全部题目和九种题型与呈现方式组合。');
  }
  const modes = ['plain', 'annotated', 'adaptive'] as const;
  for (const task of READING_TASKS) {
    for (const mode of modes) {
      if (groups.filter((order) => order.some((item) => item.task.id === task.id && item.mode === mode)).length !== 2) throw new Error('每道正式题的每种呈现方式应各有两组。');
      const result = taskPresentation(task, mode);
      if (mode === 'adaptive' ? result.format !== task.plan.format : result.format !== 'chart' || Boolean(result.focus) !== (mode === 'annotated')) throw new Error('题目与呈现方式不匹配。');
    }
  }
  taskPresentation(PRACTICE_TASK, 'annotated');
  return { kind: 'self-check', version: READING_VERSION, groups: groups.length, tasks: READING_TASKS.length, presentations: READING_TASKS.length * modes.length, note: '仅离线核对题序与呈现方式，不含读者数据。' };
}

export function evaluateReading(paths: readonly string[]) {
  if (!paths.length) return checkStudy();
  const reports = paths.map((path, i) => {
    try {
      return readReadingReport(JSON.parse(readFileSync(path, 'utf8')));
    } catch {
      // JSON 语法错误和文件读取异常可能带出路径、场次号或作答内容。
      throw new Error('第 ' + (i + 1) + ' 份文件无效，请检查文件和读图记录格式。');
    }
  });
  return { kind: 'summary', ...summarizeReading(reports) };
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(evaluateReading(process.argv.slice(2)), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : '无法汇总读图记录。');
    process.exitCode = 1;
  }
}
