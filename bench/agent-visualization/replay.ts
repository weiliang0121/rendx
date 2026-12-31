import { isDeepStrictEqual } from 'node:util';

import { readRequest } from '../../playground/agent/server/intent.ts';
import { runTurn } from '../../playground/agent/server/repair.ts';
import { dataset, digest, findTurn } from './catalog.ts';
import { diagnose } from './diagnose.ts';
import { grade } from './grading.ts';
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
  if (end?.type === 'error' && end.code) return;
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
  const expected = new Map(report.groups.flatMap((g, i) => g.results.filter((r) => r.failure || r.repaired).map((r) => [i + ':' + key(r), r] as const)));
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
    if (request.skill !== group.skill || request.repair !== group.repair || request.messages.at(-1)?.content !== turn.question || contextHash(request) !== sample.context) throw new Error('请求与原实验不一致。');
    const original = grade(turn, events);
    if (original.failure !== sample.failure || !!original.trace?.repair !== sample.repaired || original.tool !== sample.tool) throw new Error('原始记录不能复现判分。');
    const output = await rerun(request, events);
    const current = output ? grade(turn, output) : original;
    const diagnosis = diagnose(turn, request, output ?? events, current.failure);
    const sameView = output ? isDeepStrictEqual(original.chart?.view, current.chart?.view) : null;
    results.push({ group: record.group + 1, key: record.key, mode: output ? 'host' : 'events', original: sample.failure, current: current.failure, sameView, changed: original.failure !== current.failure || sameView === false || !!current.trace?.repair !== sample.repaired, diagnosis });
  }
  if (expected.size) throw new Error('回放记录不完整。');
  return results;
}
