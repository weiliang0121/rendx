export interface PatternSample {
  cycle: string;
  /** 周期内从 0 开始的等间隔序号，缺测保留空位。 */
  slot: number;
  value: number;
}

export interface PatternBand {
  q1: number;
  q3: number;
  lowerFence: number;
  upperFence: number;
}

export type PatternKind = 'isolated' | 'sustained' | 'recurring';

/** start 和 end 均计入区间。 */
export interface PatternSpan {
  cycle: string;
  start: number;
  end: number;
  side: 'high' | 'low';
}

export interface PatternFinding {
  kind: PatternKind;
  spans: PatternSpan[];
}

function lengthOf(span: { start: number; end: number }) {
  return span.end - span.start + 1;
}

interface SharedWindow {
  start: number;
  end: number;
  side: PatternSpan['side'];
  cycles: string[];
}

function recurringSpans(runs: PatternSpan[]): PatternSpan[] {
  const windows = { high: new Map<number, SharedWindow>(), low: new Map<number, SharedWindow>() };
  // 固定方向和起点后，先保留能覆盖前三格的所有周期，再取它们的最早终点。
  // 继续延长只会减少支持周期。每个起点只在实际连续段内枚举，不遍历空槽。
  for (const run of runs) {
    const { side, end, cycle } = run;
    for (let start = run.start; start <= end - 2; start++) {
      const shared = windows[side].get(start);
      if (shared) {
        shared.end = Math.min(shared.end, end);
        shared.cycles.push(cycle);
      } else windows[side].set(start, { start, end, side, cycles: [cycle] });
    }
  }

  // 先比周期数，再比长度、起点。全部相同时偏高在前。
  const [best] = [...windows.high.values(), ...windows.low.values()].filter((window) => window.cycles.length >= 3).sort((a, b) => b.cycles.length - a.cycles.length || lengthOf(b) - lengthOf(a) || a.start - b.start);
  return best ? best.cycles.map((cycle) => ({ cycle, start: best.start, end: best.end, side: best.side })) : [];
}

/** 在共享分布下独立识别三类模式。周期按标识的字典序排列，周期边界和缺测均中断连续段。 */
export function findPatterns(samples: readonly PatternSample[], band: PatternBand, direction?: PatternSpan['side']): PatternFinding[] {
  const { lowerFence, q1, q3, upperFence } = band;
  if (![lowerFence, q1, q3, upperFence].every(Number.isFinite) || lowerFence > q1 || q1 > q3 || q3 > upperFence) throw new RangeError('栅栏和四分位数须为有序的有限数。');
  for (const { cycle, slot, value } of samples) {
    if (typeof cycle !== 'string' || !cycle.trim()) throw new RangeError('周期标识不能为空。');
    if (!Number.isSafeInteger(slot) || slot < 0 || !Number.isFinite(value)) throw new RangeError('时间格须为非负安全整数，观测值须为有限数。');
  }

  const ordered = [...samples].sort((a, b) => (a.cycle === b.cycle ? a.slot - b.slot : a.cycle < b.cycle ? -1 : 1));
  const isolated: PatternSpan[] = [];
  const runs: PatternSpan[] = [];
  const inside = (value: number) => value >= lowerFence && value <= upperFence;
  for (const [i, { cycle, slot, value }] of ordered.entries()) {
    const prev = ordered[i - 1];
    const next = ordered[i + 1];
    if (prev?.cycle === cycle && prev.slot === slot) throw new RangeError('同一周期的时间格不能重复。');
    const side = value > q3 ? 'high' : value < q1 ? 'low' : undefined;
    // 按方向查找时先筛出候选段，仍用原始序列核对前后邻居。
    if (!side || (direction && direction !== side)) continue;
    if (!inside(value) && prev?.cycle === cycle && prev.slot === slot - 1 && inside(prev.value) && next?.cycle === cycle && next.slot === slot + 1 && inside(next.value)) {
      isolated.push({ cycle, start: slot, end: slot, side });
    }
    const last = runs[runs.length - 1];
    if (last?.cycle === cycle && last.side === side && last.end === slot - 1) last.end = slot;
    else runs.push({ cycle, start: slot, end: slot, side });
  }

  const sustained = runs.filter((run) => lengthOf(run) >= 4).sort((a, b) => lengthOf(b) - lengthOf(a));
  const recurring = recurringSpans(runs);
  const findings: PatternFinding[] = [];
  if (isolated.length) findings.push({ kind: 'isolated', spans: isolated });
  if (sustained.length) findings.push({ kind: 'sustained', spans: sustained });
  if (recurring.length) findings.push({ kind: 'recurring', spans: recurring });
  return findings;
}
