import type { CaseTurn } from './cases.ts';
import type { FigureView } from '../../playground/agent/src/protocol.ts';

export interface TextTurn {
  question: string;
  tool: 'text';
  intent: 'clarify' | 'read';
  /** 仅供离线模型使用，实测不会发送。 */
  reply: string;
  check: (text: string) => string | null;
}

export type ChallengeTurn = (CaseTurn | TextTurn) & {
  /** 模拟用户切回第几张已生成的图，从 0 开始。未指定时保留当前焦点。 */
  focus?: number;
};

export interface Challenge {
  id: string;
  initial?: FigureView;
  turns: ChallengeTurn[];
}
