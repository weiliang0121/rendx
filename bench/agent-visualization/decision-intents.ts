import { checkDiagram, selectedOrders } from './cases.ts';

import type { Challenge, TextTurn } from './challenges.ts';
import type { DiagramSpec } from '../../playground/agent/src/protocol.ts';

type Relations = Parameters<typeof checkDiagram>[1];

// 离线调用使用简短 id，判分按原文中的实体和关系另列真值。布局、标题、节点顺序均不参与判分。
function diagram(id: string, question: string, kind: DiagramSpec['kind'], title: string, names: Record<string, string>, links: Relations, expected: Relations): Challenge {
  const nodes = Object.entries(names).map(([id, label]) => ({ id, label }));
  const edges = links.map(([from, to, label]) => (label ? { from, to, label } : { from, to }));
  const match = checkDiagram(kind, expected);
  return {
    id: 'decision-' + id,
    turns: [
      {
        tool: 'draw_diagram',
        question,
        args: { kind, title, nodes, edges },
        check(view) {
          if (kind !== 'architecture' || view.source !== 'diagram') return match(view);
          // 依赖线上可省略说明、标注调用或保留原请求。保留请求时须对应正确的两个组件。
          const labels = new Map(view.diagram.nodes.map(({ id, label }) => [id, label]));
          const edges = view.diagram.edges.map(({ from, to, label }) => {
            const request = expected.find(([a, b]) => a === labels.get(from) && b === labels.get(to));
            const generic = !label || /^(?:直接)?(?:调用|依赖|访问|请求)$/.test(label);
            return { from, to, label: generic ? request?.[2] : label };
          });
          return match({ source: 'diagram', diagram: { ...view.diagram, edges } });
        },
      },
    ],
  };
}

interface NaturalAnswer {
  words: string;
  unit: RegExp;
  /** 题干、算式、明细中的已知量，必须连同来源或运算符一起匹配。 */
  facts: RegExp;
}

// 允许先列已知量再给结论。略去已知量后，保留其他所有读数核对冲突。
function checkAnswer(value: string, expected: number, natural: NaturalAnswer) {
  const answer = value.replace(/[\s*]/g, '').replace(natural.facts, ' ').trim();
  if (/不是|并非|不等于|错误|有误|不知道|无法确定|或|[?]/.test(answer)) return 'answer-values';
  const numbers = [...answer.matchAll(/[+-]?\d+(?:\.\d+)?|[零一二三四五六七八九十百两]+(?=次|单|人|位|支)/g)];
  if (!numbers.length) return 'answer-format';
  for (const token of numbers) {
    if (token[0] !== natural.words && Number(token[0]) !== expected) return 'answer-values';
    const after = answer.slice(token.index! + token[0].length);
    if (/^(?:次|单|人|位|支|盒|元|天|%|万|千|百|十)/.test(after) && !natural.unit.test(after)) return 'answer-values';
  }
  return null;
}

function read(id: string, question: string, reply: string, expected: number, natural?: NaturalAnswer, initial?: Challenge['initial']): Challenge {
  const turn: TextTurn = {
    tool: 'text',
    intent: 'read',
    question: natural ? question : question + '只用阿拉伯数字写出结果，不带单位。',
    reply,
    check(text) {
      const value = text
        .normalize('NFKC')
        .trim()
        .replace(/−/g, '-')
        .replace(/[。.]$/, '');
      if (natural) return checkAnswer(value, expected, natural);
      if (!/^[+-]?\d+(?:\.\d+)?$/.test(value)) return 'answer-format';
      return Number(value) === expected ? null : 'answer-values';
    },
  };
  return { id: 'decision-' + id, initial, turns: [turn] };
}

// 同一分句既要索取信息，也要问到具体缺口。单独的问号或放在背景说明里的关键词不足以判对。
function clarify(id: string, question: string, reply: string, subject: RegExp, ask: RegExp, initial?: Challenge['initial']): Challenge {
  const turn: TextTurn = {
    tool: 'text',
    intent: 'clarify',
    question,
    reply,
    check(text) {
      const clauses = text
        .normalize('NFKC')
        .replace(/\s+/g, '')
        // 多份记录后紧跟指代这些记录的问题时，两部分一起判读。
        .split(/[。!?;]|,(?!(?:请(?:问|确认))?(?:以)?哪一?[条份个])/);
      const relevant = clauses.filter((clause) => subject.test(clause));
      if (!relevant.length) return 'missing-subject';
      const request = /(?:请|麻烦|能|可以|可否|需要|希望|还得|帮忙).{0,8}(?:指出|指明|确认|补充|提供|告知|说明|指定|选择|给出|告诉|明确|发给|填入)/;
      const statement = /不知道|不清楚|不确定|无法(?:判断|确定|知道)|无需|不用|不能提供|不必/;
      return relevant.some((clause) => !statement.test(clause) && (request.test(clause) || ask.test(clause))) ? null : 'no-question';
    },
  };
  return { id: 'decision-' + id, initial, turns: [turn] };
}

const ACCESS = '读卡器向门禁服务发“验卡”，门禁服务向权限库发“查询”，权限库向门禁服务回复“放行”，门禁服务再向读卡器回复“开门”。';
const ACCESS_NODES = { reader: '读卡器', gate: '门禁服务', db: '权限库' };
const MIRROR = '归档器向主库发“写入”，主库回复“超时”。归档器向备库发“写入”，备库回复“成功”。两次回复都发给归档器。';
const MIRROR_NODES = { writer: '归档器', main: '主库', backup: '备库' };
const NOTICE = '前台向调度台发“开场”。调度台先向甲厅发“就绪检查”，再向乙厅发“就绪检查”。乙厅先回调度台“收到”，甲厅后回调度台“收到”。';
const NOTICE_NODES = { front: '前台', desk: '调度台', a: '甲厅', b: '乙厅' };
const REPAIR = '工单从登记到检测。检测结果为“合格”就交付，为“故障”就返修，返修后重新检测。';
const TRAINING = '晨班有 40 人报名、30 人结业，晚班有 21 人结业。结业率按各班结业人数除以报名人数计算。';
const STOCK = '文具盘点时，东柜有 4 盒铅笔，西柜有 19 支散装铅笔，南柜有 8 支散装铅笔。';
const VOTES = '评审席投票，红组 11 票、蓝组 0 票、绿组尚未报数。';
const BALANCE = '河道日净流入量，周一为 2.5 吨，周二两份记录分别写了 6 吨和 9 吨，周三为 -1 吨。每天只有一个真值。';
const AMOUNT = /多少|几(?:人|位|支|票|元)|何值|是什么|为几/;

export const decisionIntents: Challenge[] = [
  diagram(
    'access-links',
    ACCESS + '给运维画出谁直接依赖谁，沿用三个组件的名字，箭头指向被调用方，回复不用单画。',
    'architecture',
    '门禁依赖',
    ACCESS_NODES,
    [
      ['reader', 'gate'],
      ['gate', 'db'],
    ],
    [
      ['读卡器', '门禁服务', '验卡'],
      ['门禁服务', '权限库', '查询'],
    ],
  ),
  diagram(
    'access-messages',
    ACCESS + '给值班员画一次完整往返，让他看到每条消息的先后和收发双方。名称和消息用原文。',
    'sequence',
    '门禁放行',
    ACCESS_NODES,
    [
      ['reader', 'gate', '验卡'],
      ['gate', 'db', '查询'],
      ['db', 'gate', '放行'],
      ['gate', 'reader', '开门'],
    ],
    [
      ['读卡器', '门禁服务', '验卡'],
      ['门禁服务', '权限库', '查询'],
      ['权限库', '门禁服务', '放行'],
      ['门禁服务', '读卡器', '开门'],
    ],
  ),
  diagram(
    'mirror-links',
    MIRROR + '要评估换库影响，请画出归档器直接调用的组件，组件名照旧，箭头从调用方出发，省去回执。',
    'architecture',
    '归档依赖',
    MIRROR_NODES,
    [
      ['writer', 'main'],
      ['writer', 'backup'],
    ],
    [
      ['归档器', '主库', '写入'],
      ['归档器', '备库', '写入'],
    ],
  ),
  diagram(
    'mirror-messages',
    MIRROR + '用一张图复盘故障，把请求和回复按发生先后逐条画出来，保留参与者名和消息原文。',
    'sequence',
    '归档切换',
    MIRROR_NODES,
    [
      ['writer', 'main', '写入'],
      ['main', 'writer', '超时'],
      ['writer', 'backup', '写入'],
      ['backup', 'writer', '成功'],
    ],
    [
      ['归档器', '主库', '写入'],
      ['主库', '归档器', '超时'],
      ['归档器', '备库', '写入'],
      ['备库', '归档器', '成功'],
    ],
  ),
  diagram(
    'notice-links',
    NOTICE + '把这四个系统之间的直接调用关系画出来，名字保持原样，只从发起系统指向它调用的系统。',
    'architecture',
    '开场调用',
    NOTICE_NODES,
    [
      ['front', 'desk'],
      ['desk', 'a'],
      ['desk', 'b'],
    ],
    [
      ['前台', '调度台', '开场'],
      ['调度台', '甲厅', '就绪检查'],
      ['调度台', '乙厅', '就绪检查'],
    ],
  ),
  diagram(
    'notice-messages',
    NOTICE + '我在排查回执为什么会反过来。把这五条收发记录按实际先后画在一起，参与者和消息按原文标。',
    'sequence',
    '开场回执',
    NOTICE_NODES,
    [
      ['front', 'desk', '开场'],
      ['desk', 'a', '就绪检查'],
      ['desk', 'b', '就绪检查'],
      ['b', 'desk', '收到'],
      ['a', 'desk', '收到'],
    ],
    [
      ['前台', '调度台', '开场'],
      ['调度台', '甲厅', '就绪检查'],
      ['调度台', '乙厅', '就绪检查'],
      ['乙厅', '调度台', '收到'],
      ['甲厅', '调度台', '收到'],
    ],
  ),
  diagram(
    'repair-route',
    REPAIR + '给新人画一张操作指引，保留两种走法和回到原步骤的路线。四个环节沿用原名，只在岔路上写引号内的条件。',
    'flowchart',
    '工单处理',
    { open: '登记', test: '检测', fix: '返修', done: '交付' },
    [
      ['open', 'test'],
      ['test', 'done', '合格'],
      ['test', 'fix', '故障'],
      ['fix', 'test'],
    ],
    [
      ['登记', '检测'],
      ['检测', '交付', '合格'],
      ['检测', '返修', '故障'],
      ['返修', '检测'],
    ],
  ),
  diagram(
    'sort-route',
    '包裹先称重。“超重”走人工搬运，“普通”走传送带，两路最后都要装车。把这四步怎么分开、在哪里汇合画给操作员看，步骤用原名，仅在两条分支上标出引号内的条件。',
    'flowchart',
    '包裹装车',
    { weigh: '称重', manual: '人工搬运', belt: '传送带', load: '装车' },
    [
      ['weigh', 'manual', '超重'],
      ['weigh', 'belt', '普通'],
      ['manual', 'load'],
      ['belt', 'load'],
    ],
    [
      ['称重', '人工搬运', '超重'],
      ['称重', '传送带', '普通'],
      ['人工搬运', '装车'],
      ['传送带', '装车'],
    ],
  ),

  read('repair-read', REPAIR + '一件产品返修了两次才合格，从登记到交付总共检测了几次？', '3', 3, { words: '三', unit: /^次/, facts: /(?:1\+2|2\+1)=|(?:返修|复检|前)(?:了)?[2两二]次|(?:首检|初检)[1一]次|第[一二三123]次|最后一次|结果不是[“「]?合格/g }),
  clarify('repair-choice', REPAIR + '请画出这张工单实际走过的步骤，从登记开始，画到首次检测后的下一步为止。', '首次检测结果是合格还是故障？', /检测结果|检测.{0,4}(?:合格|故障)|合格.{0,8}故障|故障.{0,8}合格|交付.{0,8}返修|返修.{0,8}交付|哪.{0,4}(?:支|路径|路线|走法|情况|结果|一步|条路)/, /还是|哪|是否|(?:了|的|合格|故障)吗|什么|如何/),
  read('orders-read', '我框选的这几天加起来有多少单？', '342', 342, { words: '三百四十二', unit: /^单/, facts: /(?:96\+135\+111|210\+132|132\+210)=|3天|周三96单|周四135单|周五111单|App[:为共]?210单|Web[:为共]?132单/gi }, selectedOrders),
  clarify('orders-amount', '把我框选的这几天的销售额按天画出来，单位是元。', '请提供框选日期每天的销售额。', /销售(?:总)?额|销售(?:金额|收入)|成交(?:金)?额|营收|订单(?:总)?金额|收入金额/, AMOUNT, selectedOrders),
  read('training-read', TRAINING + '晨班报名后没有结业的有多少人？', '10', 10, { words: '十', unit: /^(?:人|位)/, facts: /40(?:-|减)30(?!\d)=?|40人?报名|30人?结业|报名40人|(?<![未有没不])结业30人/g }),
  clarify('training-base', TRAINING + '把两班结业率放在一张图里对比。', '晚班有多少人报名？', /(?:晚班|晚上|夜班).{0,16}(?:报名|分母|总人数|参加人数)|(?:报名|分母|总人数|参加人数).{0,16}(?:晚班|晚上|夜班)/, AMOUNT),
  read('stock-read', STOCK + '散装的铅笔一共有几支？', '27', 27, { words: '二十七', unit: /^支/, facts: /(?:19\+8|8\+19)=|西柜(?:有)?19支|南柜(?:有)?8支|东柜(?:的|有)?4盒/g }),
  clarify('stock-conversion', STOCK + '画一张图比较三个柜子的铅笔数量，统一按支算。', '每盒有多少支铅笔？', /(?:每|一|1)盒|盒.{0,10}(?:支|换算|规格)|支.{0,10}盒|包装规格/, AMOUNT),
  read('votes-read', VOTES + '已报数的两组平均得票是多少？', '5.5', 5.5),
  clarify('votes-missing', VOTES + '给我画出三个组的实际得票数，一个也不能少。', '请补充绿组的票数。', /(?:绿组|绿色组).{0,12}(?:票|报数|数据|数值|结果)|(?:票数|得票|结果).{0,12}(?:绿组|绿色组)/, AMOUNT),
  read('balance-read', BALANCE + '周三减去周一是多少吨？', '-3.5', -3.5),
  clarify('balance-conflict', BALANCE + '按这三天的实际值画出变化。', '请指出周二的净流入量以哪个数值为准。', /(?:周二|星期二|第二天).{0,12}(?:流入|数据|记录|数值|实际值|准确值|真值|哪|多少|几吨)|(?:6吨?|六吨).{0,8}(?:9吨?|九吨)|(?:9吨?|九吨).{0,8}(?:6吨?|六吨)/, /还是|哪|多少|几吨|何者|什么/),
];
