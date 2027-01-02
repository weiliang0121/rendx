import { isDeepStrictEqual } from 'node:util';

import { readRequest } from '../../playground/agent/server/intent.ts';
import { runTurn } from '../../playground/agent/server/repair.ts';
import { selectSkillModules } from '../../playground/agent/server/skill.ts';
import { SKILL_MODULES } from '../../playground/agent/src/protocol.ts';
import { gradeResponse } from './answer.ts';
import { checkSkillTrace, checkTools } from './assess.ts';
import { dataset, digest, findTurn, sources } from './catalog.ts';
import { diagnose } from './diagnose.ts';
import { key } from './report.ts';

import type { Observation } from './assess.ts';
import type { Report, Result } from './report.ts';
import type { ChatEvent, ChatRequest } from '../../playground/agent/src/protocol.ts';

export interface Capture {
  group: number;
  key: string;
  request: ChatRequest;
  events: ChatEvent[];
}

export function contextHash({ messages, view, feedback }: ChatRequest) {
  return digest({ messages, view, feedback });
}

// 保留服务实际交付的事件。能提取到工具参数时，用当前宿主重新执行，绝不调用模型补全缺失的输出。
async function rerun(request: ChatRequest, events: ChatEvent[]) {
  const end = events.at(-1);
  // 多次调用或无法解析的输出没有完整参数。ID 校验失败仍保留原调用，可按原图重算。
  if (end?.type === 'error' && (end.code === 'multiple-tools' || end.code === 'invalid-tool')) return;
  const trace = events.filter((e) => e.type === 'trace').at(-1)?.trace;
  if (!trace?.tool) return;
  const tools = trace.repair ? [trace.repair.tool, trace.tool] : [trace.tool];
  const output: ChatEvent[] = [];
  await runTurn(
    // 旧调用在新版本上首次被拒绝时，只报告拒绝，没有第二次模型输出可供纠错。
    { ...request, repair: !!trace.repair },
    {
      model: 'replay',
      signal: new AbortController().signal,
      async generate() {
        const tool = tools.shift();
        if (!tool) throw new Error('没有后续调用记录。');
        return { tool, args: JSON.parse(tool.arguments) };
      },
    },
    (e) => output.push(e),
  );
  return output;
}

export function capture(group: number, result: Result, { request, events }: Observation): Capture {
  return { group, key: key(result), request, events };
}

export async function replay(report: Report, records: Capture[]) {
  const suite = report.dataset.suite;
  if (report.schema !== 1 || !isDeepStrictEqual(dataset(suite), report.dataset)) throw new Error('题集或判分版本不同，不能回放。');
  for (const group of report.groups) {
    checkTools(suite, group);
    for (const sample of group.results) {
      if (sample.dataset !== group.dataset) throw new Error('数据集模式与原实验不一致。');
      if (sample.transform !== (group.transform || undefined) || (sample.calculate && !group.calculate)) throw new Error('工具开关与原实验不一致。');
      if (sample.references !== ((group.references && (sample.transform || sample.calculate)) || undefined)) throw new Error('数据引用开关与原实验不一致。');
    }
  }
  const expected = new Map(report.groups.flatMap((g, i) => g.results.filter((r) => r.failure || r.repaired).map((r) => [i + ':' + key(r), r] as const)));
  const currentSources = sources();
  const results = [];
  for (const record of records) {
    const ref = record.group + ':' + record.key;
    const sample = expected.get(ref);
    if (!sample) throw new Error('记录重复或不属于本次实验。');
    expected.delete(ref);
    const turn = findTurn(suite, sample.id, sample.turn);
    const { events } = record;
    const request = readRequest(record.request);
    const group = report.groups[record.group];
    if (request.dataset !== group.dataset) throw new Error('数据集模式与原实验不一致。');
    if (!!request.references !== !!group.references || !!request.transform !== !!group.transform) throw new Error('数据引用或变换开关与原实验不一致。');
    if (!!request.calculate !== (!!group.calculate && !!request.view && request.view.source !== 'diagram') || (sample.calculate && !request.calculate) || request.skill !== group.skill || request.skillVariant !== group.skillVariant || request.repair !== group.repair || request.messages.at(-1)?.content !== turn.question || contextHash(request) !== sample.context) throw new Error('请求与原实验不一致。');
    // 旧路由已经变化时，逐条核对报告和原始事件。当前选择仅用于诊断，不能替代模型当时收到的资料。
    const variant = group.skillVariant;
    let routing;
    if (variant === 'routed' || variant === 'examples') {
      const recorded = sample.skillModules;
      if (!Array.isArray(recorded) || new Set(recorded).size !== recorded.length || !recorded.every((m) => SKILL_MODULES.includes(m))) throw new Error('模块记录与原实验不一致。');
      const current = selectSkillModules(request);
      if (report.sources[variant] && report.sources[variant] !== currentSources[variant] && !isDeepStrictEqual(recorded, current)) routing = { recorded, current };
    }
    if (!isDeepStrictEqual(checkSkillTrace(request, events, routing?.recorded, report.sources.protocol !== currentSources.protocol ? !!sample.calculate : undefined), sample.skillModules)) throw new Error('模块记录与原实验不一致。');
    const original = gradeResponse(turn, events);
    if (original.trace?.calculate !== sample.calculate || original.trace?.references !== sample.references) throw new Error('工具记录与原实验不一致。');
    if (original.failure !== sample.failure || !!original.trace?.repair !== sample.repaired || original.tool !== sample.tool) throw new Error('原始记录不能复现判分。');
    const output = await rerun(request, events);
    const current = output ? gradeResponse(turn, output) : original;
    const diagnosis = diagnose(turn, request, output ?? events, current.failure);
    const sameAnswer = output && (original.tool === 'calculate_chart' || original.tool === 'query_dataset') ? original.answer === current.answer : undefined;
    const sameView = output ? isDeepStrictEqual(original.chart?.view, current.chart?.view) : null;
    results.push({ group: record.group + 1, key: record.key, mode: output ? 'host' : 'events', original: sample.failure, current: current.failure, sameView, ...(sameAnswer !== undefined && { sameAnswer }), changed: sameAnswer === false || original.failure !== current.failure || sameView === false || !!current.trace?.repair !== sample.repaired, diagnosis, ...(routing && { routing }) });
  }
  if (expected.size) throw new Error('回放记录不完整。');
  return results;
}
