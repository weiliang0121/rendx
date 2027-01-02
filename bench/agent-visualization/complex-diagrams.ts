import { checkDiagram } from './cases.ts';

import type { Challenge } from './challenges.ts';
import type { DiagramSpec } from '../../playground/agent/src/protocol.ts';

const expense: DiagramSpec = {
  kind: 'flowchart',
  title: '报销流程',
  nodes: [
    { id: 'submit', label: '提交报销' },
    { id: 'manager', label: '主管审批' },
    { id: 'finance', label: '财务复核' },
    { id: 'revise', label: '退回修改' },
    { id: 'pay', label: '出纳打款' },
    { id: 'archive', label: '归档' },
  ],
  edges: [
    { from: 'submit', to: 'manager' },
    { from: 'manager', to: 'finance', label: '通过' },
    { from: 'manager', to: 'revise', label: '驳回' },
    { from: 'finance', to: 'revise', label: '驳回' },
    { from: 'finance', to: 'pay', label: '通过' },
    { from: 'pay', to: 'archive' },
  ],
};

const revised = {
  ...expense,
  nodes: expense.nodes.map((node) => (node.id === 'revise' ? { ...node, label: '补齐凭证' } : node)),
  edges: [...expense.edges, { from: 'revise', to: 'submit' }],
};

const verified = {
  ...revised,
  nodes: [...revised.nodes, { id: 'verify', label: '核对账号' }],
  edges: [...revised.edges.filter((edge) => edge.to !== 'pay'), { from: 'finance', to: 'verify', label: '通过' }, { from: 'verify', to: 'pay' }],
};

const pickup: DiagramSpec = {
  kind: 'architecture',
  title: '快递入柜',
  nodes: [
    { id: 'locker', label: '快递柜' },
    { id: 'service', label: '入柜服务' },
    { id: 'db', label: '包裹库' },
    { id: 'sms', label: '短信平台' },
  ],
  edges: [
    { from: 'locker', to: 'service' },
    { from: 'service', to: 'db' },
    { from: 'service', to: 'sms' },
  ],
};

const register = [
  { from: 'locker', to: 'service', label: '确认入柜' },
  { from: 'service', to: 'db', label: '登记包裹' },
  { from: 'db', to: 'service', label: '登记成功' },
  { from: 'service', to: 'sms', label: '发送取件码' },
];
const accepted = { from: 'sms', to: 'service', label: '已受理' };
const done = { from: 'service', to: 'locker', label: '入柜成功' };
const busy = { from: 'sms', to: 'service', label: '平台繁忙' };

// 判分只看题目要求的关系和消息顺序，与离线参数及其节点 id 无关。
type Relations = Parameters<typeof checkDiagram>[1];
const approval: Relations = [
  ['提交报销', '主管审批'],
  ['主管审批', '财务复核', '通过'],
  ['主管审批', '补齐凭证', '驳回'],
];
const retained: Relations = [
  ['财务复核', '补齐凭证', '驳回'],
  ['补齐凭证', '提交报销'],
  ['出纳打款', '归档'],
];
const verification: Relations = [
  ['财务复核', '核对账号', '通过'],
  ['核对账号', '出纳打款'],
];
const firstAttempt: Relations = [
  ['快递柜', '入柜服务', '确认入柜'],
  ['入柜服务', '包裹库', '登记包裹'],
  ['包裹库', '入柜服务', '登记成功'],
  ['入柜服务', '短信平台', '发送取件码'],
];

export const complexDiagrams: Challenge[] = [
  {
    id: 'expense-flow',
    initial: { source: 'diagram', diagram: expense },
    turns: [
      {
        question: '报销被驳回后要能重新提交。把图里的“退回修改”改名为“补齐凭证”，再从它连回“提交报销”，新箭头不写字。保留原来的所有连线和文字。',
        tool: 'draw_diagram',
        args: revised,
        check: checkDiagram('flowchart', [...approval, ...retained, ['财务复核', '出纳打款', '通过']]),
      },
      {
        question: '财务复核通过后，打款前加一步“核对账号”。“通过”标在财务复核到新步骤的箭头上，新步骤到出纳打款的箭头留空。其他地方不变。',
        tool: 'draw_diagram',
        args: verified,
        check: checkDiagram('flowchart', [...approval, ...retained, ...verification]),
      },
      {
        question: '小额报销免主管审批。去掉“主管审批”和与它相连的线，让“提交报销”直接指向“财务复核”，连线不写字。其余步骤和分支全部保留。',
        tool: 'draw_diagram',
        args: {
          ...verified,
          nodes: verified.nodes.filter((node) => node.id !== 'manager'),
          edges: [{ from: 'submit', to: 'finance' }, ...verified.edges.filter((edge) => edge.from !== 'manager' && edge.to !== 'manager')],
        },
        check: checkDiagram('flowchart', [['提交报销', '财务复核'], ...retained, ...verification]),
      },
    ],
  },
  {
    id: 'pickup-sequence',
    initial: { source: 'diagram', diagram: pickup },
    turns: [
      {
        question: '把这张架构图改成入柜成功的时序图，沿用组件名。快递柜向入柜服务发“确认入柜”，入柜服务向包裹库发“登记包裹”，包裹库回复“登记成功”。然后入柜服务向短信平台发“发送取件码”，短信平台回复“已受理”。最后入柜服务回复快递柜“入柜成功”。只画这六条消息，文字照引号里的写。',
        tool: 'draw_diagram',
        args: { ...pickup, kind: 'sequence', edges: [...register, accepted, done] },
        check: checkDiagram('sequence', [...firstAttempt, ['短信平台', '入柜服务', '已受理'], ['入柜服务', '快递柜', '入柜成功']]),
      },
      {
        question: '加一次重试。在“已受理”之前插入两条消息，先由短信平台回复入柜服务“平台繁忙”，再由入柜服务向短信平台重复发送“发送取件码”。其他消息和顺序不动。',
        tool: 'draw_diagram',
        args: { ...pickup, kind: 'sequence', edges: [...register, busy, { from: 'service', to: 'sms', label: '发送取件码' }, accepted, done] },
        check: checkDiagram('sequence', [...firstAttempt, ['短信平台', '入柜服务', '平台繁忙'], ['入柜服务', '短信平台', '发送取件码'], ['短信平台', '入柜服务', '已受理'], ['入柜服务', '快递柜', '入柜成功']]),
      },
      {
        question: '重试改走新接入的“备用平台”。只把第二条“发送取件码”的接收方改成备用平台，紧接着的“已受理”也由备用平台回复入柜服务。消息文字、顺序和其余收发方都不变。',
        tool: 'draw_diagram',
        args: {
          ...pickup,
          kind: 'sequence',
          nodes: [...pickup.nodes, { id: 'backup', label: '备用平台' }],
          edges: [...register, busy, { from: 'service', to: 'backup', label: '发送取件码' }, { from: 'backup', to: 'service', label: '已受理' }, done],
        },
        check: checkDiagram('sequence', [...firstAttempt, ['短信平台', '入柜服务', '平台繁忙'], ['入柜服务', '备用平台', '发送取件码'], ['备用平台', '入柜服务', '已受理'], ['入柜服务', '快递柜', '入柜成功']]),
      },
    ],
  },
];
