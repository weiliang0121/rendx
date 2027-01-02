// pnpm eval:agent 默认只在本地评测固定题。与原 assess.ts 共用执行和判分流程。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { assessmentOptions, makePlan, runAssessment } from './assess.ts';
import { dataset, findTurn, sources } from './catalog.ts';
import { diagnose } from './diagnose.ts';
import { capture, contextHash, replay } from './replay.ts';
import { compare, diff, markdown, summarize } from './report.ts';

import type { Plan } from './assess.ts';
import type { Capture } from './replay.ts';
import type { Price, Report, Result } from './report.ts';

const ROOT = fileURLToPath(new URL('../../.local/visualize-eval/', import.meta.url));

function parsePrice(raw?: string): Price | null {
  if (raw === undefined) return null;
  if (!/^\d{1,8}(?:\.\d+)?,\d{1,8}(?:\.\d+)?$/.test(raw)) throw new Error('单价格式为每百万输入和输出 token 的单价，用英文逗号分隔。');
  const [input, output] = raw.split(',').map(Number);
  return { input, output };
}

export function experimentPlan(args: string[]) {
  const { values: v } = parseArgs({
    args,
    options: {
      ...assessmentOptions,
      compare: { type: 'string' },
      skills: { type: 'string' },
      repeat: { type: 'string', default: '1' },
      price: { type: 'string' },
      save: { type: 'string' },
      plan: { type: 'boolean' },
    },
  });
  const variable = v.compare;
  if (variable !== undefined && variable !== 'skill' && variable !== 'repair' && variable !== 'calculate' && variable !== 'transform' && variable !== 'references' && variable !== 'dataset') throw new Error('对照变量必须是 skill、repair、calculate、transform、references 或 dataset。');
  if (variable && (variable === 'skill' ? v['no-skill'] || v.skill !== undefined : v[variable])) throw new Error('不能固定待比较的开关。');
  if (v.skills !== undefined && variable !== 'skill') throw new Error('--skills 仅用于 --compare skill。');
  if (!/^[1-5]$/.test(v.repeat)) throw new Error('重复次数应为 1 到 5。');
  const repeat = Number(v.repeat);
  let arms: Plan[];
  if (variable === 'skill') {
    const names = (v.skills ?? 'off,full').split(',');
    if (names.length < 2 || new Set(names).size !== names.length) throw new Error('请选择至少两个不同的 Skill 版本。');
    arms = names.map((skill) => makePlan({ ...v, skill }));
  } else if (variable === 'dataset') {
    arms = ['full', 'schema'].map((dataset) => makePlan({ ...v, dataset }));
  } else {
    arms = variable ? [false, true].map((enabled) => makePlan({ ...v, [variable]: enabled })) : [makePlan(v)];
  }
  // 每批轮换起始组，经过与组数相同的批次，每组在各位置出现一次。
  const order = Array.from({ length: repeat }, (_, i) => arms.map((_, index) => (i + index) % arms.length)).flat();
  const maxRequests = order.reduce((n, i) => n + arms[i].maxRequests, 0);
  return { data: dataset(arms[0].suite), arms, order, variable, repeat, maxRequests, price: parsePrice(v.price), save: v.save, planOnly: !!v.plan };
}

export async function experiment(plan: ReturnType<typeof experimentPlan>) {
  const { data, arms, order, variable, repeat, price } = plan;
  const environment = sources();
  const startedAt = new Date().toISOString();
  const records: Capture[] = [];
  const samples = arms.map(() => [] as Result[]);
  const rounds = arms.map(() => 0);
  let model: string | null = null;
  for (const i of order) {
    const round = ++rounds[i];
    const arm = arms[i];
    await runAssessment(arm, (record) => {
      const { sample, request, events } = record;
      if (sample.model) {
        if (model && model !== sample.model) throw new Error('实验期间模型发生变化。');
        model = sample.model;
      }
      const turn = findTurn(data.suite, sample.id, sample.turn);
      const result = { ...sample, round, context: contextHash(request), diagnosis: diagnose(turn, request, events, sample.failure) };
      samples[i].push(result);
      if (plan.save && (sample.failure || sample.repaired)) records.push(capture(i, result, record));
    });
    if (!isDeepStrictEqual(environment, sources()) || !isDeepStrictEqual(data, dataset(data.suite))) throw new Error('实验期间源文件发生变化。');
  }
  const groups = arms.map(({ skill, skillVariant, repair, calculate, transform, references, dataset }, i) => ({ skill, skillVariant, repair, calculate, transform, references, dataset, results: samples[i], metrics: summarize(data, repeat, samples[i], price) }));
  const report: Report = { schema: 1, startedAt, dataset: data, sources: environment, context: arms[0].context, live: arms[0].live, injectErrors: arms[0].injectErrors, repeat, model, price, order, groups };
  if (variable && groups.length === 2) report.comparison = compare(data, repeat, groups[0], groups[1], variable);
  if (variable && groups.length > 2) {
    report.comparisons = groups.flatMap((before, i) => groups.slice(i + 1).map((after, j) => ({ from: i, to: i + 1 + j, ...compare(data, repeat, before, after, variable) })));
  }
  return { report, records };
}

function directory(root: string, name: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(name)) throw new Error('实验名只接受字母、数字、连字符和下划线。');
  return join(root, name);
}

export async function execute(args: string[], root = ROOT) {
  const load = (name: string, file: string) => JSON.parse(readFileSync(join(directory(root, name), file), 'utf8'));
  if (args[0] === '--diff' && args.length === 3) {
    return { value: diff(load(args[1], 'report.json'), load(args[2], 'report.json')), exit: 0 };
  }
  if (args[0] === '--replay' && args.length === 2) {
    const value = await replay(load(args[1], 'report.json'), load(args[1], 'captures.json'));
    return { value, exit: value.some((r) => r.changed) ? 1 : 0 };
  }
  const plan = experimentPlan(args);
  const dir = plan.save === undefined ? undefined : directory(root, plan.save);
  if (plan.planOnly) return { value: plan, exit: 0 };
  if (dir) {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    // 先独占目录，避免重名覆盖或已发出付费请求后才发现目录不可写。
    mkdirSync(dir, { mode: 0o700 });
  }
  const { report, records } = await experiment(plan);
  if (dir) {
    const write = (file: string, value: string) => writeFileSync(join(dir, file), value, { flag: 'wx', mode: 0o600 });
    write('captures.json', JSON.stringify(records, null, 2) + '\n');
    write('report.md', markdown(report));
    write('report.json', JSON.stringify(report, null, 2) + '\n');
  }
  return { value: report, exit: report.groups.some(({ metrics: m }) => m.passed !== m.planned) ? 1 : 0 };
}

if (import.meta.main) {
  try {
    const { value, exit } = await execute(process.argv.slice(2));
    console.log(JSON.stringify(value, null, 2));
    process.exitCode = exit;
  } catch {
    console.error('实验未完成，已停止请求。检查本机服务、实验名是否已用、参数和题集版本。用 --plan 预览计划，--replay 名称 或 --diff 旧名称 新名称 单独使用。');
    process.exitCode = 2;
  }
}
