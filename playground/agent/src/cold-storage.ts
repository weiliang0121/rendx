import { createSeriesDataset } from './binding.ts';

const temperatures = [3.6, 3.8, 3.9, 3.8, 4, 4.1, 4, 3.9, 4.1, 4, 4.2, 4.1, 4.4, 4, 4.1, 4.2, 4, 3.8, 3.9, 4, 4.1, 3.9, 3.8, 4];

export const COLD_STORAGE = createSeriesDataset(
  {
    datasetId: 'annotation-dense',
    version: '1',
    fields: [
      { id: 'label', type: 'time', name: '时刻' },
      { id: 'v0', type: 'number', name: '冷库温度', unit: '℃' },
    ],
  },
  temperatures.map((v0, i) => ({ label: 10 + Math.floor(i / 12) + ':' + String((i * 5) % 60).padStart(2, '0'), v0 })),
);

export const COLD_STORAGE_PLAN = {
  datasetId: COLD_STORAGE.schema.datasetId,
  version: COLD_STORAGE.schema.version,
  label: 'label',
  series: ['v0'],
  mark: 'line' as const,
  reading: 'turn' as const,
};
