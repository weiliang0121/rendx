import type { Challenge, ChallengeTurn } from './challenges.ts';
import type { ChartData } from '../../playground/agent/src/protocol.ts';

interface Step {
  question: string;
  transform: Record<string, unknown>;
  expected: ChartData;
}

// 答案按原始数据独立写定。两种离线调用只拿副本，判分只看最终视图，标题可自由拟定。
function scenario(id: string, chart: ChartData, selection: string[], steps: Step[]): Challenge {
  return {
    id: 'transform-' + id,
    initial: { source: 'custom', chart, selection },
    turns: steps.map<ChallengeTurn>(({ question, transform, expected }) => ({
      question,
      tool: 'draw_chart',
      args: { source: 'custom', scope: 'all', ...structuredClone(expected) },
      transform: { ...transform, mark: expected.mark, title: expected.title },
      check(view) {
        if (view.source !== 'custom') return 'source';
        if (view.detail) return 'mode';
        if (view.selection.length) return 'selection';
        const result = view.chart;
        if (result.mark !== expected.mark) return 'mark';
        if (result.unit !== expected.unit) return 'unit';
        if (result.labels.length !== expected.labels.length || expected.labels.some((label) => !result.labels.includes(label))) return 'labels';
        if (expected.labels.some((label, i) => result.labels[i] !== label)) return 'order';
        if (result.series.length !== expected.series.length) return 'series';
        for (const [i, { name, values }] of expected.series.entries()) {
          const row = result.series[i];
          if (row.name !== name) return 'series';
          if (row.values.length !== values.length || values.some((value, j) => row.values[j] !== value)) return 'values';
        }
        return null;
      },
    })),
  };
}

export const transforms: Challenge[] = [
  scenario(
    'fabric',
    {
      title: '各色布料用量',
      mark: 'bar',
      unit: '米',
      labels: ['靛蓝', '藤黄', '松绿', '绛红', '银灰', '月白', '烟紫'],
      series: [
        { name: '样衣', values: [3, 4.5, 2, 6, 4, 2.5, 5] },
        { name: '量产', values: [162.5, 84, 0, 95.25, 54, 131, 97] },
        { name: '补单', values: [0, 24, 17, 10, 0, 8.5, 6] },
      ],
    },
    ['藤黄', '松绿', '绛红'],
    [
      {
        question: '这次从全图挑靛蓝、松绿、银灰、月白四种颜色，沿用原顺序。只留量产和补单，系列名和单位不变，另画一张柱状图。',
        transform: { scope: 'visible', labels: ['靛蓝', '松绿', '银灰', '月白'], series: ['量产', '补单'] },
        expected: {
          title: '四种布料用量',
          mark: 'bar',
          unit: '米',
          labels: ['靛蓝', '松绿', '银灰', '月白'],
          series: [
            { name: '量产', values: [162.5, 0, 54, 131] },
            { name: '补单', values: [0, 17, 0, 8.5] },
          ],
        },
      },
    ],
  ),
  scenario(
    'lifts',
    {
      title: '滑雪场缆车排队时长',
      mark: 'bar',
      unit: '分钟',
      labels: ['雪松', '山鹰', '溪谷', '飞鸟', '白桦', '云顶', '长岭', '青峰'],
      series: [
        { name: '平日', values: [1, 7, 3.5, 2, 5.5, 4, 3, 2.5] },
        { name: '周末', values: [4, 11, 8, 6, 8, 14, 8, 5] },
      ],
    },
    ['山鹰', '溪谷', '飞鸟', '白桦', '云顶', '长岭'],
    [
      {
        question: '仅在选区里找周末排队最短的三条缆车线。用柱状图从短到长画出这三条的平日和周末时长，同样长的按原图顺序取舍和排列。图例和单位照旧。',
        transform: { scope: 'selection', sort: { series: '周末', order: 'asc' }, limit: 3 },
        expected: {
          title: '周末排队最短的三条缆车线',
          mark: 'bar',
          unit: '分钟',
          labels: ['飞鸟', '溪谷', '白桦'],
          series: [
            { name: '平日', values: [2, 3.5, 5.5] },
            { name: '周末', values: [6, 8, 8] },
          ],
        },
      },
    ],
  ),
  scenario(
    'inventory',
    {
      title: '乐器盘点盈亏',
      mark: 'bar',
      unit: '件',
      labels: ['中提琴', '圆号', '长笛', '单簧管', '小号', '双簧管', '大提琴'],
      series: [
        { name: '初盘', values: [-1, 1, -8, 5, 6, -3, 1] },
        { name: '复盘', values: [0, 1, -3, 0, 4, -2, 0] },
      ],
    },
    [],
    [
      {
        question: '把复盘盈亏不为零的乐器单独画一张柱状图，只画“复盘”，单位件。按带正负号的数值从大到小排。',
        transform: { scope: 'visible', series: ['复盘'], filter: { series: '复盘', op: 'neq', value: 0 }, sort: { series: '复盘', order: 'desc' } },
        expected: { title: '复盘盈亏', mark: 'bar', unit: '件', labels: ['小号', '圆号', '双簧管', '长笛'], series: [{ name: '复盘', values: [4, 1, -2, -3] }] },
      },
    ],
  ),
  scenario(
    'camping',
    {
      title: '露营装备租用情况',
      mark: 'bar',
      unit: '套',
      labels: ['帐篷', '炉具', '睡袋', '桌椅', '照明', '天幕', '餐具'],
      series: [
        { name: '租出', values: [27, 20, 31, 22, 18, 35, 24] },
        { name: '逾期', values: [3, 0, 2, 0, 0, 4, 1] },
      ],
    },
    ['炉具', '睡袋', '桌椅', '照明', '天幕', '餐具'],
    [
      {
        question: '从框选的装备中挑出租出至少 20 套的，按租出套数从多到少画一张柱状图，租出、逾期两项都看，图例和单位沿用原图。',
        transform: { scope: 'selection', filter: { series: '租出', op: 'gte', value: 20 }, sort: { series: '租出', order: 'desc' } },
        expected: {
          title: '租出至少二十套的装备',
          mark: 'bar',
          unit: '套',
          labels: ['天幕', '睡袋', '餐具', '桌椅', '炉具'],
          series: [
            { name: '租出', values: [35, 31, 24, 22, 20] },
            { name: '逾期', values: [4, 2, 1, 0, 0] },
          ],
        },
      },
      {
        question: '就从刚画的图里挑逾期为零的装备，再画一张柱状图。沿用刚才的顺序、两个系列和单位。',
        transform: { scope: 'visible', filter: { series: '逾期', op: 'eq', value: 0 } },
        expected: {
          title: '无逾期的装备',
          mark: 'bar',
          unit: '套',
          labels: ['桌椅', '炉具'],
          series: [
            { name: '租出', values: [22, 20] },
            { name: '逾期', values: [0, 0] },
          ],
        },
      },
    ],
  ),
  scenario(
    'recycling',
    {
      title: '回收站称重',
      mark: 'bar',
      unit: '千克',
      labels: ['石塘', '云溪', '松门', '碧湖', '高桥', '河口', '桃湾'],
      series: [
        { name: '纸板', values: [142.5, 78, 133, 92.5, 113, 88.5, 109] },
        { name: '玻璃', values: [76, 51.5, 69.5, 45, 62, 83.5, 58] },
      ],
    },
    ['松门', '碧湖'],
    [
      {
        question: '全图各站按片区汇总。云溪、高桥归东区，石塘、碧湖、桃湾归西区，松门、河口归南区。分别加总纸板和玻璃，按东区、西区、南区的顺序另画柱状图，图例和单位不变。',
        transform: {
          scope: 'visible',
          groups: [
            { name: '东区', labels: ['云溪', '高桥'] },
            { name: '西区', labels: ['石塘', '碧湖', '桃湾'] },
            { name: '南区', labels: ['松门', '河口'] },
          ],
          aggregate: 'sum',
        },
        expected: {
          title: '片区回收总量',
          mark: 'bar',
          unit: '千克',
          labels: ['东区', '西区', '南区'],
          series: [
            { name: '纸板', values: [191, 344, 221.5] },
            { name: '玻璃', values: [113.5, 179, 153] },
          ],
        },
      },
      {
        question: '上图里玻璃合计少于 179 千克的片区，再按纸板从多到少画一张柱状图，两个系列都留下，名称和单位照旧。',
        transform: { scope: 'visible', filter: { series: '玻璃', op: 'lt', value: 179 }, sort: { series: '纸板', order: 'desc' } },
        expected: {
          title: '玻璃不足一百七十九千克的片区',
          mark: 'bar',
          unit: '千克',
          labels: ['南区', '东区'],
          series: [
            { name: '纸板', values: [221.5, 191] },
            { name: '玻璃', values: [153, 113.5] },
          ],
        },
      },
    ],
  ),
  scenario(
    'cheese',
    {
      title: '奶酪熟成天数',
      mark: 'line',
      unit: '天',
      labels: ['A1', 'A2', 'B1', 'B2', 'B3', 'C1', 'C2', 'C3'],
      series: [
        { name: '目标', values: [30, 30, 60, 60, 60, 90, 90, 90] },
        { name: '实际', values: [32, 29, 57, 58, 65, 86, 93, 98] },
      ],
    },
    ['A1', 'A2', 'B1', 'B2', 'B3', 'C1', 'C2'],
    [
      {
        question: '只用我框选的批次。A1、A2 叫短熟，B1、B2、B3 叫中熟，C1、C2 叫长熟。每组只算“实际”的平均天数，不取整，按短熟、中熟、长熟另画柱状图，系列名照旧。',
        transform: {
          scope: 'selection',
          series: ['实际'],
          groups: [
            { name: '短熟', labels: ['A1', 'A2'] },
            { name: '中熟', labels: ['B1', 'B2', 'B3'] },
            { name: '长熟', labels: ['C1', 'C2'] },
          ],
          aggregate: 'mean',
        },
        expected: { title: '平均熟成天数', mark: 'bar', unit: '天', labels: ['短熟', '中熟', '长熟'], series: [{ name: '实际', values: [30.5, 60, 89.5] }] },
      },
    ],
  ),
  scenario(
    'broadband',
    {
      title: '园区网络测速',
      mark: 'bar',
      unit: 'Mbps',
      labels: ['食堂', '前台', '礼堂', '展厅', '会客室', '中庭', '看台'],
      series: [
        { name: '下载', values: [184, 120, 335, 270, 161, 246, 307] },
        { name: '上传', values: [38, 21, 49, 53, 44, 37, 26] },
      ],
    },
    [],
    [
      {
        question: '下载超过 120 Mbps 的点位分三组，礼堂和看台叫活动区，展厅和中庭叫展示区，食堂和会客室叫服务区。各组下载、上传分别取最低值，按以上组序画柱状图，图例和单位不变。',
        transform: {
          scope: 'visible',
          filter: { series: '下载', op: 'gt', value: 120 },
          groups: [
            { name: '活动区', labels: ['礼堂', '看台'] },
            { name: '展示区', labels: ['展厅', '中庭'] },
            { name: '服务区', labels: ['食堂', '会客室'] },
          ],
          aggregate: 'min',
        },
        expected: {
          title: '各区最低网速',
          mark: 'bar',
          unit: 'Mbps',
          labels: ['活动区', '展示区', '服务区'],
          series: [
            { name: '下载', values: [307, 246, 161] },
            { name: '上传', values: [26, 37, 38] },
          ],
        },
      },
    ],
  ),
  scenario(
    'compressors',
    {
      title: '空压机噪声',
      mark: 'bar',
      unit: '分贝',
      labels: ['甲一', '甲二', '乙一', '乙二', '丙一', '丙二', '丁一', '丁二'],
      series: [{ name: '噪声', values: [72.1, 74, 68, 80.5, 77, 76, 80.5, 71] }],
    },
    [],
    [
      {
        question: '把甲一和甲二合为甲组，乙一和乙二合为乙组，丙一和丙二合为丙组，丁一和丁二合为丁组。按各组最高噪声从大到小画前三组柱状图，同值按甲乙丙丁的顺序。保留原系列名和单位。',
        transform: {
          scope: 'visible',
          groups: [
            { name: '甲组', labels: ['甲一', '甲二'] },
            { name: '乙组', labels: ['乙一', '乙二'] },
            { name: '丙组', labels: ['丙一', '丙二'] },
            { name: '丁组', labels: ['丁一', '丁二'] },
          ],
          aggregate: 'max',
          sort: { series: '噪声', order: 'desc' },
          limit: 3,
        },
        expected: { title: '各组峰值前三', mark: 'bar', unit: '分贝', labels: ['乙组', '丁组', '丙组'], series: [{ name: '噪声', values: [80.5, 80.5, 77] }] },
      },
    ],
  ),
  scenario(
    'driving',
    {
      title: '驾校月度学员数',
      mark: 'bar',
      unit: '人',
      labels: ['2025-01', '2024-11', '2025-04', '2024-12', '2025-02', '2025-05'],
      series: [
        { name: '报名', values: [155, 120, 207, 135, 124, 183] },
        { name: '结业', values: [128, 94, 139, 98, 143, 153] },
      ],
    },
    ['2025-04', '2024-12', '2025-02'],
    [
      {
        question: '全图的报名、结业分别和上一个自然月比，按时间从早到晚另画环比增长率折线图。上个月缺数据就跳过当月。月份格式和图例不变，单位 %，四舍五入到小数点后两位。',
        transform: { scope: 'visible', change: 'previous' },
        expected: {
          title: '学员人数月环比',
          mark: 'line',
          unit: '%',
          labels: ['2024-12', '2025-01', '2025-02', '2025-05'],
          series: [
            { name: '报名', values: [12.5, 14.81, -20, -11.59] },
            { name: '结业', values: [4.26, 30.61, 11.72, 10.07] },
          ],
        },
      },
    ],
  ),
  scenario(
    'vending',
    {
      title: '自动售货机销量',
      mark: 'line',
      unit: '瓶',
      labels: ['2023-Q3', '2023-Q4', '2024-Q1', '2024-Q3', '2024-Q4', '2025-Q1', '2025-Q2'],
      series: [
        { name: '汽水', values: [2323, 1475, 1258, 3191, 1679, 1382, 1985] },
        { name: '果汁', values: [1360, 830, 913, 1764, 966, 966, 1320] },
      ],
    },
    ['2023-Q4', '2024-Q1', '2024-Q3', '2024-Q4', '2025-Q1'],
    [
      {
        question: '只在框选范围内算果汁的季度环比增长率，选区里找不到上个自然季度就略过该季。按时间顺序画柱状图，季度标签照旧，系列名仍用“果汁”，单位 %，四舍五入到两位小数。',
        transform: { scope: 'selection', series: ['果汁'], change: 'previous' },
        expected: { title: '果汁销量季环比', mark: 'bar', unit: '%', labels: ['2024-Q1', '2024-Q4', '2025-Q1'], series: [{ name: '果汁', values: [10, -45.24, 0] }] },
      },
    ],
  ),
  scenario(
    'laundry',
    {
      title: '洗衣房月处理量',
      mark: 'area',
      unit: '件',
      labels: ['2023-06', '2023-08', '2023-10', '2024-06', '2024-08', '2024-09', '2024-10', '2025-08', '2025-09', '2025-10'],
      series: [{ name: '洗涤量', values: [2000, 2275, 1875, 2300, 2145, 2010, 2500, 2388, 2137, 2300] }],
    },
    [],
    [
      {
        question: '先剔除洗涤量超过 2300 件的月份，再用剩下的月份算同比增长率，去年同月不在其中就跳过。按时间先后另画折线图，月份和系列名沿用原文，单位 %，四舍五入到两位小数。',
        transform: { scope: 'visible', filter: { series: '洗涤量', op: 'lte', value: 2300 }, change: 'year' },
        expected: { title: '筛选后洗涤量月同比', mark: 'line', unit: '%', labels: ['2024-06', '2024-08', '2025-09'], series: [{ name: '洗涤量', values: [15, -5.71, 6.32] }] },
      },
    ],
  ),
  scenario(
    'maps',
    {
      title: '离线地图季度下载量',
      mark: 'line',
      unit: '次',
      labels: ['2023-Q2', '2023-Q4', '2024-Q1', '2024-Q2', '2024-Q4', '2025-Q1', '2025-Q2', '2025-Q3'],
      series: [
        { name: '城区版', values: [914, 1631, 1145, 1758, 2790, 2164, 3197, 3551] },
        { name: '徒步版', values: [1782, 826, 956, 2149, 1109, 842, 2381, 3652] },
      ],
    },
    [],
    [
      {
        question: '从全图找出徒步版下载量同比增长率最高的三个季度，按增长率从高到低画柱状图。和上年同季度比，缺基期的跳过。只画“徒步版”，季度写法不变，单位 %，四舍五入到两位小数。',
        transform: { scope: 'visible', series: ['徒步版'], change: 'year', sort: { series: '徒步版', order: 'desc' }, limit: 3 },
        expected: { title: '徒步版下载量季同比前三', mark: 'bar', unit: '%', labels: ['2024-Q4', '2024-Q2', '2025-Q2'], series: [{ name: '徒步版', values: [34.26, 20.59, 10.8] }] },
      },
    ],
  ),
];
