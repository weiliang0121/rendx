import { mountCatalog } from '../../shared/src/example/catalog';
import { chartExamples } from './registry';

/**
 * chart 的目录页：只排卡片，不画图。
 * 版式与 basic 的目录页同一份（`shared/src/example/catalog.ts`），差别只有文案。
 */
mountCatalog({
  section: 'chart',
  sectionName: '图表示例',
  eyebrow: 'chart',
  title: '图表示例',
  summary: '在<a href="#数据变换">数据变换</a>和<a href="#报表图形">报表图形</a>中切换参数、核对结果表，或在<a href="#请求更新">请求更新</a>中补录数据、逐条回放 Agent 的绘图请求。打开示例即可修改源码并运行。',
  entries: chartExamples,
  pageHref: './example.html',
});
