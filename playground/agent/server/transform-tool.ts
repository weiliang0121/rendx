const name = { type: 'string', minLength: 1, maxLength: 32 };
const categories = { type: 'array', minItems: 1, maxItems: 48, uniqueItems: true, items: name };

export function createTransformTool(hasSelection: boolean, datasetId?: string) {
  const series = datasetId ? { type: 'string', description: '当前系列的 S 开头 ID' } : name;
  const labels = datasetId ? { ...categories, items: { type: 'string', description: '当前分类的 L 开头 ID' } } : categories;
  const scope = hasSelection ? { type: 'string', enum: ['visible', 'selection'], description: '默认 visible。仅在用户明确指定当前选区时用 selection。' } : { type: 'string', enum: ['visible'], description: '当前图没有选区。使用 visible，明确要求框选数据时先澄清。' };
  return {
    type: 'function',
    function: {
      name: 'transform_chart' as const,
      description: '根据当前主图生成一张新图。至少指定一项操作，按系列选择、分类选择、数值筛选、分组聚合、计算变化率、排序、截取的顺序执行。省略无需执行的操作。禁止传入数据值、公式或图号。',
      parameters: {
        type: 'object',
        required: datasetId ? ['scope', 'datasetId'] : ['scope'],
        additionalProperties: false,
        properties: {
          ...(datasetId ? { datasetId: { type: 'string', enum: [datasetId] } } : {}),
          scope,
          title: { type: 'string', minLength: 1, maxLength: 60 },
          mark: { type: 'string', enum: ['line', 'bar', 'area'], description: '未指定时保留当前图形。' },
          series: { ...categories, items: series, maxItems: 4, description: datasetId ? '按顺序列出要保留的系列 ID，默认全部保留。' : '按顺序列出需要保留的系列名。默认全部保留。筛选和排序只能引用保留的系列。' },
          labels: { ...labels, description: datasetId ? '只用于按 ID 选取原分类，保持原顺序。' : '只用于按名称选取原分类，保持原顺序。无需预先算出筛选、排名或变化率的结果。' },
          filter: {
            type: 'object',
            required: ['series', 'op', 'value'],
            additionalProperties: false,
            properties: { series, op: { type: 'string', enum: ['gt', 'gte', 'lt', 'lte', 'eq', 'neq'] }, value: { type: 'number', description: '用户指定的比较阈值。' } },
          },
          groups: {
            type: 'array',
            minItems: 1,
            maxItems: 48,
            description: '与 aggregate 同时提供。每个剩余分类恰好出现一次，组名唯一，按输出顺序列组。',
            items: { type: 'object', required: ['name', 'labels'], additionalProperties: false, properties: { name, labels } },
          },
          aggregate: { type: 'string', enum: ['sum', 'mean', 'min', 'max'], description: '对各组内的每个系列分别聚合。' },
          change: { type: 'string', enum: ['previous', 'year'], description: '环比 previous，去年同期同比 year。分类或组名须统一为 YYYY、YYYY-Qn 或 YYYY-MM。自动跳过缺少基期的项，计算为百分数。' },
          sort: { type: 'object', description: '只按系列数值排序。变化率按日历顺序展示时省略此项。', required: ['series', 'order'], additionalProperties: false, properties: { series, order: { type: 'string', enum: ['asc', 'desc'] } } },
          limit: { type: 'integer', minimum: 1, description: '保留排序后的前几项。' },
        },
      },
    },
  };
}
