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
  title: '一种图形，一页',
  summary: '每张图单独一页：左边是源码、右边是画布，改完按 Run 重画。底下的说明写的是「为什么这么画」，不是「画了什么」——换掉配色和位置，那些话依然成立。',
  entries: chartExamples,
  pageHref: './example.html',
});
