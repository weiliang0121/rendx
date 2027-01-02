import { calculateSeries } from '@weiliang0121/rendx-runtime';

import type { ChartData } from './protocol.ts';

// 同行差和相邻差共用十进制比较；不对可见值做排序、聚合或时间推断。
export function widest(labels: string[], a: number[], b: number[]) {
  const result = calculateSeries(
    {
      labels,
      series: [
        { name: 'a', values: a },
        { name: 'b', values: b },
      ],
    },
    { operation: 'maxGap', series: 'a', other: 'b' },
  );
  if (result.operation !== 'maxGap') throw new Error('未能比较差值。');
  return { index: labels.indexOf(result.labels[0]), tied: result.labels.length > 1 };
}

export function difference(value: number, base: number) {
  const result = calculateSeries({ labels: ['base', 'value'], series: [{ name: 'pair', values: [base, value] }] }, { operation: 'difference', series: 'pair', from: 'base', to: 'value' });
  if (result.operation !== 'difference') throw new Error('未能计算差值。');
  return result.value;
}

interface Segment {
  from: number;
  index: number;
  tied: boolean;
}

interface Step {
  reading: 'change' | 'swing' | 'turn' | 'streak';
  title: string;
  period: string;
}

// 严格峰谷与两侧较近的相邻值做差。用原数值比较，不对两个已舍入的差值再次排名。
function strongestTurn(labels: string[], values: number[]): Segment | undefined {
  const indices: number[] = [];
  const neighbors: number[] = [];
  for (let i = 1; i < values.length - 1; i++) {
    const lo = Math.min(values[i - 1], values[i + 1]);
    const hi = Math.max(values[i - 1], values[i + 1]);
    if (values[i] >= lo && values[i] <= hi) continue;
    indices.push(i);
    neighbors.push(values[i] > hi ? hi : lo);
  }
  if (!indices.length) return;
  const result = widest(
    indices.map((i) => labels[i]),
    indices.map((i) => values[i]),
    neighbors,
  );
  const index = indices[result.index];
  return { from: index - 1, index, tied: result.tied };
}

function longestStreak(values: number[]) {
  let best: (Segment & { other?: number }) | undefined;
  let from = 0;
  let direction = 0;
  for (let i = 1; i < values.length; i++) {
    const sign = Math.sign(values[i] - values[i - 1]);
    if (!sign || direction !== sign) from = i - 1;
    direction = sign;
    if (i - from < 2) continue;
    if (!best || i - from > best.index - best.from) best = { from, index: i, tied: false };
    else if (i - from === best.index - best.from) {
      best.tied = true;
      best.other ??= from;
    }
  }
  return best;
}

// 每次只讲一件事。先给出首尾，再看最明显的局部变化，最后补上不同于全程的连续走势。
export function timeline({ labels, series }: ChartData) {
  const a = series[0].values;
  const last = a.length - 1;
  const { index, tied } = widest(labels.slice(1), a.slice(1), a.slice(0, -1));
  const swing = { from: index, index: index + 1, tied };
  const turn = strongestTurn(labels, a);
  const streak = longestStreak(a);
  const period = (from: number, to: number) => labels[from] + ' – ' + labels[to];
  const steps: Step[] = [{ reading: 'change', title: '全程变化', period: period(0, last) }];
  // 最大单步变化落在转折两侧时，保留转折前后的三个观测值，不再单列同一段。
  if (turn && swing.from >= turn.from && swing.index <= turn.index + 1) {
    steps.push({ reading: 'turn', title: a[turn.index] > a[turn.from] ? '由升转降' : '由降转升', period: period(turn.from, turn.index + 1) });
  } else if (last > 1 && a[swing.index] !== a[swing.from] && (!streak || swing.from < streak.from || swing.index > streak.index)) {
    steps.push({ reading: 'swing', title: '最大变化', period: period(swing.from, swing.index) });
  }
  if (streak && (streak.from !== 0 || streak.index !== last)) steps.push({ reading: 'streak', title: a[streak.index] > a[streak.from] ? '连续上升' : '连续下降', period: period(streak.from, streak.index) });
  return { swing, turn, streak, steps };
}
