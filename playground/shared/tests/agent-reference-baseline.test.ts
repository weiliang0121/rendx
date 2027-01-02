// @vitest-environment node
import { expect, it } from 'vitest';

import { suites } from '../../../bench/agent-visualization/assess';
import baseline from '../../../bench/agent-visualization/baselines/references-v1.json';
import { dataset } from '../../../bench/agent-visualization/catalog';
import { experiment, experimentPlan } from '../../../bench/agent-visualization/eval';

it('六档规模只改变数据行列数，使用同一道问题核对名称和 ID 两种输入', async () => {
  const sizes = [8, 24, 48].flatMap((rows) => [1, 4].map((cols) => [rows, cols]));
  expect(suites.scale.map(({ initial }) => (initial && 'chart' in initial ? [initial.chart.labels.length, initial.chart.series.length] : []))).toEqual(sizes);
  expect(new Set(suites.scale.map(({ turns }) => turns[0].question)).size).toBe(1);
  const args = ['--suite', 'scale'];
  expect(() => experimentPlan(args)).toThrow('--transform');
  const { report } = await experiment(experimentPlan([...args, '--transform', '--context', 'fixed', '--compare', 'references']));
  expect(report.comparison).toMatchObject({ variable: 'references', bothPassed: 6, changedContext: [] });
  expect(report.groups[1].metrics.references).toEqual({ offered: 6, called: 6, passed: 6, invalid: 0 });
});

it('两批实测均可按题集、用量和失败清单复核，按同一上下文配对', () => {
  expect(baseline.experiments.map((batch) => batch.runs.map((r) => r.dataset.suite))).toEqual([
    ['references', 'transforms', 'calculations'],
    ['references', 'transforms', 'calculations', 'scale'],
  ]);
  for (const batch of baseline.experiments) {
    for (const run of batch.runs) {
      const data = dataset(run.dataset.suite as Parameters<typeof dataset>[0]);
      expect(data).toMatchObject(run.dataset);
      const planned = data.cases.reduce((n, c) => n + c.turns, 0) * run.repeat;
      const [names, ids] = run.arms;
      expect(run.arms.map((arm) => arm.enabled)).toEqual([false, true]);
      for (const arm of run.arms) {
        expect(arm).toMatchObject({ planned, attempted: planned, passed: planned - arm.misses.length });
        expect(arm.tokens.total).toBe(arm.tokens.input + arm.tokens.output);
        for (const miss of arm.misses) expect(data.cases.find((c) => c.id === miss.id)?.turns).toBeGreaterThanOrEqual(miss.turn);
      }
      expect(ids.references).toMatchObject({ offered: planned, invalid: ids.misses.filter((m) => m.failure === 'invalid-reference').length });
      expect(run.replayed).toBe(names.misses.length + ids.misses.length);
      const { improved, regressed, bothPassed, bothFailed, meanInputDelta } = run.comparison;
      expect(improved + bothPassed).toBe(ids.passed);
      expect(regressed + bothPassed).toBe(names.passed);
      expect(improved + regressed + bothPassed + bothFailed).toBe(planned);
      expect(meanInputDelta * planned).toBeCloseTo(ids.tokens.input - names.tokens.input);
      if (data.suite === 'scale') {
        if (!('meanInputByCase' in run) || !run.meanInputByCase) throw new Error('缺少分档输入用量');
        const rows = run.meanInputByCase;
        expect(rows.map((r) => r.id)).toEqual(data.cases.map((c) => c.id));
        expect(rows.reduce((n, row) => n + row.names, 0) * run.repeat).toBe(names.tokens.input);
        expect(rows.reduce((n, row) => n + row.ids, 0) * run.repeat).toBe(ids.tokens.input);
      }
    }
  }
});
