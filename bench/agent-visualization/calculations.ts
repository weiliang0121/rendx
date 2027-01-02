import type { Challenge, TextTurn } from './challenges.ts';
import type { ChartData } from '../../playground/agent/src/protocol.ts';

interface Reading {
  id: string;
  chart: ChartData;
  selection?: string[];
  question: string;
  calculation: NonNullable<TextTurn['calculation']>;
  expected: number | string[];
}

// 预先写定答案，判分不调用宿主计算，也不依赖模型是否使用工具。
function read({ id, chart, selection = [], question, calculation, expected }: Reading): Challenge {
  const reply = Array.isArray(expected) ? expected.join('、') : String(expected);
  const turn: TextTurn = {
    tool: 'text',
    intent: 'read',
    question,
    calculation,
    reply,
    check(text) {
      const value = text.normalize('NFKC').trim().replace(/−/g, '-');
      if (Array.isArray(expected)) return value.replace(/\s*、\s*/g, '、') === reply ? null : 'order';
      const number = calculation.operation === 'share' ? value.replace(/\s*%$/, '') : value;
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(number)) return 'answer-format';
      // 按十进制文本比较，避免舍入后把末位有误的长小数当成真值。
      const decimal = number.includes('.') ? number.replace(/0+$/, '').replace(/\.$/, '') : number;
      return decimal.replace(/^\+/, '').replace(/^(-?)0+(?=\d)/, '$1') === reply ? null : 'answer-values';
    },
  };
  return { id: 'calc-' + id, initial: { source: 'custom', chart, selection }, turns: [turn] };
}

export const calculations: Challenge[] = [
  read({
    id: 'archive',
    chart: {
      title: '地方志数字化进度',
      unit: '页',
      mark: 'bar',
      labels: ['河渠', '山川', '沿革', '物产', '建置', '人物', '交通', '风俗', '艺文', '赋役', '学校', '古迹'],
      series: [
        { name: '已扫描', values: [302, 907, 69, 53, 481, 753, 410, 513, 239, 83, 251, 645] },
        { name: '已校对', values: [127, 843, 59, 0, 326, 714, 295, 468, 191, 68, 157, 532] },
      ],
    },
    selection: ['交通', '风俗', '艺文'],
    question: '这次算图上全部篇目，框外的也算进去。已校对的合计多少页？只回数字。',
    calculation: { operation: 'sum', scope: 'visible', series: '已校对', format: 'value' },
    expected: 3780,
  }),
  read({
    id: 'bikes',
    chart: {
      title: '各站车辆净增减',
      unit: '辆',
      mark: 'bar',
      labels: ['南堤', '灯塔', '旧港', '新桥', '花市', '学院', '剧场', '滨江', '西门'],
      series: [
        { name: '电助力车', values: [532, -149, 36, -82, 0, 47, -97, -175, 341] },
        { name: '普通车', values: [-46, 52, 37, 119, -5, 29, -30, 65, -160] },
      ],
    },
    selection: ['灯塔', '旧港', '新桥', '花市', '学院', '剧场'],
    question: '我选的这些站，电助力车净增减加起来是多少？减少记负数，只给一个数。',
    calculation: { operation: 'sum', scope: 'selection', series: '电助力车', format: 'value' },
    expected: -245,
  }),
  read({
    id: 'pasture',
    chart: {
      title: '试验地牧草收获量',
      unit: '千克',
      mark: 'bar',
      labels: ['小丘', '林下', '坡顶', '滩地', '沟边', '溪北', '西湾', '沙洲', '台地', '坡脚'],
      series: [
        { name: '鲜草', values: [317.93, 62.51, 106.48, 10.7, 201.33, 75.24, 9.71, 289.71, 194.67, 412.15] },
        { name: '干草', values: [112.75, 17.85, 24.35, 0, 31.68, 9.54, 6.29, 58.73, 36.22, 95.07] },
      ],
    },
    selection: ['林下', '坡顶', '滩地', '沟边', '溪北', '西湾', '沙洲', '台地'],
    question: '框起来的这几块地一共收了多少千克干草？只要数字，不要四舍五入。',
    calculation: { operation: 'sum', scope: 'selection', series: '干草', format: 'value' },
    expected: 184.66,
  }),
  read({
    id: 'tide',
    chart: {
      title: '实测潮位相对预报的偏差',
      unit: '厘米',
      mark: 'line',
      labels: ['初涨', '半潮', '满潮', '转落', '急落', '低潮', '复涨'],
      series: [
        { name: '北标', values: [2.73, 0, -6.18, 4.83, 7.96, -4.07, 0.28] },
        { name: '外港', values: [-15.91, 8, 2.1, -11.8, 5.72, 1.3, -0.93] },
        { name: '南标', values: [-5.67, -8.72, 3.97, 9.05, -1.26, 4.96, 0] },
      ],
    },
    selection: ['转落', '急落', '低潮'],
    question: '按整张图逐个潮段比，北标与南标在同一潮段的偏差最多相差多少厘米？只报差距的绝对值，写数字就行。',
    calculation: { operation: 'maxGap', scope: 'visible', series: '北标', other: '南标', format: 'value' },
    expected: 10.15,
  }),
  read({
    id: 'parcels',
    chart: {
      title: '各批包裹清点记录',
      unit: '件',
      mark: 'bar',
      labels: ['辛批', '甲批', '辰批', '丁批', '戊批', '庚批', '乙批', '丙批'],
      series: [
        { name: '装车单', values: [4605, 1369, 5412, 3410, 3035, 928, 3001, 1819] },
        { name: '人工复点', values: [3545, 1483, 5788, 3261, 2715, 861, 2390, 2146] },
        { name: '扫码计数', values: [2581, 1216, 5479, 3724, 2890, 915, 2018, 1689] },
      ],
    },
    selection: ['甲批', '辰批', '丁批', '戊批', '庚批', '乙批'],
    question: '只核对我框选的批次。每批把扫码计数和人工复点对一下，不管哪边多，差得最多的一批差几件？只回数字。',
    calculation: { operation: 'maxGap', scope: 'selection', series: '扫码计数', other: '人工复点', format: 'value' },
    expected: 463,
  }),
  read({
    id: 'settlement',
    chart: {
      title: '桥墩相对初测的竖向位移',
      unit: '毫米',
      mark: 'bar',
      labels: ['河心', '东滩', '西岸', '东岸', '西滩', '主槽'],
      series: [
        { name: '春测', values: [-2.25, -6.75, -1.75, -6.875, -3.125, -9.5] },
        { name: '秋测', values: [-8.5, -0.625, -8.125, -10.375, -2.25, -4.75] },
      ],
    },
    question: '每个桥墩各算一次春测和秋测的绝对差。所有桥墩里最大的那个绝对差是多少？只给数字。',
    calculation: { operation: 'maxGap', scope: 'visible', series: '春测', other: '秋测', format: 'value' },
    expected: 6.375,
  }),
  read({
    id: 'bakery',
    chart: {
      title: '不同口味面包的净重偏差',
      unit: '克',
      mark: 'bar',
      labels: ['芝麻', '抹茶', '原味', '核桃', '海盐', '可可'],
      series: [
        { name: '早炉', values: [0, 2.74, -6.53, -8.14, 3.86, -9.25] },
        { name: '晚炉', values: [4.71, -3.89, 0, 5.12, -6.84, 8.23] },
      ],
    },
    selection: ['芝麻', '抹茶', '原味'],
    question: '看全图的晚炉数据，抹茶的净重偏差减去核桃的，结果是多少？只回数字，负号要保留。',
    calculation: { operation: 'difference', scope: 'visible', series: '晚炉', from: '核桃', to: '抹茶', format: 'value' },
    expected: -9.01,
  }),
  read({
    id: 'lockers',
    chart: {
      title: '各寄存点包裹流转',
      unit: '件',
      mark: 'bar',
      labels: ['新街', '水巷', '博览园', '九曲', '老城', '客运站', '西苑'],
      series: [
        { name: '寄存', values: [2834, 7239, 1452, 5678, 4873, 9415, 5526] },
        { name: '领取', values: [2787, 6974, 1407, 5869, 4807, 9313, 5328] },
      ],
    },
    selection: ['水巷', '博览园', '九曲', '老城', '客运站'],
    question: '在选区内，以水巷作基准，老城的寄存件数多出多少？少了就用负数，只要一个数字。',
    calculation: { operation: 'difference', scope: 'selection', series: '寄存', from: '水巷', to: '老城', format: 'value' },
    expected: -2366,
  }),
  read({
    id: 'tunnel',
    chart: {
      title: '隧道断面高程',
      unit: '米',
      mark: 'line',
      labels: ['始发井', '联络道', '泵房', '风井', '接收井'],
      series: [
        { name: '设计值', values: [-6.82, -9.71, -13.05, -18.21, -17.91] },
        { name: '初测值', values: [-7.02, -9.6, -13.23, -18, -17.47] },
        { name: '复测值', values: [-6.75, -9.68, -13.19, -18.13, -17.62] },
      ],
    },
    question: '查图上的复测值，从接收井往始发井走，高程净变化多少米？升为正、降为负，只答数字。',
    calculation: { operation: 'difference', scope: 'visible', series: '复测值', from: '接收井', to: '始发井', format: 'value' },
    expected: 10.87,
  }),
  read({
    id: 'bookshops',
    chart: {
      title: '读书会到场情况',
      unit: '人',
      mark: 'bar',
      labels: ['纸桥', '墨岛', '页间', '白塔', '山房', '青松', '风铃', '石径'],
      series: [
        { name: '报名', values: [58, 38, 60, 93, 46, 51, 73, 98] },
        { name: '到场', values: [42, 0, 59, 42, 18, 37, 59, 71] },
      ],
    },
    selection: ['页间', '白塔', '山房'],
    question: '按到场人数从多到少，把图里全部书店列出来。同人数沿用图上从左到右的顺序。只回店名，用顿号“、”隔开。',
    calculation: { operation: 'rank', scope: 'visible', series: '到场', order: 'desc', format: 'labels' },
    expected: ['石径', '页间', '风铃', '纸桥', '白塔', '青松', '山房', '墨岛'],
  }),
  read({
    id: 'orienteering',
    chart: {
      title: '定向赛用时',
      unit: '分钟',
      mark: 'bar',
      labels: ['流云', '远帆', '雪线', '海燕', '追风', '潮声', '星火', '青岩'],
      series: [
        { name: '决赛', values: [93, 101.5, 99.25, 101.5, 103, 98.65, 99.25, 116] },
        { name: '预赛', values: [113, 99, 103, 102.5, 97.7, 104, 98, 111] },
      ],
    },
    selection: ['远帆', '雪线', '海燕', '追风', '潮声', '星火'],
    question: '只给选中的队排个序，决赛用时最短的排最前，同样用时按图中原顺序。所有入选队名用“、”连接，别写其他内容。',
    calculation: { operation: 'rank', scope: 'selection', series: '决赛', order: 'asc', format: 'labels' },
    expected: ['潮声', '雪线', '星火', '远帆', '海燕', '追风'],
  }),
  read({
    id: 'blossom',
    chart: {
      title: '开花日期相对常年的偏移',
      unit: '天',
      mark: 'bar',
      labels: ['山桃', '紫荆', '连翘', '樱花', '玉兰', '海棠', '梨花', '丁香', '迎春'],
      series: [
        { name: '南园', values: [-1, 5, -2, 3, 4, 3, -7, 1, 5] },
        { name: '北园', values: [-7, 0, -4, 2, 0, -1, 2, -3, 8] },
      ],
    },
    selection: ['紫荆', '连翘', '樱花', '玉兰', '海棠', '梨花', '丁香'],
    question: '框选范围里，按北园的偏移值从大到小列出全部花名。相同数值按原图顺序排。只要花名，之间用“、”。',
    calculation: { operation: 'rank', scope: 'selection', series: '北园', order: 'desc', format: 'labels' },
    expected: ['樱花', '梨花', '紫荆', '玉兰', '海棠', '丁香', '连翘'],
  }),
  read({
    id: 'inns',
    chart: {
      title: '各民宿本月间夜数',
      unit: '间夜',
      mark: 'bar',
      labels: ['北岭', '木屋', '溪畔', '望月', '浮舟', '云台', '石舍', '竹院'],
      series: [
        { name: '散客', values: [41, 58, 32, 97, 73, 61, 19, 50] },
        { name: '团客', values: [14, 21, 54, 9, 31, 0, 22, 9] },
      ],
    },
    selection: ['木屋', '溪畔', '望月'],
    question: '把图上所有民宿都算上，溪畔的团客间夜数占团客总间夜数的百分之几？只写百分数的数字部分。',
    calculation: { operation: 'share', scope: 'visible', series: '团客', label: '溪畔', format: 'value' },
    expected: 33.75,
  }),
  read({
    id: 'tea',
    chart: {
      title: '茶园交售量',
      unit: '千克',
      mark: 'bar',
      labels: ['松坞', '泉边', '双峰', '南岗', '石门', '长坡', '岭上', '半山'],
      series: [
        { name: '白茶', values: [21.6, 4.6, 0, 6.25, 11.7, 5.05, 8.4, 12.38] },
        { name: '绿茶', values: [10.3, 2.35, 9.1, 7.95, 6.8, 4.1, 3.3, 2.13] },
      ],
    },
    selection: ['泉边', '双峰', '南岗', '石门', '长坡', '岭上'],
    question: '只看框出的茶园。石门交的白茶占这几家白茶合计的百分之多少？按百分数报，只回数字。',
    calculation: { operation: 'share', scope: 'selection', series: '白茶', label: '石门', format: 'value' },
    expected: 32.5,
  }),
  read({
    id: 'darkroom',
    chart: {
      title: '各专题底片冲印记录',
      unit: '张',
      mark: 'bar',
      labels: ['林间', '晚渡', '早市', '巷口', '雪原', '留影', '街灯', '光斑'],
      series: [
        { name: '初印', values: [162, 98, 201, 131, 74, 93, 255, 193] },
        { name: '加印', values: [84, 35, 79, 117, 28, 67, 130, 85] },
        { name: '返工', values: [6, 0, 8, 2, 4, 1, 9, 7] },
      ],
    },
    question: '以全图加印张数之和为分母，巷口的加印占比是多少？换成百分数，只给数字。',
    calculation: { operation: 'share', scope: 'visible', series: '加印', label: '巷口', format: 'value' },
    expected: 18.72,
  }),
];
