import { studyOrder } from './reading-order.ts';
import { READING_TASKS } from './reading-tasks.ts';

import type { ReadingMode } from './reading-order.ts';
import type { ReadingTask } from './reading-tasks.ts';

// v2 调整了图上标注。两版题库、分组与判分相同，旧记录可复算，但不能跨版本汇总。
export const READING_VERSION = 2;

export interface ReadingTrial {
  id: string;
  mode: ReadingMode;
  /** 与题库中的选项顺序一致，从 0 开始。跳过记为 null。 */
  choice: number | null;
  elapsedMs: number;
  interrupted: boolean;
}

export interface ReadingReport {
  version: 1 | typeof READING_VERSION;
  session: string;
  group: number;
  trials: ReadingTrial[];
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MODES: readonly ReadingMode[] = ['plain', 'annotated', 'adaptive'];
const FAMILIES: readonly ReadingTask['family'][] = ['value', 'trend', 'difference'];

function fields(input: unknown, keys: string[]): input is Record<string, unknown> {
  return (
    typeof input === 'object' &&
    input !== null &&
    !Array.isArray(input) &&
    Reflect.ownKeys(input).length === keys.length &&
    keys.every((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      return descriptor && 'value' in descriptor;
    })
  );
}

// 导入与页面收尾走相同的校验。组别决定题序和展示方式，不接收外部传入的答案或得分。
export function readReadingReport(input: unknown): ReadingReport {
  if (!fields(input, ['version', 'session', 'group', 'trials']) || (input.version !== 1 && input.version !== READING_VERSION) || typeof input.session !== 'string' || !UUID_V4.test(input.session) || typeof input.group !== 'number') throw new Error('读图记录格式或版本无效。');
  const order = studyOrder(input.group);
  const source = input.trials;
  if (!Array.isArray(source) || source.length !== order.length || Reflect.ownKeys(source).length !== order.length + 1) throw new Error('请提供全部正式题的作答记录。');
  const trials = order.map(({ task, mode }, i) => {
    const row: unknown = Object.getOwnPropertyDescriptor(source, i)?.value;
    if (!fields(row, ['id', 'mode', 'choice', 'elapsedMs', 'interrupted']) || row.id !== task.id || row.mode !== mode) throw new Error('题目或呈现方式与组号不符。');
    const { choice, elapsedMs, interrupted } = row;
    if (choice !== null && (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice >= task.options.length)) throw new Error('作答选项不在范围内。');
    if (typeof elapsedMs !== 'number' || !Number.isSafeInteger(elapsedMs) || elapsedMs < 0 || typeof interrupted !== 'boolean') throw new Error('计时或中断标记无效。');
    return { id: task.id, mode, choice, elapsedMs, interrupted };
  });
  return { version: input.version, session: input.session.toLowerCase(), group: input.group, trials };
}

function median(values: number[]) {
  if (!values.length) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
}

export function summarizeReading(reports: readonly ReadingReport[]) {
  let version: ReadingReport['version'] | undefined;
  const groups = [0, 0, 0, 0, 0, 0];
  const sessions = new Set<string>();
  const tasks = new Map(READING_TASKS.map((task) => [task.id, task]));
  const rows = reports.flatMap((input) => {
    const report = readReadingReport(input);
    version ??= report.version;
    if (report.version !== version) throw new Error('不同版本的读图记录不能合并，请按版本分别汇总。');
    const { group, session, trials } = report;
    if (sessions.has(session)) throw new Error('同一场读图实验不能重复计入。');
    sessions.add(session);
    groups[group - 1]++;
    return trials.map((trial) => {
      const task = tasks.get(trial.id)!;
      return { ...trial, family: task.family, correct: trial.choice === task.correct };
    });
  });

  // 跳过和中断均留在正确率分母中。仅用答对且没有中断的题目估计典型耗时。
  function byMode(subset = rows) {
    return MODES.map((mode) => {
      const items = subset.filter((row) => row.mode === mode);
      const total = items.length;
      const correct = items.filter((row) => row.correct).length;
      const skipped = items.filter((row) => row.choice === null).length;
      const interrupted = items.filter((row) => row.interrupted).length;
      const times = items.filter((row) => row.correct && !row.interrupted).map((row) => row.elapsedMs);
      return { mode, total, correct, accuracy: total ? correct / total : null, skipped, interrupted, timed: times.length, medianMs: median(times) };
    });
  }
  const warnings: string[] = [];
  if (groups.includes(0)) warnings.push('有组尚无完整记录，同一题可能缺少部分呈现方式的观察值。');
  if (new Set(groups).size > 1) warnings.push('六组场次数不均衡，汇总结果可能受题目和顺序影响。');
  return { version: version ?? READING_VERSION, sessions: sessions.size, groups, modes: byMode(), families: FAMILIES.map((family) => ({ family, modes: byMode(rows.filter((row) => row.family === family)) })), tasks: READING_TASKS.map(({ id }) => ({ id, modes: byMode(rows.filter((row) => row.id === id)) })), warnings };
}
