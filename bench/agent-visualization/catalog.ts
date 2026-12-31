import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { suites } from './assess.ts';

import type { Plan } from './assess.ts';

const DATASETS = {
  basic: { version: 1, files: [] },
  complex: { version: 1, files: ['complex-charts.ts', 'complex-diagrams.ts', 'conversation.ts'] },
  holdout: { version: 1, files: ['holdout.ts'] },
};

export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// 校验题目和判分实现。分享的报告只存指纹，兼容不同平台的换行符。
function fingerprint(files: string[]) {
  return digest(files.map((file) => [file, readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')]));
}

export function dataset(suite: Plan['suite']) {
  const { version, files } = DATASETS[suite];
  const cases = suites[suite].map((s) => ({ id: s.id, turns: s.turns.length }));
  return { suite, version, hash: fingerprint(['cases.ts', 'grading.ts', ...files]), cases };
}

export function sources() {
  const agent = '../../playground/agent/';
  return {
    skill: fingerprint(['../../skills/rendx-visualize/SKILL.md']),
    protocol: fingerprint(['server/intent.ts', 'server/deepseek.ts', 'src/protocol.ts'].map((s) => agent + s)),
    runtime: fingerprint(['server/repair.ts', 'src/resolve-chart.ts', 'src/diagram-spec.ts'].map((s) => agent + s)),
    evaluator: fingerprint(['assess.ts', 'diagnose.ts', 'report.ts', 'eval.ts']),
  };
}

export function findTurn(suite: Plan['suite'], id: string, number: number) {
  const turn = suites[suite].find((c) => c.id === id)?.turns[number - 1];
  if (!Number.isInteger(number) || !turn) throw new Error('题号无效。');
  return turn;
}
