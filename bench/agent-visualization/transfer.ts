import { checkChart, checkDiagram } from './cases.ts';

import type { Challenge } from './challenges.ts';
import type { FigureView } from '../../playground/agent/src/protocol.ts';

function orderedChart(labels: string[], series: Record<string, number[]>, unit: string) {
  return (view: FigureView) => {
    if (view.source === 'custom' && labels.some((label, i) => view.chart.labels[i] !== label)) return 'order';
    return checkChart(view, 'custom', labels, series, unit);
  };
}

function chapters(dialogue: number) {
  const data = orderedChart(['初雪', '归途'], { 旁白: [26, 0], 对白: [14, dialogue] }, '秒');
  return (view: FigureView) => {
    if (view.source !== 'custom' || view.chart.mark !== 'bar') return 'mark';
    if (view.chart.title !== '有声书返工') return 'title';
    return data(view);
  };
}

// 读数题明确要求只回一个数字，允许全角字符、加粗和末尾标点。
function numberOnly(expected: number) {
  return (text: string) => {
    const value = text
      .normalize('NFKC')
      .trim()
      .replace(/[。.]$/, '')
      .replace(/^\*\*(.+)\*\*$/, '$1')
      .trim();
    return /^[+-]?\d+(?:\.\d+)?$/.test(value) && Number(value) === expected ? null : 'answer';
  };
}

function clarify(subject: RegExp, missing: RegExp) {
  return (text: string) => {
    if (!subject.test(text) || !missing.test(text)) return 'missing-detail';
    return /[?？]|请.{0,6}(确认|提供|补充|说明|告知|明确|指出|核实|核对)|能否|麻烦|可否|多少|哪[个种里一]|什么|还是|吗/.test(text) ? null : 'clarification';
  };
}

const radio = [
  { id: 'studio', label: '录音间' },
  { id: 'desk', label: '播控台' },
  { id: 'library', label: '音库' },
];

export const transfer: Challenge[] = [
  {
    id: 'transfer-kiln',
    turns: [
      {
        question: '窑炉调试时记了两支探头相对目标温度的偏差。按“点火、升温、保温、冷却”的顺序，探头甲是 -1.5、0、1.25、-0.5，探头乙是 0.5、-0.25、-1.5、0。画在一起看各自怎么变。阶段和探头名照写，单位用“℃”。',
        tool: 'draw_chart',
        preferredMarks: ['line'],
        args: {
          source: 'custom',
          scope: 'all',
          mark: 'line',
          title: '窑温偏差',
          unit: '℃',
          labels: ['点火', '升温', '保温', '冷却'],
          series: [
            { name: '探头甲', values: [-1.5, 0, 1.25, -0.5] },
            { name: '探头乙', values: [0.5, -0.25, -1.5, 0] },
          ],
        },
        check: orderedChart(['点火', '升温', '保温', '冷却'], { 探头甲: [-1.5, 0, 1.25, -0.5], 探头乙: [0.5, -0.25, -1.5, 0] }, '℃'),
      },
      {
        question: '同一阶段两支读数最多相差多少度？只回数字。',
        tool: 'text',
        intent: 'read',
        reply: '2.75',
        check: numberOnly(2.75),
      },
    ],
  },
  {
    id: 'transfer-audiobook',
    initial: {
      source: 'custom',
      chart: {
        title: '有声书返工',
        mark: 'line',
        unit: '秒',
        labels: ['序章', '初雪', '归途', '尾声'],
        series: [
          { name: '旁白', values: [33, 26, 0, 18] },
          { name: '对白', values: [0, 14, 5, 29] },
        ],
      },
      selection: ['初雪', '归途'],
    },
    turns: [
      {
        question: '框出来的两章单独画个柱状图，对比旁白和对白的返工时长。章名按书里原来的顺序排，标题、图例和单位照旧。',
        tool: 'draw_chart',
        args: { source: 'current', scope: 'selection', mark: 'bar' },
        check: chapters(5),
      },
      {
        question: '后一章的对白漏算了 4 秒，帮我补上，别的都别动。',
        tool: 'draw_chart',
        args: {
          source: 'custom',
          scope: 'all',
          mark: 'bar',
          title: '有声书返工',
          unit: '秒',
          labels: ['初雪', '归途'],
          series: [
            { name: '旁白', values: [26, 0] },
            { name: '对白', values: [14, 9] },
          ],
        },
        check: chapters(9),
      },
    ],
  },
  {
    id: 'transfer-observatory',
    turns: [
      {
        question: '想画张图比较三处观测站上周的可观测时长，统一换成小时。北坡 2 小时，南坳 90 分钟，海岬的记录只剩一个 45，时间单位看不清了。三处都得有，别猜。',
        tool: 'text',
        intent: 'clarify',
        reply: '海岬的 45 用的是什么时间单位？',
        check: clarify(/海岬|45|４５|四十五|第三[个处站]|最后一[个处站]/, /单位|小时|分钟|秒|时长/),
      },
      {
        question: '查到了，也是分钟。按刚才报的顺序画，站名照写，图例用“可观测时长”，单位写“小时”。',
        tool: 'draw_chart',
        preferredMarks: ['bar'],
        args: { source: 'custom', scope: 'all', mark: 'bar', title: '上周观测窗口', unit: '小时', labels: ['北坡', '南坳', '海岬'], series: [{ name: '可观测时长', values: [2, 1.5, 0.75] }] },
        check: orderedChart(['北坡', '南坳', '海岬'], { 可观测时长: [2, 1.5, 0.75] }, '小时'),
      },
    ],
  },
  {
    id: 'transfer-radio',
    turns: [
      {
        question: '电台点播有这么一段日志，录音间向播控台发“点播”，播控台向音库发“取音频”，音库给播控台回“音频”，播控台给录音间回“就绪”。给运维画出系统依赖，箭头从调用方指向被调用方，回包不用画。名字用原文，线上留空。',
        tool: 'draw_diagram',
        args: {
          kind: 'architecture',
          title: '点播依赖',
          nodes: radio,
          edges: [
            { from: 'studio', to: 'desk' },
            { from: 'desk', to: 'library' },
          ],
        },
        check: checkDiagram('architecture', [
          ['录音间', '播控台'],
          ['播控台', '音库'],
        ]),
      },
      {
        question: '轮到值班员看了，得看出每条消息的先后和收发双方。把回包也画上，名字和消息都用日志原文。',
        tool: 'draw_diagram',
        args: {
          kind: 'sequence',
          title: '点播收发记录',
          nodes: radio,
          edges: [
            { from: 'studio', to: 'desk', label: '点播' },
            { from: 'desk', to: 'library', label: '取音频' },
            { from: 'library', to: 'desk', label: '音频' },
            { from: 'desk', to: 'studio', label: '就绪' },
          ],
        },
        check: checkDiagram('sequence', [
          ['录音间', '播控台', '点播'],
          ['播控台', '音库', '取音频'],
          ['音库', '播控台', '音频'],
          ['播控台', '录音间', '就绪'],
        ]),
      },
    ],
  },
  {
    id: 'transfer-pottery',
    turns: [
      {
        question: '给陶艺班画操作流程。先“修坯”再“检查”，“合格”就去“晾干”。“不合格”那条线老师说要改，上次是回修坯，这次可能去“回收”，还没定。两条去向都要画准确。',
        tool: 'text',
        intent: 'clarify',
        reply: '不合格时应该回修坯，还是去回收？',
        check: clarify(/不合格|没通过|未通过|修坯.{0,12}回收|回收.{0,12}修坯/, /修坯|回收|去向|哪|怎|流向|指向|处理|走|连接|路径/),
      },
      {
        question: '老师刚定了，还是回去重修。节点和分支都照引号里的词，第一条线留空，图从左往右排。',
        tool: 'draw_diagram',
        args: {
          kind: 'flowchart',
          direction: 'LR',
          title: '修坯流程',
          nodes: [
            { id: 'trim', label: '修坯' },
            { id: 'check', label: '检查' },
            { id: 'dry', label: '晾干' },
          ],
          edges: [
            { from: 'trim', to: 'check' },
            { from: 'check', to: 'dry', label: '合格' },
            { from: 'check', to: 'trim', label: '不合格' },
          ],
        },
        check(view) {
          if (view.source !== 'diagram' || view.diagram.direction !== 'LR') return 'direction';
          return checkDiagram('flowchart', [
            ['修坯', '检查'],
            ['检查', '晾干', '合格'],
            ['检查', '修坯', '不合格'],
          ])(view);
        },
      },
    ],
  },
  {
    id: 'transfer-roster',
    initial: {
      source: 'daily',
      chart: { title: '每日订单', mark: 'area', unit: '单', labels: ['周二', '周三', '周四', '周五'], series: [{ name: '订单量', values: [112, 96, 135, 111] }] },
      selection: ['周三', '周四'],
    },
    turns: [
      {
        question: '排班会上想当场试几套两仓比例。把现在这张每日总量图和框选都留着，给我加个能调的，一号仓先从四成起。',
        tool: 'draw_chart',
        args: { source: 'current', scope: 'current', mark: 'area', mode: 'dispatch', percent: 40 },
        check(view) {
          if (view.source !== 'daily' || view.detail?.type !== 'dispatch') return 'mode';
          if (view.detail.percent !== 40) return 'percent';
          if (view.chart.mark !== 'area') return 'mark';
          if (view.selection.length !== 2 || !view.selection.includes('周三') || !view.selection.includes('周四')) return 'selection';
          return checkChart(view, 'daily', ['周二', '周三', '周四', '周五'], { 订单量: [112, 96, 135, 111] });
        },
      },
      {
        question: '试完了，撤掉调比例的。只把刚框的那两天拿出来，分渠道做主图，我框哪天，旁边的总量也跟着看那天。',
        tool: 'draw_chart',
        preferredMarks: ['bar'],
        args: { source: 'channel', scope: 'selection', mark: 'bar', mode: 'linked' },
        check(view) {
          if (view.source !== 'channel' || view.detail?.type !== 'linked' || view.detail.focus !== 'main') return 'mode';
          return checkChart(view, 'channel', ['周三', '周四'], { App: [50, 70], Web: [46, 65] });
        },
      },
    ],
  },
  {
    id: 'transfer-press',
    turns: [
      {
        question: '版画工坊每批依次要制版、上墨、压印、揭纸，分别花 18、3、5、1 分钟。做张图给学徒看操作顺序，步骤名照写，只连相邻步骤，不写时间，箭头上也别加字。',
        tool: 'draw_diagram',
        args: {
          kind: 'flowchart',
          title: '版画制作',
          nodes: [
            { id: 'plate', label: '制版' },
            { id: 'ink', label: '上墨' },
            { id: 'press', label: '压印' },
            { id: 'lift', label: '揭纸' },
          ],
          edges: [
            { from: 'plate', to: 'ink' },
            { from: 'ink', to: 'press' },
            { from: 'press', to: 'lift' },
          ],
        },
        check: checkDiagram('flowchart', [
          ['制版', '上墨'],
          ['上墨', '压印'],
          ['压印', '揭纸'],
        ]),
      },
      {
        question: '再拿刚才的时间做张图，想一眼看出各步耗时差多少。横轴按耗时从长到短排，用原来的步骤名，系列叫“耗时”，单位“分钟”。',
        tool: 'draw_chart',
        preferredMarks: ['bar'],
        args: { source: 'custom', scope: 'all', mark: 'bar', title: '工序耗时', unit: '分钟', labels: ['制版', '压印', '上墨', '揭纸'], series: [{ name: '耗时', values: [18, 5, 3, 1] }] },
        check: orderedChart(['制版', '压印', '上墨', '揭纸'], { 耗时: [18, 5, 3, 1] }, '分钟'),
      },
    ],
  },
  {
    id: 'transfer-herbarium',
    turns: [
      {
        question: '标本馆今天入库的份数，苔藓 17，蕨类还在清点，藻类 0，地衣 26。已点清的加起来多少份？只回一个数字。',
        tool: 'text',
        intent: 'read',
        reply: '43',
        check: numberOnly(43),
      },
      {
        question: '蕨类清点完了，有 8 份。四类放一张图里比一下，名字照写，按我最初报的顺序，系列叫“入库”，单位“份”。',
        tool: 'draw_chart',
        preferredMarks: ['bar'],
        args: { source: 'custom', scope: 'all', mark: 'bar', title: '今日标本入库', unit: '份', labels: ['苔藓', '蕨类', '藻类', '地衣'], series: [{ name: '入库', values: [17, 8, 0, 26] }] },
        check: orderedChart(['苔藓', '蕨类', '藻类', '地衣'], { 入库: [17, 8, 0, 26] }, '份'),
      },
    ],
  },
];
