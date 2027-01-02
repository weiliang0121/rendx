const name = { type: 'string', minLength: 1, maxLength: 32 };

export function createCalculationTool(datasets?: string[]) {
  const label = datasets ? { type: 'string', pattern: '^L[0-9]{6,}$' } : name;
  const series = datasets ? { type: 'string', pattern: '^S[0-9]{6,}$' } : name;
  return {
    type: 'function',
    function: {
      name: 'calculate_chart' as const,
      description: '只读当前数值图，由宿主计算。sum 单系列求和。difference 同一系列从 from 到 to 的变化量（to 减 from）。maxGap 两个系列逐分类比较，求最大绝对差。rank 按数值排列分类。share 一个分类在本系列合计中的百分比（非负数据）。' + (datasets ? '请指定目标面板的 datasetId，系列字段传 S 开头的 ID，分类字段传 L 开头的 ID。' : '仅传图中原名，不传数据或算式。'),
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['operation', 'series', 'scope', ...(datasets ? ['datasetId'] : [])],
        properties: {
          ...(datasets ? { datasetId: { type: 'string', enum: datasets } } : {}),
          operation: { type: 'string', enum: ['sum', 'difference', 'maxGap', 'rank', 'share'] },
          series: { ...series, description: datasets ? '系列 ID' : '系列名' },
          scope: { type: 'string', enum: ['visible', 'selection'], description: '整个可见范围用 visible。仅计算框选项用 selection。' },
          panel: { type: 'string', enum: ['main', 'related'], description: '默认主图。仅联动副图使用 related。' },
          other: { ...series, description: datasets ? '仅 maxGap 必填，第二个系列 ID' : '仅 maxGap 必填，第二个系列名' },
          from: { ...label, description: datasets ? '仅 difference 必填，起点分类 ID，使用 labels 的键' : '仅 difference 必填，起点分类' },
          to: { ...label, description: datasets ? '仅 difference 必填，终点分类 ID，使用 labels 的键' : '仅 difference 必填，终点分类' },
          order: { type: 'string', enum: ['asc', 'desc'], description: '仅 rank 必填，升序 asc，降序 desc，并列按原顺序' },
          label: { ...label, description: datasets ? '仅 share 必填，分子分类 ID，使用 labels 的键' : '仅 share 必填，分子分类名' },
          format: { type: 'string', enum: ['summary', 'value', 'labels'], description: '默认 summary 含说明。只回数字用 value（百分数不含 %），排名只回分类名用 labels。' },
        },
      },
    },
  };
}
