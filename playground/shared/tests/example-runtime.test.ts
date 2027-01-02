import { expect, it } from 'vitest';

import { basicExamples } from '../../basic/src/registry';
import { loadBasicCode } from '../../basic/src/source';
import { chartExamples } from '../../chart/src/registry';
import { loadChartCode } from '../../chart/src/source';
import { planExample, runExample } from '../src/example/runtime';

const engine = '@weiliang0121/rendx-engine';
const chart = '@weiliang0121/rendx-chart-plugin';

for (const [section, entries, load] of [
  ['basic', basicExamples, loadBasicCode],
  ['chart', chartExamples, loadChartCode],
] as const) {
  it(`${section} 目录中的每个 ID 都能加载独立源码并解析导入`, async () => {
    expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
    await expect(load('missing-example')).rejects.toThrow('missing-example');
    for (const { id } of entries) {
      const { body } = planExample(await load(id));
      expect(body.trim(), id).not.toBe('');
      expect(body, id).not.toMatch(/^\s*import\s/m);
    }
  });
}

it('基础图形无需图表和数据，柱状图只加载引用的数据集', async () => {
  expect(planExample(await loadBasicCode('basic-shapes'))).toMatchObject({ packages: [engine], datasets: [], usesDemo: false, usesTheme: false });
  expect(planExample(await loadChartCode('bar')).datasets).toEqual(['gistemp']);
  expect(planExample('chartDemo(options, prepare)')).toMatchObject({ packages: [engine, chart], usesDemo: true });
  expect(planExample('chartTheme()')).toMatchObject({ packages: [], usesTheme: true });
});

it('编辑后按新的导入执行，别名、命名空间和重复引用共用模块', async () => {
  const host = document.createElement('div');
  const code = `
    import * as engine from '${engine}';
    import {
      App as MyApp
    } from '${engine}';
    import rows from './data/gistemp.js';
    import sameRows from './data/gistemp.js';
    container.textContent = String(MyApp === engine.App && rows === sameRows && rows.length > 0);
  `;
  expect(planExample(code)).toMatchObject({ packages: [engine], datasets: ['gistemp'] });
  const run = await runExample(code, host);
  expect(host.textContent).toBe('true');
  run.dispose();
  expect(host.childElementCount).toBe(0);
  expect(host.textContent).toBe('');
  expect(planExample('return 1')).toMatchObject({ packages: [], datasets: [] });
});

it('无效的包或数据集在执行之前就能报错', () => {
  expect(() => planExample("import { x } from 'other';")).toThrow('other');
  expect(() => planExample("import rows from './data/missing.js';")).toThrow('missing.js');
});
