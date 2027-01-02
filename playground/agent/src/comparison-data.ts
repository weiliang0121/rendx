import type { ChartData } from './protocol.ts';

/** 只描述要比较的两项。标注位置与计数始终由宿主从当前原表计算。 */
export type ChartComparison = 'change' | 'higher';

export function compareColumns({ series }: ChartData, kind: ChartComparison) {
  const up: number[] = [];
  const down: number[] = [];
  const equal: number[] = [];
  const [first, second] = series;
  // 时间序列的首期没有上期，不能补一个“持平”。跨系列比较从第一行开始。
  for (let i = kind === 'change' ? 1 : 0; i < first.values.length; i++) {
    const value = first.values[i];
    const base = kind === 'change' ? first.values[i - 1] : second.values[i];
    (value > base ? up : value < base ? down : equal).push(i);
  }
  return { up, down, equal };
}

export function movementCounts({ up, down, equal }: ReturnType<typeof compareColumns>) {
  return ['上升 ' + up.length + ' 次', '下降 ' + down.length + ' 次', ...(equal.length ? ['持平 ' + equal.length + ' 次'] : [])];
}
