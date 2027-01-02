import { datasetContext } from '../src/dataset.ts';

// 两组实验共享工具定义和执行规则。模型只能选择维度和指标，不能提交原始行、代码或结果。
const { dimensions, metrics, datasetId } = datasetContext(false);

export const datasetTool = {
  type: 'function',
  function: {
    name: 'query_dataset' as const,
    description: '在指定数据集内筛选并求和。省略 groupBy 时直接回答合计和单位，指定单个分组维度时生成新图。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['datasetId', 'metric'],
      properties: {
        datasetId: { type: 'string', enum: [datasetId] },
        metric: { type: 'string', enum: Object.keys(metrics), description: '只汇总一个指标。' },
        filters: {
          type: 'object',
          description: '每个条件写成值的数组。同列取并集，不同列取交集。不限制的列省略。',
          additionalProperties: false,
          properties: Object.fromEntries(Object.entries(dimensions).map(([key, options]) => [key, { type: 'array', items: { type: 'string', enum: options }, minItems: 1, maxItems: options.length, uniqueItems: true }])),
        },
        groupBy: { type: 'string', enum: Object.keys(dimensions), description: '绘图的横轴。只问合计时省略。' },
        mark: { type: 'string', enum: ['bar', 'line', 'area'], description: '仅绘图时指定，趋势用折线，分类比较用柱状。' },
        order: { type: 'string', enum: ['asc', 'desc'], description: '按分组后的合计值排序。默认按维度原顺序。' },
        limit: { type: 'integer', minimum: 1, maximum: 48, description: '仅在指定 order 时截取前几组。' },
      },
    },
  },
};
