// @vitest-environment node
import { expect, it } from 'vitest';

import { compareColumns } from '../../agent/src/comparison-data';
import { readingStats } from '../../agent/src/reading-stats';
import { PRACTICE_TASK, READING_TASKS, taskPresentation } from '../../agent/src/reading-tasks';

import type { ReadingTask } from '../../agent/src/reading-tasks';

const tasks = [PRACTICE_TASK, ...READING_TASKS];

function raw({ dataset, plan }: ReadingTask) {
  const { datasetId, version, label, series } = plan;
  return dataset.bind({ datasetId, version, label, series });
}

function item(id: string) {
  const task = tasks.find((row) => row.id === id)!;
  const { labels, series, unit } = raw(task);
  const [a, b] = series;
  return { labels, a: a.values, b: b?.values, unit, expected: task.options[task.correct] };
}

it('每轮三类问题各一道，练习和正式题的原表独立，选项与标准答案可辨认', () => {
  expect(READING_TASKS.map((row) => row.family)).toEqual(Array(3).fill(['value', 'trend', 'difference']).flat());
  expect(new Set(tasks.map((row) => row.id)).size).toBe(10);
  expect(new Set(tasks.map((row) => row.dataset.schema.datasetId)).size).toBe(10);
  for (const task of tasks) {
    expect(task.options).toHaveLength(4);
    expect(new Set(task.options.map((text) => text.trim())).size).toBe(4);
    expect(task.options[task.correct]?.trim()).toBeTruthy();
    expect(task.explanation.trim()).toBeTruthy();
  }
});

it.each(tasks)('$id 在三个条件下保留原值与行序，只有解读方式和回答形式变化', (task) => {
  const data = raw(task);
  const plain = taskPresentation(task, 'plain');
  const annotated = taskPresentation(task, 'annotated');
  const adaptive = taskPresentation(task, 'adaptive');
  if (plain.format !== 'chart' || annotated.format !== 'chart') throw new Error('对照组需要单图');
  expect(plain.chart).toMatchObject(data);
  expect(plain).not.toHaveProperty('focus');
  expect(annotated.chart).toEqual(plain.chart);
  expect(annotated.focus).toBeDefined();
  expect(adaptive.format).toBe({ value: 'number', trend: 'chart', difference: 'pair' }[task.family]);
  if (adaptive.format === 'number') {
    expect(adaptive.amount.indices).toEqual([annotated.focus?.index]);
    expect(adaptive.amount.unit).toBe(data.unit);
    expect(adaptive.amount.value + ' ' + data.unit).toBe(task.options[task.correct]);
    return;
  }
  expect(adaptive.chart).toEqual(plain.chart);
  expect(adaptive.focus).toEqual(annotated.focus);
  if (adaptive.format === 'pair') {
    const [a, b] = data.series;
    const offset = b ? 0 : 1;
    const differences = a.values.slice(offset).map((v, i) => v - (b ? b.values[i] : a.values[i]));
    expect(adaptive.brief.companion.labels).toEqual(data.labels.slice(offset));
    expect(adaptive.brief.companion.series[0].values).toEqual(differences);
    const expected = task.plan.reading === 'higher' ? a.values.flatMap((value, i) => (value > b.values[i] ? [i] : [])) : [differences.map(Math.abs).indexOf(Math.max(...differences.map(Math.abs)))];
    expect(adaptive.brief.highlights).toEqual(expected);
  }
});

// 以下验算只用原始数据和题意，不读取渲染结果、自动解读或宿主计算函数。
it('读数题分别读取末行、最大值或最小值', () => {
  for (const id of ['practice', 'museum', 'workshop', 'queue']) {
    const { a, unit, expected } = item(id);
    const value = id === 'workshop' ? Math.max(...a) : id === 'queue' ? Math.min(...a) : a[a.length - 1];
    expect(a.filter((v) => v === value)).toHaveLength(1);
    expect(expected).toBe(value + ' ' + unit);
  }
});

it('走势题分别检查唯一的峰值、最长严格升降段、首尾方向与回落次数', () => {
  const heat = item('temperature');
  const peaks = heat.labels.filter((_, i) => heat.a[i] > heat.a[i - 1] && heat.a[i] > heat.a[i + 1]);
  expect(peaks).toEqual([heat.expected]);

  const recycling = item('recycling');
  const spans: { label: string; length: number }[] = [];
  for (let i = 0; i < recycling.a.length; i++)
    for (let j = i + 1; j < recycling.a.length; j++) {
      const signs = recycling.a.slice(i + 1, j + 1).map((v, k) => Math.sign(v - recycling.a[i + k]));
      if (signs.every((s) => s === 1) || signs.every((s) => s === -1)) spans.push({ label: recycling.labels[i] + '到 ' + recycling.labels[j], length: j - i });
    }
  const longest = Math.max(...spans.map((s) => s.length));
  expect(spans.filter((s) => s.length === longest).map((s) => s.label)).toEqual([recycling.expected]);

  const energy = item('energy');
  const dips = energy.a.slice(1).filter((v, i) => v < energy.a[i]).length;
  const net = energy.a[energy.a.length - 1] - energy.a[0];
  expect(net).not.toBe(0);
  expect(energy.expected).toBe((net > 0 ? '更多' : '更少') + '，' + dips + ' 次');
});

it('差值题保留方向，区分相邻两天与同一行的两列，排除相等项', () => {
  function uniqueLargest(values: number[]) {
    const abs = values.map(Math.abs);
    const max = Math.max(...abs);
    expect(abs.filter((v) => v === max)).toHaveLength(1);
    return abs.indexOf(max);
  }
  const inventory = item('inventory');
  const deltas = inventory.a.slice(1).map((v, i) => v - inventory.a[i]);
  const i = uniqueLargest(deltas);
  expect(inventory.expected).toBe(inventory.labels[i + 1] + (deltas[i] > 0 ? '增加' : '减少'));

  const bikes = item('bikes');
  const gaps = bikes.a.map((v, i) => v - bikes.b[i]);
  const j = uniqueLargest(gaps);
  expect(bikes.expected).toBe(bikes.labels[j] + (gaps[j] > 0 ? '借车多' : '还车多'));

  const cards = item('postcards');
  expect(cards.a.some((v, i) => v === cards.b[i])).toBe(true);
  expect(cards.expected).toBe(cards.labels.filter((_, i) => cards.a[i] > cards.b[i]).join('、'));
});

it('读图统计按相邻观测和严格比较计数，首期没有上期，持平不算回落', () => {
  const chart = { title: '', mark: 'line' as const, unit: '度', labels: ['A', 'B', 'C', 'D', 'E'], series: [{ name: '用电量', values: [-1, -1, 0, 1, -1] }] };
  const groups = compareColumns(chart, 'change');
  expect(groups).toEqual({ up: [2, 3], down: [4], equal: [1] });
  const result = { format: 'chart' as const, reading: 'change' as const, headline: '', detail: '', chart, focus: { series: 0, index: 4, reference: { series: 0, index: 0 } } };
  expect(readingStats(result)).toEqual(['A → E', '首尾持平', '上升 2 次', '下降 1 次', '持平 1 次']);
  chart.series[0].values.fill(3);
  expect(readingStats(result)).toEqual(['A → E', '首尾持平', '上升 0 次', '下降 0 次', '持平 4 次']);
});

it('统计不读选项和答案，转折、连续段和多位置比较使用原表坐标', () => {
  const stats = (id: string) => {
    const task = tasks.find((t) => t.id === id)!;
    return readingStats(taskPresentation({ ...task, question: '', explanation: '', options: [], correct: -1 }, 'annotated'));
  };
  expect(stats('temperature')).toEqual(['14 时 由升转降', '↗ 6 ℃', '↘ 4 ℃']);
  expect(stats('recycling')).toEqual(['2 月 → 5 月', '连续下降 3 次', '累计减少 24 吨']);
  expect(stats('energy')).toEqual(['1 月 → 7 月', '净增 22 度', '上升 3 次', '下降 3 次']);
  expect(stats('bikes')).toEqual(['公园', '还车多 22 次']);
  expect(stats('postcards').slice(1)).toEqual(['周二 +1 张', '周六 +15 张', '周日 +10 张']);
});
