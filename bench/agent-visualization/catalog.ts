import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { skillFiles } from '../../playground/agent/server/skill.ts';
import { suites } from './assess.ts';

import type { Plan } from './assess.ts';

const DATASETS = {
  basic: { version: 1, files: [] },
  complex: { version: 1, files: ['complex-charts.ts', 'complex-diagrams.ts', 'conversation.ts'] },
  decision: { version: 2, files: ['decision-charts.ts', 'decision-intents.ts'] },
  holdout: { version: 1, files: ['holdout.ts'] },
  calculations: { version: 1, files: ['calculations.ts'] },
  transforms: { version: 1, files: ['transforms.ts'] },
  references: { version: 1, files: ['references.ts'] },
  scale: { version: 1, files: ['reference-scale.ts'] },
  dataset: { version: 1, files: ['dataset.ts'] },
  transfer: { version: 1, files: ['transfer.ts'] },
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
  const materials = (variant?: Plan['skillVariant']) => skillFiles(variant).map((file) => '../../' + file);
  const router = agent + 'server/skill.ts';
  return {
    skill: fingerprint(materials()),
    compact: fingerprint(materials('compact')),
    routed: fingerprint([router, ...materials('routed')]),
    examples: fingerprint([router, ...materials('examples')]),
    protocol: fingerprint(['server/intent.ts', 'server/calculation-tool.ts', 'server/transform-tool.ts', 'server/dataset-tool.ts', 'server/deepseek.ts', 'src/protocol.ts'].map((s) => agent + s)),
    runtime: fingerprint([agent + 'server/repair.ts', agent + 'src/resolve-chart.ts', agent + 'src/diagram-spec.ts', agent + 'src/calculation.ts', agent + 'src/percent.ts', agent + 'src/transform.ts', agent + 'src/references.ts', agent + 'src/dataset.ts', '../../packages/runtime/src/series.ts', '../../packages/runtime/src/transform.ts', '../../packages/runtime/src/references.ts']),
    evaluator: fingerprint(['assess.ts', 'answer.ts', 'diagnose.ts', 'report.ts', 'eval.ts']),
  };
}

export function findTurn(suite: Plan['suite'], id: string, number: number) {
  const turn = suites[suite].find((c) => c.id === id)?.turns[number - 1];
  if (!Number.isInteger(number) || !turn) throw new Error('题号无效。');
  return turn;
}
