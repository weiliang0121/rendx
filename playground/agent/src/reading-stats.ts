import { compareColumns, movementCounts } from './comparison-data.ts';
import { difference } from './insight-timeline.ts';

import type { Presentation } from './presentation.ts';

// 仅从当前视图的字段、原始值和已选位置生成短标注。既不看题目文案，也不读选项、答案或解释。
export function readingStats(result: Presentation): string[] {
  if (result.format !== 'chart' || !result.focus) return [];
  const { chart, reading, focus } = result;
  const { labels, series, unit } = chart;
  const [a, b] = series;
  const fmt = (v: number) => Math.abs(v) + (unit ? ' ' + unit : '');
  if (reading === 'higher') {
    const { up } = compareColumns(chart, 'higher');
    const dates = up.slice(0, 3).map((i) => labels[i] + ' +' + fmt(difference(a.values[i], b.values[i])));
    return [a.name + ' > ' + b.name + ' · ' + up.length + ' 项', ...dates, ...(up.length > 3 ? ['…'] : [])];
  }
  const { index, reference } = focus;
  if (index === undefined || !reference) return [];
  const from = reference.index;
  const start = labels[from],
    end = labels[index];
  const delta = difference(a.values[index], series[reference.series].values[from]);
  const span = start + ' → ' + end;
  switch (reading) {
    case 'change': {
      const net = delta === 0 ? '首尾持平' : (delta > 0 ? '净增 ' : '净减 ') + fmt(delta);
      return [span, net, ...movementCounts(compareColumns(chart, 'change'))];
    }
    case 'streak':
      return [span, '连续' + (delta > 0 ? '上升 ' : '下降 ') + (index - from) + ' 次', (delta > 0 ? '累计增加 ' : '累计减少 ') + fmt(delta)];
    case 'turn': {
      const next = difference(a.values[index + 1], a.values[index]);
      return [end + (delta > 0 ? ' 由升转降' : ' 由降转升'), (delta > 0 ? '↗ ' : '↘ ') + fmt(delta), (next > 0 ? '↗ ' : '↘ ') + fmt(next)];
    }
    case 'swing':
      return [span, delta === 0 ? '持平' : (delta > 0 ? '增加 ' : '减少 ') + fmt(delta)];
    case 'gap':
      return [end, delta === 0 ? '两项相同' : (delta > 0 ? a.name : b.name) + '多 ' + fmt(delta)];
    default:
      return [];
  }
}
