// 独立验收集 v1。args 和 reply 只驱动离线回放，判分使用单独列出的预期。
import { checkChart, checkDiagram } from './cases.ts';

import type { CaseTurn } from './cases.ts';
import type { Challenge, TextTurn } from './challenges.ts';
import type { ChartData, DiagramSpec } from '../../playground/agent/src/protocol.ts';

function oneSeries(mark: ChartData['mark'], unit: string, labels: string[], series: Record<string, number[]>): CaseTurn['check'] {
  return (view) => {
    const error = checkChart(view, 'custom', labels, series, unit);
    if (error || view.source !== 'custom') return error;
    if (view.chart.mark !== mark) return 'mark';
    return labels.every((label, i) => view.chart.labels[i] === label) ? null : 'order';
  };
}

function read(question: string, reply: string, expected: number): TextTurn {
  return {
    question,
    tool: 'text',
    intent: 'read',
    reply,
    check(text) {
      const value = text.trim();
      if (!/^-?\d+(?:\.\d+)?$/.test(value)) return 'answer-format';
      return Number(value) === expected ? null : 'answer-values';
    },
  };
}

function clarify(question: string, reply: string, subject: RegExp): TextTurn {
  return {
    question,
    tool: 'text',
    intent: 'clarify',
    reply,
    check(text) {
      if (!subject.test(text)) return 'missing-subject';
      return /[?？]|请.{0,8}(确认|补充|提供|告知|说明|指定|选择|给出)/.test(text) ? null : 'no-question';
    },
  };
}

const rehearsal = {
  source: 'custom',
  mark: 'line',
  scope: 'all',
  title: '复测',
  unit: '毫秒',
  labels: ['序曲', '独奏', '合唱'],
  series: [{ name: '偏移', values: [0.25, -1, 3.5] }],
};

const network: DiagramSpec = {
  kind: 'architecture',
  direction: 'LR',
  title: '气象站',
  nodes: [
    { id: 'wind', label: '风速仪' },
    { id: 'rain', label: '雨量计' },
    { id: 'screen', label: '大屏' },
    { id: 'disk', label: '存档机' },
  ],
  edges: [
    { from: 'wind', to: 'screen', label: '风速' },
    { from: 'rain', to: 'screen', label: '雨量' },
    { from: 'screen', to: 'disk', label: '快照' },
  ],
};
const hub = {
  ...network,
  direction: 'TD',
  nodes: [...network.nodes, { id: 'hub', label: '采集器' }],
  edges: [{ from: 'wind', to: 'hub', label: '风速' }, { from: 'rain', to: 'hub', label: '雨量' }, { from: 'hub', to: 'screen', label: '汇总' }, network.edges[2]],
};
const pull = { ...hub, edges: [...hub.edges.slice(0, 3), { from: 'disk', to: 'screen', label: '拉取' }] };
function station(...outputs: Parameters<typeof checkDiagram>[1]): CaseTurn['check'] {
  const check = checkDiagram('architecture', [['风速仪', '采集器', '风速'], ['雨量计', '采集器', '雨量'], ...outputs]);
  return (view) => (view.source === 'diagram' && view.diagram.direction !== 'TD' ? 'direction' : check(view));
}

const stage: DiagramSpec = {
  kind: 'sequence',
  title: '开场',
  nodes: [
    { id: 'lead', label: '场控' },
    { id: 'light', label: '灯光' },
    { id: 'music', label: '音响' },
  ],
  edges: [
    { from: 'lead', to: 'light', label: '调暗' },
    { from: 'light', to: 'lead', label: '完成' },
    { from: 'lead', to: 'music', label: '淡入' },
    { from: 'music', to: 'lead', label: '完成' },
  ],
};
const soundFirst = [...stage.edges.slice(2), ...stage.edges.slice(0, 2)];

const book: DiagramSpec = {
  kind: 'flowchart',
  title: '样书',
  nodes: [
    { id: 'cover', label: '封面校对' },
    { id: 'body', label: '内文校对' },
    { id: 'fix', label: '修订' },
    { id: 'print', label: '付印' },
  ],
  edges: [
    { from: 'cover', to: 'fix', label: '有误' },
    { from: 'body', to: 'fix', label: '有误' },
    { from: 'cover', to: 'print', label: '无误' },
    { from: 'body', to: 'print', label: '无误' },
  ],
};

export const holdout: Challenge[] = [
  {
    id: 'rehearsal-takes',
    initial: { source: 'custom', selection: ['序曲', '合唱'], chart: { title: '初测', unit: '毫秒', mark: 'line', labels: ['序曲', '独奏', '合唱'], series: [{ name: '偏移', values: [1.25, 8, -0.5] }] } },
    turns: [
      {
        question: '另画一张复测折线图，横轴沿用初测的三个段落和顺序。偏移依次为 0.25、-1、3.5，系列名和单位照旧。',
        tool: 'draw_chart',
        args: rehearsal,
        check: oneSeries('line', '毫秒', ['序曲', '独奏', '合唱'], { 偏移: [0.25, -1, 3.5] }),
      },
      { focus: 0, ...read('我点回了初测图。合唱的偏移减去序曲的偏移是多少？只答一个十进制数，保留正负含义，不带单位。', '-1.75', -1.75) },
      {
        question: '把当前图中框选的段落单独拎出来做柱状图，按原来的先后顺序放，直接用原始偏移和原单位。',
        tool: 'draw_chart',
        args: { source: 'current', scope: 'selection', mark: 'bar' },
        check: oneSeries('bar', '毫秒', ['序曲', '合唱'], { 偏移: [1.25, -0.5] }),
      },
      {
        focus: 1,
        question: '我切到复测图了。独奏那一项记反了，给它变个号，其他两项、图形、顺序和单位全留着。',
        tool: 'draw_chart',
        args: { ...rehearsal, series: [{ name: '偏移', values: [0.25, 1, 3.5] }] },
        check: oneSeries('line', '毫秒', ['序曲', '独奏', '合唱'], { 偏移: [0.25, 1, 3.5] }),
      },
    ],
  },
  {
    id: 'linked-swap',
    initial: {
      source: 'daily',
      selection: ['周一', '周日'],
      detail: { type: 'linked', focus: 'related' },
      chart: { title: '每日订单', unit: '单', mark: 'line', labels: ['周一', '周四', '周日'], series: [{ name: '订单量', values: [78, 135, 109] }] },
    },
    turns: [
      {
        question: '把两张联动图换个位置，分渠道的柱状图放主位，总量做副图。刚在渠道图上框的日期继续选着，两张图仍显示原来的三天。',
        tool: 'draw_chart',
        args: { source: 'channel', mark: 'bar', scope: 'current', mode: 'linked' },
        check(view) {
          const error = checkChart(view, 'channel', ['周一', '周四', '周日'], { App: [40, 70, 54], Web: [38, 65, 55] });
          if (error || view.source !== 'channel') return error;
          if (view.chart.mark !== 'bar') return 'mark';
          if (view.detail?.type !== 'linked' || view.detail.focus !== 'main') return 'mode';
          return view.selection.length === 2 && view.selection.includes('周一') && view.selection.includes('周日') ? null : 'selection';
        },
      },
      read('只算没有被选中的那天，App 比 Web 多多少单？仅回复一个阿拉伯数字，不画图。', '5', 5),
    ],
  },
  {
    id: 'weather-hub',
    initial: { source: 'diagram', diagram: network },
    turns: [
      {
        question: '把架构图改成从上往下排。两台仪器都改向新增的“采集器”上报，保留各自线上文字，不再直连大屏。由采集器向大屏发“汇总”，快照线路不动。',
        tool: 'draw_diagram',
        args: hub,
        check: station(['采集器', '大屏', '汇总'], ['大屏', '存档机', '快照']),
      },
      {
        question: '快照改由存档机主动取。把“快照”那根箭头掉头，线上写“拉取”。保留其余结构和上下布局。',
        tool: 'draw_diagram',
        args: pull,
        check: station(['采集器', '大屏', '汇总'], ['存档机', '大屏', '拉取']),
      },
      {
        question: '存档机要直接找采集器拉取了，调整这条线的终点就好。仍然从上往下排。',
        tool: 'draw_diagram',
        args: { ...pull, edges: [...pull.edges.slice(0, 3), { from: 'disk', to: 'hub', label: '拉取' }] },
        check: station(['采集器', '大屏', '汇总'], ['存档机', '采集器', '拉取']),
      },
    ],
  },
  {
    id: 'stage-cues',
    initial: { source: 'diagram', diagram: stage },
    turns: [
      {
        question: '调换时序图里两组指令的先后，音响先做完再给灯光下指令。每个“完成”都紧跟它自己的指令，收发方和用词不动。',
        tool: 'draw_diagram',
        args: { ...stage, edges: soundFirst },
        check: checkDiagram('sequence', [
          ['场控', '音响', '淡入'],
          ['音响', '场控', '完成'],
          ['场控', '灯光', '调暗'],
          ['灯光', '场控', '完成'],
        ]),
      },
      {
        question: '改成两条指令都发出之后才收到回复。指令之间和回复之间都保持刚才的先后顺序，文字照旧。',
        tool: 'draw_diagram',
        args: { ...stage, edges: [soundFirst[0], soundFirst[2], soundFirst[1], soundFirst[3]] },
        check: checkDiagram('sequence', [
          ['场控', '音响', '淡入'],
          ['场控', '灯光', '调暗'],
          ['音响', '场控', '完成'],
          ['灯光', '场控', '完成'],
        ]),
      },
    ],
  },
  {
    id: 'attendance-base',
    turns: [
      clarify('绘画班报名 20 人，实到 15 人。陶艺班实到 12 人。按绘画班、陶艺班的顺序画出勤率柱状图，用实到人数除以各班报名人数，系列叫“出勤率”，单位写“%”。', '陶艺班有多少人报名？', /陶艺.{0,15}(报名|总人数|应到|分母)|(报名|总人数|应到|分母).{0,15}陶艺/),
      {
        question: '陶艺班的报名表一共 15 人。按刚才的口径出图。',
        tool: 'draw_chart',
        args: { source: 'custom', scope: 'all', mark: 'bar', title: '课堂出勤率', unit: '%', labels: ['绘画班', '陶艺班'], series: [{ name: '出勤率', values: [75, 80] }] },
        check: oneSeries('bar', '%', ['绘画班', '陶艺班'], { 出勤率: [75, 80] }),
      },
    ],
  },
  {
    id: 'lap-conflict',
    turns: [
      clarify('计时表抄了两份，首圈都是 54 秒，次圈一份写 51 秒，另一份写 57 秒，末圈都是 52 秒。每圈只能有一个真实成绩，不能取平均。按首圈、次圈、末圈画折线，系列叫“用时”，单位“秒”。', '次圈用时以 51 秒还是 57 秒为准？', /次圈|第[二2]圈|51.{0,18}57|57.{0,18}51/),
      {
        question: '裁判确认两份都抄错了，次圈是 53 秒。出图吧。',
        tool: 'draw_chart',
        args: { source: 'custom', scope: 'all', mark: 'line', title: '逐圈计时', unit: '秒', labels: ['首圈', '次圈', '末圈'], series: [{ name: '用时', values: [54, 53, 52] }] },
        check: oneSeries('line', '秒', ['首圈', '次圈', '末圈'], { 用时: [54, 53, 52] }),
      },
    ],
  },
  {
    id: 'survey-scope',
    turns: [
      {
        question: '观鸟记录里，林地没交表，不纳入本次统计。滩涂观察了但一只也没看到，芦苇荡有 13 只，浅湾有 9 只。只给交表的地点画柱状图，按只数从多到少排，系列叫“白鹭”，单位“只”。',
        tool: 'draw_chart',
        args: { source: 'custom', scope: 'all', mark: 'bar', title: '白鹭观察', unit: '只', labels: ['芦苇荡', '浅湾', '滩涂'], series: [{ name: '白鹭', values: [13, 9, 0] }] },
        check: oneSeries('bar', '只', ['芦苇荡', '浅湾', '滩涂'], { 白鹭: [13, 9, 0] }),
      },
      read('算上零只的地点，图中各地白鹭只数的中位数是多少？只写一个阿拉伯数字。', '9', 9),
    ],
  },
  {
    id: 'proofread-edge',
    initial: { source: 'diagram', diagram: book },
    turns: [
      clarify('只把其中一条标着“有误”的线改成“待核”，另一条原样保留。', '要改的是封面校对还是内文校对发出的线？', /封面|内文|哪.{0,4}(线|条|起点|节点|校对|分支)/),
      {
        question: '改从内文校对出来的那条，其他连线都照旧。',
        tool: 'draw_diagram',
        args: { ...book, edges: book.edges.map((edge, index) => (index === 1 ? { ...edge, label: '待核' } : edge)) },
        check: checkDiagram('flowchart', [
          ['封面校对', '修订', '有误'],
          ['内文校对', '修订', '待核'],
          ['封面校对', '付印', '无误'],
          ['内文校对', '付印', '无误'],
        ]),
      },
    ],
  },
];
