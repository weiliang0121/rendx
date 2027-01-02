import { createFigureRuntime } from '@weiliang0121/rendx-runtime';
import { resolveAnalysis } from './analysis.ts';

import type { AnalysisPlan } from './analysis-transport.ts';
import type { AnalysisAnswer, AnalysisTable } from './analysis.ts';

interface Turn {
  question: string;
  plan: AnalysisPlan;
  start: number;
  end: number;
  headline: string;
  kind: AnalysisAnswer['kind'];
  parent: number;
}

// 每张表独立持有一个 Runtime。快照只存计划和区间，恢复时从同一份原表重算，不复制图形和数据。
// 预先构建视图，失败时不分配图号或切换焦点。Runtime 接受事件后才挂载视图。
export function createAnalysisSession(table: AnalysisTable, prepare?: (answer: AnalysisAnswer, table: AnalysisTable) => () => void) {
  const runtime = createFigureRuntime<Turn>();
  let current: AnalysisAnswer;
  function append(question: string, input: unknown, start: number, end: number) {
    const answer = resolveAnalysis(table, input, start, end);
    const show = prepare?.(answer, table);
    const { plan, headline, kind } = answer;
    const parent = runtime.active?.target.figure ?? -1;
    const event = runtime.apply({ type: 'append', state: { question, plan, start, end, headline, kind, parent } });
    if (!event.ok) throw new Error('无法保存解读，原图已保留。');
    current = answer;
    show?.();
    return answer;
  }
  function focus(figure: number) {
    const saved = runtime.get(figure);
    if (!saved) throw new Error('找不到这轮解读。');
    const { plan, start, end } = saved.state;
    const answer = resolveAnalysis(table, plan, start, end);
    const show = prepare?.(answer, table);
    runtime.apply({ type: 'focus', figure });
    current = answer;
    show?.();
  }
  append('看看' + table.schema.fields[0] + '的走势', { reading: 'change', field: 0 }, 0, table.schema.count - 1);
  return {
    table,
    append,
    focus,
    get current() {
      return current;
    },
    get active() {
      return runtime.active!.target.figure;
    },
    get size() {
      return runtime.size;
    },
    turn: (i: number) => runtime.get(i)?.state,
  };
}
