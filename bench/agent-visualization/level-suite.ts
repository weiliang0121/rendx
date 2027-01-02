// 单轮题只发送字段说明和当前问题。原始行、预设回复与判分规则由题集持有。
import { bindingRequest } from '../../playground/agent/src/binding-transport.ts';
import { createSuiteClient, suiteHash, suiteMetrics, suiteOptions } from './suite.ts';

import type { DatasetSchema } from '../../playground/agent/src/binding.ts';
import type { ModelUsage } from '../../playground/agent/src/protocol.ts';

interface LevelTask {
  id: string;
  question: string;
}

interface LevelRound<Task, Level> {
  tasks: Task[];
  schema: DatasetSchema;
  level: (task: Task) => Level;
  offline: (task: Task) => unknown;
  grade: (task: Task, body: unknown) => string | null;
}

export interface LevelSample<Level extends string = string> {
  round: number;
  id: string;
  level: Level;
  failure: string | null;
  ms: number;
  usage?: ModelUsage;
}

export async function runLevelRound<Task extends LevelTask, Level extends string>(client: ReturnType<typeof createSuiteClient> | null, round: number, { tasks, schema, level, offline, grade }: LevelRound<Task, Level>) {
  const samples: LevelSample<Level>[] = [];
  for (const task of tasks) {
    // 这些单轮题的耗时包含请求构造与宿主判分。422 的空回复也要进入判分。
    const start = performance.now();
    const reply = client ? await client.request(bindingRequest({ schema, question: task.question })) : null;
    const failure = grade(task, reply ? reply.body : offline(task));
    const ms = Math.round(performance.now() - start);
    samples.push({ round, id: task.id, level: level(task), failure, ms, usage: reply?.usage });
  }
  return samples;
}

export function summarizeLevels<Level extends string>(samples: LevelSample<Level>[], live: boolean) {
  const counts = new Map<Level, { level: Level; attempted: number; passed: number }>();
  const failures: Record<string, number> = {};
  const misses: { round: number; id: string; failure: string }[] = [];
  for (const { round, id, level, failure } of samples) {
    const count = counts.get(level) ?? { level, attempted: 0, passed: 0 };
    count.attempted++;
    if (failure) {
      failures[failure] = (failures[failure] ?? 0) + 1;
      misses.push({ round, id, failure });
    } else count.passed++;
    counts.set(level, count);
  }
  const attempted = samples.length;
  const times = live ? samples.map((s) => s.ms) : [];
  const usage = samples.flatMap((s) => (s.usage ? [s.usage] : []));
  return { attempted, passed: attempted - misses.length, levels: [...counts.values()], failures, misses, ...suiteMetrics(attempted, times, usage) };
}

interface LevelSuite<Task, Level> extends LevelRound<Task, Level> {
  suite: string;
  version: number;
  path: string;
  source: string;
}

export async function evaluateLevelSuite<Task extends LevelTask, Level extends string>(args: string[], config: LevelSuite<Task, Level>) {
  const { suite, version, path, source, tasks, level } = config;
  const { endpoint, live, repeat, plan } = suiteOptions(args, path);
  const hash = suiteHash(source, undefined, [import.meta.url]);
  const cases = tasks.map((task) => ({ id: task.id, level: level(task) }));
  const report = { suite, version, hash, live, repeat, cases, maxRequests: live ? cases.length * repeat : 0 };
  if (plan) return report;

  const client = live ? createSuiteClient(endpoint) : null;
  const samples: LevelSample<Level>[] = [];
  for (let round = 1; round <= repeat; round++) samples.push(...(await runLevelRound(client, round, config)));
  return { ...report, model: client?.model ?? null, ...summarizeLevels(samples, live) };
}
