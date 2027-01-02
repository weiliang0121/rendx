import { calculationAnswer } from '../src/calculation.ts';
import { resolveQuery } from '../src/dataset.ts';
import { resolveDiagram } from '../src/diagram-spec.ts';
import { calculationMode, readClarification } from '../src/protocol.ts';
import { ReferenceError } from '../src/references.ts';
import { MissingValueError, readRequest } from '../src/resolve-chart.ts';
import { resolveTransform } from '../src/transform.ts';
import { createCalculationTool } from './calculation-tool.ts';
import { datasetTool } from './dataset-tool.ts';
import { DeepSeekError, ModelOutputError } from './deepseek.ts';
import { ChartActionError, chartTool, clarificationTool, diagramTool, modelMessages, referenceContext, repairMessage, resolveChart } from './intent.ts';
import { loadSkill } from './skill.ts';
import { createTransformTool } from './transform-tool.ts';

import type { streamDeepSeek } from './deepseek.ts';
import type { ChatEvent, ChatRequest, ModelTool, ModelTrace } from '../src/protocol.ts';

type ChatGenerator = typeof streamDeepSeek<ModelTool['name']>;

interface TurnOptions {
  model: string;
  signal: AbortSignal;
  generate: (options: Omit<Parameters<ChatGenerator>[0], 'apiKey'>) => ReturnType<ChatGenerator>;
}

/** 整轮共用同一份图表快照和取消信号。generate 只交出已收齐且能解析的调用。 */
export async function runTurn(request: ChatRequest, { model, signal, generate }: TurnOptions, emit: (event: ChatEvent) => void) {
  const base: ModelTrace = { model, skill: request.skill ?? true };
  const mode = calculationMode(request);
  const chart = request.view?.source === 'diagram' ? undefined : request.view;
  if (request.transform) base.transform = true;
  else if (mode !== 'off') base.calculate = true;
  if (request.skillVariant) base.skillVariant = request.skillVariant;
  let repair: ModelTrace['repair'];
  let calculating = false;
  let reportedUsage: ModelTrace['usage'];
  try {
    if (request.dataset !== undefined) base.dataset = readRequest(request).dataset;
    if (base.transform && (request.calculate || request.repair || !chart)) throw new ChartActionError('数据变换需要单独使用当前数值图。');
    const skill = loadSkill(request);
    if (skill.modules) base.skillModules = skill.modules;
    const refs = referenceContext(request);
    if (refs) base.references = true;
    const messages = modelMessages(request, skill, refs);
    const datasetId = refs?.view.chart.datasetId;
    const calculationTool = createCalculationTool(refs ? [refs.view.chart.datasetId, ...(refs.related ? [refs.related.datasetId] : [])] : undefined);
    const tools = base.dataset ? [datasetTool, clarificationTool] : base.transform ? [createTransformTool(!!chart?.selection.length, datasetId), clarificationTool] : mode === 'read' ? [calculationTool, clarificationTool] : [chartTool, diagramTool, clarificationTool, ...(base.calculate ? [calculationTool] : [])];
    for (;;) {
      signal.throwIfAborted();
      const trace: ModelTrace = repair ? { ...base, repair } : { ...base };
      reportedUsage = undefined;
      const name = repair?.tool.name;
      const call = await generate({
        model,
        signal,
        messages: repair ? [...messages, repairMessage(repair.tool, repair.reason)] : messages,
        tools: name ? tools.filter((item) => item.function.name === name) : tools,
        onText: (text) => {
          if (!base.dataset && !repair && !signal.aborted) emit({ type: 'text', text });
        },
        onUsage: (usage) => {
          trace.usage = usage;
          reportedUsage = usage;
        },
      });
      signal.throwIfAborted();
      if (call) trace.tool = call.tool;
      if (((base.transform || base.dataset) && !call) || (call && !tools.some((item) => item.function.name === call.tool.name))) throw new ModelOutputError('invalid-tool');
      if (call?.tool.name === 'query_dataset') {
        emit({ type: 'trace', trace });
        signal.throwIfAborted();
        const result = resolveQuery(JSON.parse(call.tool.arguments));
        if ('view' in result) emit({ type: 'chart', ...result });
        else emit({ type: 'text', text: result.text });
        emit({ type: 'done' });
        return;
      }
      if (call?.tool.name === 'transform_chart') {
        emit({ type: 'trace', trace });
        signal.throwIfAborted();
        const result = resolveTransform(JSON.parse(call.tool.arguments), request.view, base.references);
        emit({ type: 'chart', ...result });
        emit({ type: 'done' });
        return;
      }
      if (call?.tool.name === 'calculate_chart') {
        if (repair || !base.calculate) throw new ModelOutputError('invalid-tool');
        emit({ type: 'trace', trace });
        signal.throwIfAborted();
        calculating = true;
        const text = calculationAnswer(call.tool, request.view, base.references);
        emit({ type: 'text', text });
        emit({ type: 'done' });
        return;
      }
      if (call?.tool.name === 'ask_clarification') {
        const question = readClarification(call.tool);
        if (repair || !question) throw new ModelOutputError('invalid-tool');
        emit({ type: 'trace', trace });
        signal.throwIfAborted();
        emit({ type: 'text', text: question });
        emit({ type: 'done' });
        return;
      }
      let result;
      try {
        if (repair && call?.tool.name !== repair.tool.name) throw new ChartActionError(repair.reason);
        if (call) result = call.tool.name === 'draw_diagram' ? resolveDiagram(call.args) : resolveChart(call.args, chart);
      } catch (error) {
        // 只允许第一次完整调用的宿主校验错误进入纠错。先发送独立快照，取消时仍可复查。
        if (request.repair === true && !repair && call && error instanceof ChartActionError && !(error instanceof MissingValueError)) {
          repair = { tool: call.tool, reason: error.message, usage: trace.usage };
          emit({ type: 'trace', trace: { ...base, repair } });
          continue;
        }
        emit({ type: 'trace', trace });
        throw error;
      }
      emit({ type: 'trace', trace });
      signal.throwIfAborted();
      if (result) emit({ type: 'chart', ...result });
      emit({ type: 'done' });
      return;
    }
  } catch (error) {
    // 无法解析工具时仍保留本次路由和已报告用量，避免评测把该轮当成服务设置缺失。
    if (error instanceof ModelOutputError && (base.skillModules || base.calculate || base.transform || base.dataset)) emit({ type: 'trace', trace: { ...base, repair, usage: reportedUsage } });
    const message = signal.aborted && signal.reason?.name === 'TimeoutError' ? '等待 DeepSeek 超时，请重试。' : error instanceof DeepSeekError || error instanceof MissingValueError || ((calculating || base.transform || base.dataset) && error instanceof ChartActionError) ? error.message : '无法绘制这次返回的数据，原图已保留。请明确数据和图形后重试。';
    emit({ type: 'error', message, code: error instanceof ReferenceError ? 'invalid-reference' : error instanceof ModelOutputError ? error.code : undefined, feedback: error instanceof ChartActionError ? error.message : repair?.reason });
  }
}
