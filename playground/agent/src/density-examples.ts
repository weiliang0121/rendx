import { COLD_STORAGE, COLD_STORAGE_PLAN } from './cold-storage.ts';
import { examplesFor } from './presentation-examples.ts';

import type { PresentationPlan } from './presentation-transport.ts';

export function densityExamples(datasetId: string, version: string): ReturnType<typeof examplesFor> {
  if (datasetId !== COLD_STORAGE.schema.datasetId) {
    const examples = examplesFor(datasetId, version);
    if (datasetId === 'orders-weekly') {
      examples.push({
        title: '连续变化',
        question: '画出每周线上订单，标出连续上升或连续下降最久的区间。',
        plan: { datasetId, version, label: 'week', series: ['web'], format: 'chart', reading: 'streak', mark: 'line' },
      });
    }
    return examples;
  }
  function example(title: string, question: string, reading: PresentationPlan['reading'], format: PresentationPlan['format'] = 'chart') {
    const plan: PresentationPlan = { datasetId, version, label: 'label', series: ['v0'], format, reading, mark: format === 'number' ? 'none' : 'line' };
    return { title, question, plan };
  }
  return [example('局部转折', '画出冷库温度走势，标出最明显的转折和前后两次读数的位置。', 'turn'), example('只看读数', '最后一次测得的冷库温度是多少？只给读数和时刻。', 'latest', 'number'), example('只画原图', '只画冷库温度的完整折线，不加标注。', 'plain'), example('只标最高', '画出冷库温度走势，只标出最高温度。', 'max'), example('整体走势', '画出冷库温度的整体走势，比较第一次和最后一次的读数。', 'change'), example('相邻变化', '画出冷库温度走势，标出温度变化幅度最大的相邻两次测量。', 'swing'), example('逐次增减', '画出冷库温度走势，再用一张图展示每次测量比上一次升降了多少。', 'change', 'pair')];
}

export const DENSITY_SAMPLE = {
  title: '冷库温度',
  countUnit: '次',
  dataset: COLD_STORAGE,
  initial: COLD_STORAGE_PLAN,
  questions: densityExamples(COLD_STORAGE.schema.datasetId, COLD_STORAGE.schema.version).map(({ question }) => question),
};
