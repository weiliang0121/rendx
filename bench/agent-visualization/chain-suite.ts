import { createSuiteClient, suiteHash, suiteMetrics, suiteOptions } from './suite.ts';

import type { ModelUsage } from '../../playground/agent/src/protocol.ts';

type Task = { id: string } & ({ plan: object } | { reason: string } | { reason: RegExp; mock: object });

function offline(task: Task) {
  if ('mock' in task) return task.mock;
  return 'reason' in task ? { question: task.reason } : { plan: task.plan };
}

export interface ChainTurn<Plan, Answer> {
  request(): object;
  mock?: object;
  failure?: string;
  read(body: unknown): { plan: Plan } | { question: string };
  checkPlan(plan: Plan): string | undefined;
  apply(plan: Plan): Answer;
  check(answer: Answer, plan: Plan): string | undefined;
}

// 上文与计划的错误优先。即使已判错，也要按实际计划更新宿主，下一轮不能看到预设答案。
function grade<Plan, Answer>(task: Task, turn: ChainTurn<Plan, Answer>, body: unknown) {
  let { failure } = turn;
  let plan: Plan;
  try {
    const reply = turn.read(body);
    if ('question' in reply) {
      if (!('reason' in task)) return failure ?? 'clarification';
      const matches = typeof task.reason === 'string' ? reply.question.includes(task.reason) : task.reason.test(reply.question);
      return failure ?? (matches ? undefined : 'reason');
    }
    plan = reply.plan;
    failure ??= turn.checkPlan(plan);
  } catch {
    return failure ?? 'invalid-plan';
  }
  try {
    const answer = turn.apply(plan);
    return failure ?? turn.check(answer, plan);
  } catch {
    return failure ?? 'host';
  }
}

interface ChainSuite<Chain extends { tasks: Task[] }, Plan, Answer> {
  suite: 'analysis' | 'composition' | 'relation' | 'hourly' | 'patterns';
  version: number;
  source: string;
  deepseekOnly?: boolean;
  path: string;
  data?: unknown;
  dataVersion?: string;
  chains: Chain[];
  start(chain: Chain): (task: Chain['tasks'][number]) => ChainTurn<Plan, Answer>;
}

export async function evaluateChainSuite<Chain extends { tasks: Task[] }, Plan, Answer>(args: string[], config: ChainSuite<Chain, Plan, Answer>) {
  const { suite, version, source, path, data, dataVersion, chains } = config;
  const { endpoint, live, repeat, plan } = suiteOptions(args, path);
  const hash = suiteHash(source, data, [import.meta.url]);
  const cases = chains.flatMap((chain) => chain.tasks.map(({ id }) => id));
  const report = { suite, version, ...(dataVersion && { dataVersion }), hash, live, repeat, cases, chains: chains.length, maxRequests: live ? cases.length * repeat : 0 };
  if (plan) return report;

  // 读表和构成保留中断批次。其他专项只在整批完成时出报告。
  const keepPartial = suite === 'analysis' || suite === 'composition';
  const times: number[] = [];
  const client = createSuiteClient(endpoint, { deepseekOnly: config.deepseekOnly, onElapsed: (ms) => times.push(ms) });
  const usage: ModelUsage[] = [];
  const misses: { round: number; id: string; failure: string }[] = [];
  const batches: { round: number; passedChains?: number; attempted: number; passed: number }[] = [];
  let attempted = 0;
  let interrupted = false;
  for (let round = 1; round <= repeat && !interrupted; round++) {
    const offset = misses.length;
    const start = attempted;
    let passedChains = 0;
    scenario: for (const chain of chains) {
      const before = misses.length;
      const prepare = config.start(chain);
      for (const task of chain.tasks) {
        const turn = prepare(task);
        attempted++;
        let body: unknown;
        if (live) {
          const payload = turn.request();
          try {
            const result = await client.request(payload);
            body = result.body;
            if (result.usage) usage.push(result.usage);
          } catch (error) {
            if (!keepPartial) throw error;
            misses.push({ round, id: task.id, failure: 'service' });
            interrupted = true;
            break scenario;
          }
        } else {
          body = turn.mock ?? offline(task);
        }
        const failure = grade(task, turn, body);
        if (failure) misses.push({ round, id: task.id, failure });
      }
      if (misses.length === before) passedChains++;
    }
    const count = attempted - start;
    batches.push({ round, ...(suite === 'analysis' && { passedChains }), attempted: count, passed: count - (misses.length - offset) });
  }
  return {
    ...report,
    model: client.model,
    attempted,
    passed: attempted - misses.length,
    misses,
    ...((keepPartial || suite === 'relation') && { batches }),
    ...(keepPartial && { interrupted }),
    ...suiteMetrics(attempted, times, usage),
  };
}
