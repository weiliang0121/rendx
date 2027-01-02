import { BINDING_SAMPLES } from './binding-samples.ts';
import { createRelationTable } from './relation-table.ts';

// 三个站点独立的日汇总。与小时箱线图的单库测温表没有关联。
function coldStorage() {
  const rows: (number | string)[][] = [];
  const sites = [
    ['北库', 17, 810],
    ['西库', 23, 640],
    ['南库', 29, 490],
  ] as const;
  const weather = [-1.5, -3.2, 0.2, 1.7, 3.4, 2.1, -1.1, 0.7, 2.6, 1.3, -2.4, -0.8, -1.8, 3];
  for (const [s, [name, base, load]] of sites.entries()) {
    for (let i = 0; i < 14; i++) {
      const date = '06-' + String(i + 1).padStart(2, '0');
      const offset = weather[(i + 3 * s) % weather.length] + (s - 1) * 0.3;
      const openings = 18 + (((i + 1) * (7 + s * 2)) % 19);
      const energy = Math.round(load + 15 * offset + 1.7 * (openings - 24) + ((i * 11 + s * 3) % 31) - 15 + (s === 1 && i === 8 ? 72 : 0));
      rows.push([name + ' · ' + date, name, Number((base + offset).toFixed(1)), energy, openings]);
    }
  }
  return createRelationTable(['记录', '站点', '库外气温（℃）', '日用电量（kWh）', '开门次数（次）'], rows);
}

// 直接使用「看变化」的结果表。每个指标独立取值，两个数值轴允许单位不同。
function boundSample(sample: (typeof BINDING_SAMPLES)[number]) {
  const { dataset, initial, title } = sample;
  const { datasetId, version, fields } = dataset.schema;
  const metrics = fields.filter((f) => f.type === 'number');
  const columns = metrics.map(({ id }) => dataset.bind({ datasetId, version, label: initial.label, series: [id] }));
  const headers = [fields.find((f) => f.id === initial.label)!.name, ...metrics.map((f) => f.name + (f.unit ? '（' + f.unit + '）' : ''))];
  const rows = columns[0].labels.map((label, i) => [label, ...columns.map((c) => c.series[0].values[i])]);
  return { id: datasetId, title, table: createRelationTable(headers, rows) };
}

export const RELATION_SAMPLES = [{ id: 'energy', title: '冷库能耗', table: coldStorage() }, ...BINDING_SAMPLES.map(boundSample)];
