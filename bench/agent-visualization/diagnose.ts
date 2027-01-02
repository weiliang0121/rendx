import { isDeepStrictEqual } from 'node:util';

import { calculationAnswer } from '../../playground/agent/src/calculation.ts';
import { resolveQuery } from '../../playground/agent/src/dataset.ts';
import { resolveDiagram } from '../../playground/agent/src/diagram-spec.ts';
import { ChartActionError, dispatchData, orderChart } from '../../playground/agent/src/protocol.ts';
import { ReferenceError as DataReferenceError } from '../../playground/agent/src/references.ts';
import { CurrentDataConflictError, MissingValueError, resolveChart } from '../../playground/agent/src/resolve-chart.ts';
import { resolveTransform } from '../../playground/agent/src/transform.ts';

import type { ChallengeTurn, TextTurn } from './challenges.ts';
import type { ChatEvent, ChatRequest, FigureView, ModelTool } from '../../playground/agent/src/protocol.ts';

export type Dimension = 'model' | 'skill' | 'context' | 'protocol' | 'runtime' | 'rendering' | 'ux' | 'grader';

export interface Diagnosis {
  stage: 'tool-output' | 'tool-choice' | 'validation' | 'repair' | 'chart' | 'diagram' | 'read' | 'clarification' | 'event-mismatch' | 'incomplete';
  candidates: Dimension[];
  evidence: string[];
  /** 复现指在本机重现同一现象，不证明候选原因。 */
  resolution: 'observed' | 'reproduced' | 'unresolved';
}

// 只重放实际调用，不拿离线示例参数替代缺失的证据。
function replay(tool: ModelTool, { view, references }: ChatRequest) {
  try {
    const args: unknown = JSON.parse(tool.arguments);
    if (tool.name === 'draw_chart') return resolveChart(args, view?.source === 'diagram' ? undefined : view);
    if (tool.name === 'transform_chart') return resolveTransform(args, view, references);
    if (tool.name === 'draw_diagram') return resolveDiagram(args);
  } catch (error) {
    if (error instanceof ChartActionError) return error;
  }
}

// 用独立判分规则核对能从请求恢复的读数，不假定每道读图题都在问选区合计。
function readEvidence(turn: TextTurn, view?: FigureView) {
  if (!view) return '请求中没有当前图。';
  if (view.source !== 'diagram' && view.source !== 'custom') {
    if (view.detail?.type === 'dispatch') {
      const { first, second } = dispatchData(view, view.detail.percent);
      if (!turn.check([first, second].join(','))) return '按当前图重算的两仓单量可通过读数检查。';
    }
    if (view.selection.length) {
      const { series } = orderChart('channel', view.selection, 'bar');
      const totals = series.map(({ values }) => values.reduce((sum, value) => sum + value, 0));
      if (!turn.check(totals.join(','))) return '按当前选区重算的渠道合计可通过读数检查。';
    }
  }
  return '请求含当前图，尚未独立核对所需读数。';
}

export function diagnose(turn: ChallengeTurn, request: ChatRequest, events: ChatEvent[], failure: string | null): Diagnosis | null {
  const traces = events.filter((event) => event.type === 'trace');
  const trace = traces.at(-1)?.trace;
  const repair = trace?.repair;
  if (!failure && !repair) return null;

  const first = repair && replay(repair.tool, request);
  const rejected = first instanceof ChartActionError && !(first instanceof MissingValueError) && first.message === repair?.reason;
  const notes = repair ? [rejected ? '离线重放首次调用，宿主给出了相同的拒绝原因。' : '未能复现触发纠错的首次校验反馈。'] : [];
  const report = (stage: Diagnosis['stage'], candidates: Dimension[], resolution: Diagnosis['resolution'], ...evidence: string[]): Diagnosis => ({ stage, candidates, resolution, evidence: [...notes, ...evidence] });
  const mismatch = (reason: string) => report('event-mismatch', ['protocol', 'runtime'], 'unresolved', reason);
  const referenceFailure = (error: unknown) => {
    const end = events.at(-1);
    if (!(error instanceof DataReferenceError) || end?.type !== 'error' || end.code !== 'invalid-reference' || error.message !== end.feedback) return mismatch('按原图重放，ID 校验结果与记录不一致。');
    return report('validation', ['model', 'context', 'protocol'], 'reproduced', '按提问时的图表和选区重放，宿主再次拒绝了相同的数据引用。');
  };
  const possible: Dimension[] = request.dataset || request.view || request.messages.length > 1 || turn.focus !== undefined ? ['model', 'context'] : ['model'];

  if (failure === 'multiple-tools') return report('tool-output', ['model', 'protocol'], 'observed', '服务报告单轮出现多个工具调用。');
  if (failure === 'invalid-tool') return report('tool-output', ['model', 'protocol'], 'observed', '服务未能接收有效的工具调用。');
  if (!trace) return report('incomplete', ['protocol', 'runtime'], 'unresolved', '缺少本轮调用记录。');
  if (repair && !request.repair) return mismatch('请求未开启纠错，事件却包含纠错记录。');
  const tool = trace.tool;
  if (repair && tool?.name !== repair.tool.name) {
    if (!tool && traces.length === 1) return report('incomplete', ['protocol', 'runtime'], 'unresolved', '只有首次调用，缺少纠错结果。');
    return report('repair', ['model', 'protocol'], 'observed', '纠错时未再次调用原工具。');
  }

  if (tool?.name === 'query_dataset') {
    if (failure === 'invalid-query') return mismatch('数据集查询的结果事件缺失或顺序异常。');
    let result;
    try {
      result = resolveQuery(JSON.parse(tool.arguments));
    } catch (error) {
      const end = events.at(-1);
      if (error instanceof ChartActionError && end?.type === 'error' && end.feedback === error.message) return report('validation', ['model', 'protocol', 'context'], 'reproduced', '在同一数据集上重放，宿主再次拒绝了这组查询参数。');
      return mismatch('数据集查询重放与原校验结果不一致。');
    }
    const response = events.at(-2);
    if ('view' in result ? response?.type !== 'chart' || !isDeepStrictEqual(response.view, result.view) || response.caption !== result.caption : response?.type !== 'text' || response.text !== result.text) return mismatch('按原参数查询得到的结果与原事件不符。');
    if (failure === 'wrong-tool') return report('tool-choice', possible, 'observed', '要求澄清时执行了查询。');
    return report('view' in result ? 'chart' : 'read', ['model', 'context', 'runtime', 'grader'], 'reproduced', '按同一数据集和原参数可复现查询结果。需核对筛选条件、指标和分组。');
  }

  if (tool?.name === 'calculate_chart') {
    if (failure === 'invalid-calculation') return mismatch('计算事件的顺序或数量异常。');
    if (failure === 'wrong-tool') return report('tool-choice', possible, 'observed', '未按要求绘图或澄清，实际调用了计算工具。');
    let answer;
    try {
      answer = calculationAnswer(tool, request.view, request.references);
    } catch (error) {
      if (failure === 'invalid-reference' || error instanceof DataReferenceError) return referenceFailure(error);
      const end = events.at(-1);
      if (error instanceof ChartActionError && end?.type === 'error' && end.feedback === error.message) return report('validation', ['model', 'protocol'], 'reproduced', '相同计算参数在原图上再次被拒绝。');
      return mismatch('计算重放与原校验结果不一致。');
    }
    const response = events.at(-2);
    if (response?.type !== 'text' || response.text !== answer) return mismatch('按原参数和提问时的图表重算，结果与回复不一致。');
    return report('read', ['model', 'context', 'runtime', 'grader'], 'reproduced', '原参数可重现读数。需核对计算操作、系列、范围和输出格式。');
  }

  if (failure === 'invalid-transform') return mismatch('数据变换缺少图表，或事件的顺序、数量异常。');
  if (failure === 'rejected' || failure === 'invalid-reference') {
    const result = tool && replay(tool, request);
    if (failure === 'invalid-reference' || result instanceof DataReferenceError) return referenceFailure(result);
    if (!result) return report('incomplete', ['protocol', 'runtime'], 'unresolved', '无法重放被拒的绘图调用。');
    if (!(result instanceof ChartActionError)) return mismatch('事件报告拒绝，但相同请求和参数在本机通过校验。');
    const end = events.at(-1);
    if (end?.type !== 'error' || !end.feedback) return report('incomplete', ['protocol', 'runtime'], 'unresolved', '缺少宿主校验反馈，无法确认拒绝原因。');
    if (end.feedback !== result.message) return mismatch('重放也被拒绝，但宿主校验反馈与原记录不同。');
    if (tool?.name === 'transform_chart') return report('validation', ['model', 'context', 'protocol'], 'reproduced', '按提问时的原图重放，宿主再次拒绝了相同的变换参数。');
    if (result instanceof CurrentDataConflictError) return report('validation', ['protocol', 'runtime'], 'reproduced', '复用当前图时同时传入了不同的自定义数据，重放时宿主拒绝冲突。');
    return report('validation', ['model', 'protocol'], 'reproduced', result instanceof MissingValueError ? '重放时宿主拒绝了含空值的数据。' : '重放最终调用时宿主也拒绝了参数。');
  }

  if (failure === 'no-tool') return report('tool-choice', possible, 'observed', '本轮要求绘图，记录中没有工具调用。');
  if (failure === 'wrong-tool') return report('tool-choice', possible, 'observed', '调用的工具与要求的绘图类型不符。');
  if (failure === 'unexpected-draw') return report('tool-choice', possible, 'observed', '本轮要求文字回复，却出现绘图调用或图形。');
  if (failure === 'unexpected-clarification') {
    if (turn.tool === 'text' && turn.intent === 'clarify') return mismatch('澄清调用未能还原事件中的问题。');
    return report('tool-choice', possible, 'observed', '本轮要求读图，却调用了澄清工具。');
  }
  if (turn.tool === 'text') {
    if (failure === 'no-text') return report('incomplete', ['model', 'protocol'], 'unresolved', '未收到非空文字回复。');
    if (turn.intent === 'read') {
      const reason = failure === 'answer-format' ? '回复未通过格式检查。' : failure === 'answer-values' ? '回复中的读数或顺序不符。' : '回复未通过读图检查。';
      return report('read', ['model', 'context'], 'observed', reason, readEvidence(turn, request.view));
    }
    const reason = failure === 'missing-subject' ? '未匹配到需要澄清的主题。' : failure === 'no-question' ? '未匹配到索取信息的问句或请求。' : '回复未通过澄清检查。';
    return report('clarification', [...possible, 'grader'], 'observed', reason, '澄清按关键词筛查，需复核问题是否实际索取了所缺信息。');
  }

  const result = tool && replay(tool, request);
  const chart = events.find((event) => event.type === 'chart');
  if (!result || !chart) return report('incomplete', ['protocol', 'runtime'], 'unresolved', '缺少可重放的绘图调用或图形事件。');
  if (result instanceof ChartActionError) return mismatch('事件返回了图形，但相同请求和参数在本机未通过校验。');
  if (!isDeepStrictEqual(result.view, chart.view)) return mismatch('按本轮请求和实际参数重算的图形与事件不一致。');
  if (turn.check(result.view) !== failure) return mismatch('重算后的判分与本轮记录不一致。');
  if (result.caption !== chart.caption) notes.push('重算的图注与事件不同。');
  if (!failure) return report('repair', ['model', 'protocol'], rejected ? 'reproduced' : 'unresolved', '纠错后重算的图形与事件一致，且通过判分。');
  if (tool?.name === 'transform_chart') return report('chart', ['model', 'context', 'runtime', 'grader'], 'reproduced', '按原图和变换参数重算，图表与事件一致，仍未通过同一检查。需核对范围、操作和系列。');
  if (turn.tool === 'draw_diagram') {
    const reason = failure === 'connections' ? '重放配图后仍未通过连线或消息检查。' : failure === 'order' ? '重放后消息顺序仍不符合要求。' : '重放配图后仍未通过同一检查。';
    return report('diagram', possible, 'reproduced', reason);
  }
  return report('chart', possible, 'reproduced', '按本轮请求和实际参数重算，图表与事件一致，仍未通过同一检查。');
}
