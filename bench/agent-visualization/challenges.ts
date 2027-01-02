import type { CaseTurn } from './cases.ts';
import type { Calculation } from '../../playground/agent/src/calculation.ts';
import type { ChartData, FigureView } from '../../playground/agent/src/protocol.ts';

export interface TextTurn {
  question: string;
  tool: 'text';
  intent: 'clarify' | 'read';
  /** 仅供离线模型使用，实测不会发送。 */
  reply: string;
  /** 在离线计算组中模拟模型提交的参数。 */
  calculation?: Calculation;
  /** 同一份数据集查询在全量和仅元数据两组中共用。 */
  query?: Record<string, unknown>;
  check: (text: string) => string | null;
}

export type ChallengeTurn = (CaseTurn | TextTurn) & {
  /** 模拟用户切回第几张已生成的图，从 0 开始。未指定时保留当前焦点。 */
  focus?: number;
  /** 仅供离线模拟的变换计划，两组以同一份图表断言验收。 */
  transform?: Record<string, unknown>;
  /** 默认表达偏好只作观察。显式要求仍由 check 独立核对。 */
  preferredMarks?: ChartData['mark'][];
};

export interface Challenge {
  id: string;
  initial?: FigureView;
  turns: ChallengeTurn[];
}
