import { resolveDiagram } from '../src/diagram-spec.ts';
import { readClarification } from '../src/protocol.ts';
import { MissingValueError } from '../src/resolve-chart.ts';
import { DeepSeekError, ModelOutputError } from './deepseek.ts';
import { ChartActionError, chartTool, clarificationTool, diagramTool, modelMessages, repairMessage, resolveChart } from './intent.ts';

import type { streamDeepSeek } from './deepseek.ts';
import type { ChatEvent, ChatRequest, ModelTrace } from '../src/protocol.ts';

interface TurnOptions {
  model: string;
  signal: AbortSignal;
  generate: (options: Omit<Parameters<typeof streamDeepSeek>[0], 'apiKey'>) => ReturnType<typeof streamDeepSeek>;
}

/** 整轮共用同一份图表快照和取消信号。generate 只交出已收齐且能解析的调用。 */
export async function runTurn(request: ChatRequest, { model, signal, generate }: TurnOptions, emit: (event: ChatEvent) => void) {
  const base = { model, skill: request.skill ?? true };
  let repair: ModelTrace['repair'];
  try {
    const messages = modelMessages(request);
    const tools = [chartTool, diagramTool, clarificationTool];
    for (;;) {
      signal.throwIfAborted();
      const trace: ModelTrace = repair ? { ...base, repair } : { ...base };
      const name = repair?.tool.name;
      const call = await generate({
        model,
        signal,
        messages: repair ? [...messages, repairMessage(repair.tool, repair.reason)] : messages,
        tools: name ? tools.filter((item) => item.function.name === name) : tools,
        onText: (text) => {
          if (!repair && !signal.aborted) emit({ type: 'text', text });
        },
        onUsage: (usage) => {
          trace.usage = usage;
        },
      });
      signal.throwIfAborted();
      if (call) trace.tool = call.tool;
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
        if (call) result = call.tool.name === 'draw_diagram' ? resolveDiagram(call.args) : resolveChart(call.args, request.view?.source === 'diagram' ? undefined : request.view);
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
    const message = signal.aborted && signal.reason?.name === 'TimeoutError' ? '等待 DeepSeek 超时，请重试。' : error instanceof DeepSeekError || error instanceof MissingValueError ? error.message : '无法绘制这次返回的数据，原图已保留。请明确数据和图形后重试。';
    emit({ type: 'error', message, code: error instanceof ModelOutputError ? error.code : undefined, feedback: error instanceof ChartActionError ? error.message : repair?.reason });
  }
}
