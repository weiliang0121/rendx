import { BINDING_SAMPLES } from './binding-samples.ts';
import { readPeriods } from './table-text.ts';

import type { CompositionTable } from './composition-stats.ts';

export interface CompositionSample {
  id: string;
  title: string;
  unit: string;
  table: CompositionTable;
}

// 四周的模拟电表。周日其他用电较少，制冷占比会升高。与单库测温、三站点日表相互独立。
function energy(): CompositionTable {
  const periods = Array.from({ length: 28 }, (_, i) => {
    const label = '2026-06-' + String(i + 1).padStart(2, '0');
    const week = Math.floor(i / 7);
    const day = i % 7;
    const values = day === 6 ? [420 + 10 * week, 54 + 2 * week, 48 - week, 42 + week] : day === 5 ? [450 + 10 * week, 145 + 5 * week, 94 + 2 * week, 57 + week] : [420 + ((i * 19) % 119), 90 + ((i * 43) % 84), 68 + ((i * 13) % 40), 53 + ((i * 11) % 39)];
    return { label, values };
  });
  return { fields: ['制冷', '除霜', '照明', '其他'], periods };
}

function orders(): CompositionTable {
  const { dataset, initial } = BINDING_SAMPLES[0];
  // 只取可相加的两个订单渠道。金额和订单数不能共用分母。
  const bound = dataset.bind({ datasetId: initial.datasetId, version: initial.version, label: initial.label, series: ['web', 'store'] });
  return { fields: bound.series.map((s) => s.name), periods: bound.labels.map((label, i) => ({ label, values: bound.series.map((s) => s.values[i]) })) };
}

export const COMPOSITION_SAMPLES: CompositionSample[] = [
  { id: 'power', title: '冷库用电', unit: 'kWh', table: energy() },
  { id: 'orders-weekly', title: '每周订单', unit: '单', table: orders() },
];

export function parseCompositionTable(source: string): CompositionTable {
  return readPeriods(source, true);
}
