import { mountCatalog } from '../../shared/src/example/catalog';
import { basicExamples } from './registry';

/**
 * basic 的目录页：只排卡片，不跑示例。
 * 版式与 chart 的目录页同一份（`shared/src/example/catalog.ts`），差别只有文案。
 */
mountCatalog({
  section: 'basic',
  sectionName: '基础示例',
  eyebrow: 'basic',
  title: '引擎与插件，一条一页',
  summary: '从画一个圆开始，到场景树、动画、事件，再到七个插件各自负责的那一块。每条点开是一页：左边源码可以改，右边立刻重画，底下写的是这一页的取舍。',
  entries: basicExamples,
  pageHref: './example.html',
});
