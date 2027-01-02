import { READING_TASKS } from './reading-tasks.ts';

export type ReadingMode = 'plain' | 'annotated' | 'adaptive';

const GROUPS: readonly ReadingMode[][] = [
  ['plain', 'annotated', 'adaptive'],
  ['annotated', 'adaptive', 'plain'],
  ['adaptive', 'plain', 'annotated'],
  ['plain', 'adaptive', 'annotated'],
  ['adaptive', 'annotated', 'plain'],
  ['annotated', 'plain', 'adaptive'],
];

// 三行题目，每行依次考查读数、走势和差额。每行每列都经历三种呈现。
// 固定问题与选项顺序，六组轮换呈现方式，同一位读者只做每道题一次。
export function studyOrder(group: number) {
  if (!Number.isInteger(group) || group < 1 || group > GROUPS.length) throw new RangeError('读图实验组号应为 1 至 6。');
  const modes = GROUPS[group - 1];
  return READING_TASKS.map((task, i) => ({ task, mode: modes[(Math.floor(i / 3) + i) % 3] }));
}
