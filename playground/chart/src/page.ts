import { mountExamplePage } from '../../shared/src/example/page';
import { chartExamples } from './registry';
import { loadChartCode } from './source';

/**
 * chart 的用例页：`example.html?id=<id>`。
 * 页面骨架、编辑器、Run/Reset、说明都由 `shared/src/example/page.ts` 统一渲染。
 */
mountExamplePage({
  section: 'chart',
  sectionName: '图表示例',
  indexHref: './',
  entries: chartExamples,
  loadCode: loadChartCode,
  id: new URLSearchParams(window.location.search).get('id') ?? undefined,
});
