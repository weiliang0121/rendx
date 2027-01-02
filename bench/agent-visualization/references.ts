import { checkChart } from './cases.ts';

import type { Challenge, ChallengeTurn } from './challenges.ts';
import type { ChartData } from '../../playground/agent/src/protocol.ts';

interface Step {
  question: string;
  transform: Record<string, unknown>;
  expected: ChartData;
}

// 分类、系列和数值均手工列出。判分只读答案，两组可用不同的工具参数生成同一视图。
function scenario(id: string, chart: ChartData, selection: string[], ...steps: Step[]): Challenge {
  return {
    id: 'reference-' + id,
    initial: { source: 'custom', chart, selection },
    turns: steps.map<ChallengeTurn>(({ question, transform, expected }) => {
      const values = Object.fromEntries(expected.series.map((row) => [row.name, row.values]));
      return {
        question,
        tool: 'draw_chart',
        args: { source: 'custom', scope: 'all', ...structuredClone(expected) },
        transform: { ...transform, mark: expected.mark, title: expected.title },
        check(view) {
          if (view.source !== 'custom') return 'source';
          if (view.detail) return 'mode';
          if (view.selection.length) return 'selection';
          if (view.chart.mark !== expected.mark) return 'mark';
          const failure = checkChart(view, 'custom', expected.labels, values, expected.unit);
          if (failure) return failure;
          if (expected.labels.some((label, i) => view.chart.labels[i] !== label)) return 'order';
          if (expected.series.some(({ name }, i) => view.chart.series[i].name !== name)) return 'series';
          return null;
        },
      };
    }),
  };
}

export const references: Challenge[] = [
  scenario(
    'nursery',
    {
      title: '苗圃调拨',
      mark: 'bar',
      unit: '株',
      labels: ['榉树', '朴树', '榔榆', '榆树', '枫杨', '枫香', '栾树', '楸树'],
      series: [
        { name: '计划调入', values: [31, 18, 25, 27, 52, 11, 35, 24] },
        { name: '实际调出', values: [7, 8, 3, 12, 5, 14, 18, 22] },
        { name: '实际调入', values: [28, 19, 16, 26, 51, 10, 33, 23] },
      ],
    },
    ['榆树', '枫杨', '枫香'],
    {
      question: '从全图挑出榉树、榔榆、枫香和楸树，树种顺序照旧。另画柱状图，先放实际调入，再放实际调出，沿用原名和单位。',
      transform: { scope: 'visible', labels: ['榉树', '榔榆', '枫香', '楸树'], series: ['实际调入', '实际调出'] },
      expected: {
        title: '四种苗木的实际调拨',
        mark: 'bar',
        unit: '株',
        labels: ['榉树', '榔榆', '枫香', '楸树'],
        series: [
          { name: '实际调入', values: [28, 16, 10, 23] },
          { name: '实际调出', values: [7, 3, 14, 22] },
        ],
      },
    },
  ),
  scenario(
    'spindles',
    {
      title: '主轴备件库存',
      mark: 'bar',
      unit: '件',
      labels: ['HZ-07B/2026-00418-L01', 'HZ-07B/2026-00418-L10', 'HZ-07B/2026-00481-L01', 'HZ-07B/2026-00481-L10', 'HZ-07D/2026-00418-L01', 'HZ-07D/2026-00418-L10'],
      series: [
        { name: '库内可用量（含借入）', values: [14, 8, 16, 3, 18, 7] },
        { name: '库内可用量（不含借入）', values: [11, 2, 13, 1, 15, 6] },
      ],
    },
    [],
    {
      question: '这次只盘点料号末尾是 L10 的备件。按原顺序把不含借入的库内可用量画成柱状图，料号、图例和单位都照原图写。',
      transform: { scope: 'visible', labels: ['HZ-07B/2026-00418-L10', 'HZ-07B/2026-00481-L10', 'HZ-07D/2026-00418-L10'], series: ['库内可用量（不含借入）'] },
      expected: {
        title: 'L10 备件可用量',
        mark: 'bar',
        unit: '件',
        labels: ['HZ-07B/2026-00418-L10', 'HZ-07B/2026-00481-L10', 'HZ-07D/2026-00418-L10'],
        series: [{ name: '库内可用量（不含借入）', values: [2, 1, 6] }],
      },
    },
  ),
  scenario(
    'prints',
    {
      title: '海报印量',
      mark: 'bar',
      unit: '张',
      labels: ['A3+ / 哑光', 'A3 / 哑光', 'A3+ / 亮光', 'A3 / 亮光', 'A2+ / 哑光', 'A2 / 哑光'],
      series: [
        { name: 'CMYK + 白墨', values: [42, 35, 28, 37, 16, 24] },
        { name: 'CMYK', values: [34, 48, 39, 32, 18, 15] },
        { name: 'CMYK + 专色', values: [11, 19, 13, 25, 20, 23] },
      ],
    },
    [],
    {
      question: '把所有带加号的纸张规格单独画一张柱状图。只看加白墨和加专色这两项，规格、图例都保留原来的写法和顺序，单位仍用张。',
      transform: { scope: 'visible', labels: ['A3+ / 哑光', 'A3+ / 亮光', 'A2+ / 哑光'], series: ['CMYK + 白墨', 'CMYK + 专色'] },
      expected: {
        title: '加大规格海报印量',
        mark: 'bar',
        unit: '张',
        labels: ['A3+ / 哑光', 'A3+ / 亮光', 'A2+ / 哑光'],
        series: [
          { name: 'CMYK + 白墨', values: [42, 28, 16] },
          { name: 'CMYK + 专色', values: [11, 13, 20] },
        ],
      },
    },
  ),
  scenario(
    'stations',
    {
      title: '各工位按班组记录的装配量',
      mark: 'bar',
      unit: '台',
      labels: ['L410003', 'L410001', 'L410004', 'L410002', 'L410006', 'L410005'],
      series: [
        { name: 'S220002', values: [10, 20, 15, 14, 12, 16] },
        { name: 'S220003', values: [9, 18, 13, 17, 8, 11] },
        { name: 'S220001', values: [7, 5, 8, 4, 6, 3] },
      ],
    },
    [],
    {
      question: '另做一张柱状图看 L410001、L410002、L410005 三个工位的装配量，工位沿用图上顺序。班组只放 S220001 和 S220002，S220001 排在图例第一位。保留工位、班组代号和单位。',
      transform: { scope: 'visible', labels: ['L410001', 'L410002', 'L410005'], series: ['S220001', 'S220002'] },
      expected: {
        title: '三处工位的装配量',
        mark: 'bar',
        unit: '台',
        labels: ['L410001', 'L410002', 'L410005'],
        series: [
          { name: 'S220001', values: [5, 4, 3] },
          { name: 'S220002', values: [20, 14, 16] },
        ],
      },
    },
  ),
  scenario(
    'routes',
    {
      title: '短驳线路班次',
      mark: 'bar',
      unit: '班',
      labels: ['北港 → 南港', '南港 → 北港', '北港 → 南港东', '南港东 → 北港', '北港东 → 南港', '南港 → 北港东'],
      series: [
        { name: '工作日 / 加班车', values: [7, 5, 2, 3, 6, 4] },
        { name: '节假日 / 加班车', values: [4, 9, 3, 8, 2, 5] },
      ],
    },
    ['南港 → 北港', '北港 → 南港东', '南港东 → 北港', '北港东 → 南港'],
    {
      question: '只看框选的线路，节假日加班车至少 3 班的留下。两项都画在新柱状图里，按工作日加班车从少到多排，图例顺序、线路名和单位不变。',
      transform: { scope: 'selection', filter: { series: '节假日 / 加班车', op: 'gte', value: 3 }, sort: { series: '工作日 / 加班车', order: 'asc' } },
      expected: {
        title: '节假日加班车至少三班的线路',
        mark: 'bar',
        unit: '班',
        labels: ['北港 → 南港东', '南港东 → 北港', '南港 → 北港'],
        series: [
          { name: '工作日 / 加班车', values: [2, 3, 5] },
          { name: '节假日 / 加班车', values: [3, 8, 9] },
        ],
      },
    },
  ),
  scenario(
    'telemetry',
    {
      title: '页面加载耗时',
      mark: 'line',
      unit: 'ms',
      labels: ['08:00', '08:15', '08:30', '08:45', '09:00', '09:15', '09:30'],
      series: [
        { name: 'Web / iOS 18.1 · P95', values: [92, 75, 87, 98, 83, 76, 99] },
        { name: 'Web / iOS 18.1.1 · P50', values: [42, 36, 31, 40, 38, 32, 43] },
        { name: 'Web / iOS 18.1.1 · P95', values: [80, 73, 68, 85, 79, 72, 90] },
        { name: 'Web / iOS 18.1 · P50', values: [53, 51, 47, 54, 49, 52, 57] },
      ],
    },
    ['08:15', '08:30', '08:45', '09:00', '09:15'],
    {
      question: '把选区内两个版本的 P95 另画成折线图，先列 18.1.1 再列 18.1。保留原来的时间顺序、图例全称和单位。',
      transform: { scope: 'selection', series: ['Web / iOS 18.1.1 · P95', 'Web / iOS 18.1 · P95'] },
      expected: {
        title: '两个版本的加载耗时对比',
        mark: 'line',
        unit: 'ms',
        labels: ['08:15', '08:30', '08:45', '09:00', '09:15'],
        series: [
          { name: 'Web / iOS 18.1.1 · P95', values: [73, 68, 85, 79, 72] },
          { name: 'Web / iOS 18.1 · P95', values: [75, 87, 98, 83, 76] },
        ],
      },
    },
  ),
  scenario(
    'dorms',
    {
      title: '宿舍维修工单',
      mark: 'bar',
      unit: '单',
      labels: ['1号楼东', '11号楼东', '1号楼西', '11号楼西', '10号楼东', '10号楼西'],
      series: [
        { name: '报修（当日新增）', values: [5, 4, 6, 8, 2, 7] },
        { name: '完工（当日新增）', values: [2, 3, 4, 1, 2, 5] },
        { name: '完工（往日积压）', values: [7, 2, 1, 3, 5, 6] },
      ],
    },
    [],
    {
      question: '每栋楼的东西两边合计，只看往日积压的完工单。按“1号楼”“10号楼”“11号楼”分组并依次画成柱状图，图例和单位沿用原文。',
      transform: {
        scope: 'visible',
        series: ['完工（往日积压）'],
        groups: [
          { name: '1号楼', labels: ['1号楼东', '1号楼西'] },
          { name: '10号楼', labels: ['10号楼东', '10号楼西'] },
          { name: '11号楼', labels: ['11号楼东', '11号楼西'] },
        ],
        aggregate: 'sum',
      },
      expected: { title: '各楼积压工单完工量', mark: 'bar', unit: '单', labels: ['1号楼', '10号楼', '11号楼'], series: [{ name: '完工（往日积压）', values: [8, 11, 5] }] },
    },
  ),
  scenario(
    'bays',
    {
      title: '冷库各测点温度',
      mark: 'bar',
      unit: '℃',
      labels: ['库 A-01 / 上', '库 A-01 / 下', '库 A-10 / 上', '库 A-10 / 下', '库 B-01 / 上', '库 B-01 / 下', '库 B-10 / 上', '库 B-10 / 下'],
      series: [
        { name: '开门前 5 min', values: [6, 2, 4, 3, 5, 1, 4, 2] },
        { name: '关门后 5 min', values: [8, 5, 7, 4, 6, 3, 9, 5] },
      ],
    },
    ['库 A-10 / 上', '库 A-10 / 下', '库 B-01 / 上', '库 B-01 / 下'],
    {
      question: '只汇总选区内的测点。上层两点叫“上层”，下层两点叫“下层”，按这个顺序画柱状图。两个时段分别求各层平均温度，图例、系列顺序和单位照旧。',
      transform: {
        scope: 'selection',
        groups: [
          { name: '上层', labels: ['库 A-10 / 上', '库 B-01 / 上'] },
          { name: '下层', labels: ['库 A-10 / 下', '库 B-01 / 下'] },
        ],
        aggregate: 'mean',
      },
      expected: {
        title: '分层平均温度',
        mark: 'bar',
        unit: '℃',
        labels: ['上层', '下层'],
        series: [
          { name: '开门前 5 min', values: [4.5, 2] },
          { name: '关门后 5 min', values: [6.5, 3.5] },
        ],
      },
    },
  ),
  scenario(
    'press',
    {
      title: '各书店到货',
      mark: 'bar',
      unit: '册',
      labels: ['新街', '江湾', '渡口', '河西', '西桥', '书院'],
      series: [
        { name: '《髹饰录》校注本（精装）', values: [5, 9, 6, 8, 2, 7] },
        { name: '《髹饰录》校注本（平装）', values: [6, 4, 7, 5, 8, 3] },
        { name: '《髹饰录》影印本（精装）', values: [8, 6, 1, 7, 9, 5] },
      ],
    },
    [],
    {
      question: '校注本精装到货超过 5 册的店，按影印本精装到货从多到少另画柱状图。只保留这两个精装版，图例全称、顺序和单位照旧。',
      transform: { scope: 'visible', series: ['《髹饰录》校注本（精装）', '《髹饰录》影印本（精装）'], filter: { series: '《髹饰录》校注本（精装）', op: 'gt', value: 5 }, sort: { series: '《髹饰录》影印本（精装）', order: 'desc' } },
      expected: {
        title: '两种精装版到货量',
        mark: 'bar',
        unit: '册',
        labels: ['河西', '江湾', '书院', '渡口'],
        series: [
          { name: '《髹饰录》校注本（精装）', values: [8, 9, 7, 6] },
          { name: '《髹饰录》影印本（精装）', values: [7, 6, 5, 1] },
        ],
      },
    },
  ),
  scenario(
    'tenders',
    {
      title: '各标段的投标报价',
      mark: 'bar',
      unit: '万元',
      labels: ['Ⅱ期-01包', 'Ⅱ期-02包', 'Ⅱ期-03包', 'Ⅲ期-01包', 'Ⅲ期-02包', 'Ⅲ期-03包'],
      series: [
        { name: '北辰工程（华东）有限公司', values: [45, 56, 37, 42, 51, 48] },
        { name: '北宸工程（华东）有限公司', values: [46, 59, 36, 49, 52, 47] },
        { name: '北宸工程（华南）有限公司', values: [43, 54, 39, 44, 50, 49] },
      ],
    },
    [],
    {
      question: '把两期的 01 包和 03 包拿出来，只画北宸华东的报价，金额从低到高排。用柱状图，标段写法、公司全称和单位都按原图。',
      transform: { scope: 'visible', labels: ['Ⅱ期-01包', 'Ⅱ期-03包', 'Ⅲ期-01包', 'Ⅲ期-03包'], series: ['北宸工程（华东）有限公司'], sort: { series: '北宸工程（华东）有限公司', order: 'asc' } },
      expected: { title: '四个标段的报价', mark: 'bar', unit: '万元', labels: ['Ⅱ期-03包', 'Ⅱ期-01包', 'Ⅲ期-03包', 'Ⅲ期-01包'], series: [{ name: '北宸工程（华东）有限公司', values: [36, 46, 47, 49] }] },
    },
  ),
  scenario(
    'tickets',
    {
      title: '剧场售票',
      mark: 'bar',
      unit: '张',
      labels: ['周五 19:30 / A厅', '周五 19:30 / B厅', '周六 14:30 / A厅', '周六 14:30 / B厅', '周六 19:30 / A厅', '周六 19:30 / B厅', '周日 14:30 / A厅'],
      series: [
        { name: '窗口·全价票', values: [34, 12, 14, 11, 16, 18, 21] },
        { name: '线上·全价票', values: [45, 30, 21, 27, 38, 41, 47] },
        { name: '线上·半价票', values: [25, 24, 17, 23, 20, 21, 28] },
      ],
    },
    ['周五 19:30 / B厅', '周六 14:30 / A厅', '周六 14:30 / B厅', '周六 19:30 / A厅', '周六 19:30 / B厅'],
    {
      question: '选区里线上全价票卖得最多的四场，按线上全价票销量从高到低画柱状图。只看线上的半价票和全价票，半价票放前面。场次名、图例文字和单位保持原样。',
      transform: { scope: 'selection', series: ['线上·半价票', '线上·全价票'], sort: { series: '线上·全价票', order: 'desc' }, limit: 4 },
      expected: {
        title: '线上全价票销量前四场',
        mark: 'bar',
        unit: '张',
        labels: ['周六 19:30 / B厅', '周六 19:30 / A厅', '周五 19:30 / B厅', '周六 14:30 / B厅'],
        series: [
          { name: '线上·半价票', values: [21, 20, 24, 23] },
          { name: '线上·全价票', values: [41, 38, 30, 27] },
        ],
      },
    },
    {
      question: '从刚画的四场里挑出 B 厅的晚场，按刚才的顺序再画柱状图。这次只留线上半价票，名称和单位不变。',
      transform: { scope: 'visible', labels: ['周六 19:30 / B厅', '周五 19:30 / B厅'], series: ['线上·半价票'] },
      expected: { title: 'B 厅晚场线上半价票', mark: 'bar', unit: '张', labels: ['周六 19:30 / B厅', '周五 19:30 / B厅'], series: [{ name: '线上·半价票', values: [21, 24] }] },
    },
  ),
  scenario(
    'parcels',
    {
      title: '快递柜收寄',
      mark: 'bar',
      unit: '件',
      labels: ['菁园北门', '青园南门', '菁苑北门', '菁园南门', '菁苑南门', '青园北门'],
      series: [
        { name: '当日揽收（散件）', values: [8, 4, 3, 2, 5, 9] },
        { name: '当日揽收（退件）', values: [3, 1, 5, 2, 4, 6] },
      ],
    },
    [],
    {
      question: '每个小区把南北两门的揽收量加起来，散件和退件分别统计。按“青园”“菁园”“菁苑”的顺序另画柱状图。系列顺序、图例和单位照旧。',
      transform: {
        scope: 'visible',
        groups: [
          { name: '青园', labels: ['青园南门', '青园北门'] },
          { name: '菁园', labels: ['菁园北门', '菁园南门'] },
          { name: '菁苑', labels: ['菁苑北门', '菁苑南门'] },
        ],
        aggregate: 'sum',
      },
      expected: {
        title: '各小区当日揽收量',
        mark: 'bar',
        unit: '件',
        labels: ['青园', '菁园', '菁苑'],
        series: [
          { name: '当日揽收（散件）', values: [13, 10, 8] },
          { name: '当日揽收（退件）', values: [7, 5, 9] },
        ],
      },
    },
    {
      question: '刚才的汇总图里只挑菁园和菁苑，按退件从多到少再画一张柱状图。两个系列都要，系列顺序、名称和单位不变。',
      transform: { scope: 'visible', labels: ['菁园', '菁苑'], sort: { series: '当日揽收（退件）', order: 'desc' } },
      expected: {
        title: '菁园与菁苑的当日揽收量',
        mark: 'bar',
        unit: '件',
        labels: ['菁苑', '菁园'],
        series: [
          { name: '当日揽收（散件）', values: [8, 10] },
          { name: '当日揽收（退件）', values: [9, 5] },
        ],
      },
    },
  ),
];
