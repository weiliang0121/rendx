import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { compare } from './perf.mjs';

const sample = { queue: 10, pick: 12, band: 3 };

test('两轮反序交替，连续两轮各六对超限才阻断该场景', () => {
  const order = [];
  let i = 0;
  const { first, repeat, regressions } = compare((side) => {
    order.push(side);
    if (side === 'base') return sample;
    return { ...sample, queue: i++ % 7 === 0 ? 10 : 16 };
  });
  assert.deepEqual(order.slice(0, 4), ['base', 'current', 'current', 'base']);
  assert.deepEqual(order.slice(14, 18), ['current', 'base', 'base', 'current']);
  assert.equal(order.length, 28);
  assert.equal(first[0].ratio, 1.6);
  assert.equal(repeat[0].over, 6);
  assert.deepEqual(regressions, [first[0]]);
});

test('个别离群点和恰好达到阈值的样本不触发复测', () => {
  const values = [9, 10, 10, 13, 13, 15, 1000];
  const { first, repeat, regressions } = compare((side) => (side === 'base' ? sample : { ...sample, queue: values.shift() }));
  assert.equal(first[0].current, 13);
  assert.equal(first[0].over, 2);
  assert.ok(Math.abs(first[0].mad - 0.3) < 1e-9);
  assert.deepEqual(repeat, []);
  assert.deepEqual(regressions, []);
});

test('中位数超限但仅五对超限、复测恢复或换了场景，均只报告', () => {
  let i = 0;
  const { repeat, regressions } = compare((side) => {
    if (side === 'base') return sample;
    const first = i < 7;
    return { queue: first ? 20 : 10, pick: first ? 12 : 24, band: i++ % 7 < 5 ? 6 : 3 };
  });
  assert.equal(repeat[2].over, 5);
  assert.deepEqual(regressions, []);
});

test('配对比较抵消共同漂移，区别于独立中位数之比', () => {
  const base = [1, 2, 3, 4, 5, 6, 7];
  const current = [100, 100, 3, 4, 5, 6, 7];
  const { first, repeat } = compare((side) => ({ ...sample, queue: (side === 'base' ? base : current).shift() }));
  assert.equal(first[0].current / first[0].base, 1.5);
  assert.equal(first[0].ratio, 1);
  assert.deepEqual(repeat, []);
});

test('缺失、非正、非有限的数值不能当作性能检查通过', () => {
  for (const value of [undefined, 0, -1, Infinity, NaN]) {
    assert.throws(() => compare((side) => (side === 'current' ? { ...sample, pick: value } : sample)), /current 样本 1 .*pick/);
  }
});

test('CLI 缺失基准构建时以数据错误退出', () => {
  const result = spawnSync(process.execPath, ['perf.mjs', '--base', '.'], { cwd: import.meta.dirname, encoding: 'utf8' });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /dist/);
});
