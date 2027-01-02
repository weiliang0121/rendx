import { mountExamplePage } from '../../shared/src/example/page';
import { basicExamples } from './registry';
import { loadBasicCode } from './source';

/**
 * basic 的用例页：`example.html?id=<id>`。
 * 页面骨架、编辑器、Run/Reset、说明都由 `shared/src/example/page.ts` 统一渲染，
 * 这里只决定「这一节有哪些示例、URL 里拿哪一条」。
 */
mountExamplePage({
  section: 'basic',
  sectionName: '基础示例',
  indexHref: './',
  entries: basicExamples,
  loadCode: loadBasicCode,
  id: new URLSearchParams(window.location.search).get('id') ?? undefined,
});
