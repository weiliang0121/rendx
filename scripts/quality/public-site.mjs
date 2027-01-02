import { globSync } from 'node:fs';
import { sep } from 'node:path';

import { agentPages } from '../../docs/.vitepress/agent.ts';
import { publicEntries } from '../../playground/entries.ts';

// VitePress 会构建目录里未挂到导航的页面，并将正文写入本地搜索索引。
const pages = new Set(['index', ...agentPages]);
const docs = ['404.html', 'llms.txt', ...Array.from(pages, (page) => page + '.html'), ...Array.from(agentPages, (page) => 'markdown/' + page + '.md')];
const playground = Object.values(publicEntries);

export function checkPages(dir, entries) {
  const actual = new Set(globSync(['**/*.{md,html}', 'llms.txt'], { cwd: dir, exclude: ['node_modules/**', '.vitepress/**'] }).map((file) => file.split(sep).join('/')));
  const expected = new Set(entries);
  const extra = [...actual].filter((file) => !expected.has(file));
  const missing = [...expected].filter((file) => !actual.has(file));
  if (extra.length || missing.length) {
    const errors = [dir + ' 与公开页面清单不一致'];
    if (extra.length) errors.push('未登记的页面 ' + extra.join('、'));
    if (missing.length) errors.push('缺少页面 ' + missing.join('、'));
    throw new Error(errors.join('\n'));
  }
}

export function checkDocSources() {
  checkPages(
    'docs',
    Array.from(pages, (page) => page + '.md'),
  );
}

export function checkSiteBuild() {
  checkPages('docs/.vitepress/dist', docs);
  checkPages('playground/dist', playground);
}

// Pages 工作流在合并两个站点之后、上传之前检查实际发布目录。
if (import.meta.main) {
  checkDocSources();
  checkPages('docs/.vitepress/dist', [...docs, ...playground.map((page) => 'playground/' + page)]);
  console.log(`已核对 ${pages.size} 篇公开文档、${agentPages.size} 份 Markdown、llms.txt、404 页和 ${playground.length} 个示例入口。`);
}
