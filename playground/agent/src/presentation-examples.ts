import type { PresentationPlan } from './presentation-transport';

// 预设问题供静态站点使用。手写问题始终经模型选取字段和呈现方式。
export function examplesFor(datasetId: string, version: string) {
  function example(title: string, question: string, label: string, series: string[], format: PresentationPlan['format'], reading: PresentationPlan['reading'], mark: PresentationPlan['mark']) {
    const plan: PresentationPlan = { datasetId, version, label, series, format, reading, mark };
    return { title, question, plan };
  }
  switch (datasetId) {
    case 'orders-weekly':
      return [example('最新一周', '最新一周有多少线上订单？', 'week', ['web'], 'number', 'latest', 'none'), example('净变化', '线上订单从第一周到最后一周净变化多少？', 'week', ['web'], 'number', 'change', 'none'), example('整体走势', '按周看看线上订单的整体走势。', 'week', ['web'], 'chart', 'change', 'line'), example('局部转折', '画出线上订单的走势，标出最明显的转折。', 'week', ['web'], 'chart', 'turn', 'line'), example('逐周增减', '看看线上订单的走势，也列出每周比上周增减了多少。', 'week', ['web'], 'pair', 'change', 'line')];
    case 'cashflow':
      return [example('最大差额', '收入与支出差距最大的月份，收入减支出是多少？', 'month', ['income', 'cost'], 'number', 'gap', 'none'), example('只看走势', '只画收入与支出两条折线，不加标注。', 'month', ['income', 'cost'], 'chart', 'plain', 'line'), example('标出差距', '对比每月收支，标出收入和支出差距最大的月份。', 'month', ['income', 'cost'], 'chart', 'gap', 'line'), example('逐月差额', '对比每月收入和支出，并展示每月收入减支出的差额。', 'month', ['income', 'cost'], 'pair', 'gap', 'line'), example('收入较高的月份', '在收支折线图上标出所有收入高于支出的月份。', 'month', ['income', 'cost'], 'chart', 'higher', 'line')];
    case 'delivery-regions':
      return [example('最短时长', '哪个地区的平均配送时长最短？需要多少小时？', 'region', ['hours'], 'number', 'min', 'none'), example('地区对比', '用柱状图对比各地平均配送时长，标出最高和最低值。', 'region', ['hours'], 'chart', 'range', 'bar'), example('只标最高值', '画出各地区平均配送时长，只标最高值。', 'region', ['hours'], 'chart', 'max', 'bar'), example('逐地差额', '并排比较各地区发货量和签收量，也画出逐地差额。', 'region', ['shipped', 'signed'], 'pair', 'gap', 'bar')];
    default:
      throw new Error('没有与这份结果表匹配的示例。');
  }
}
