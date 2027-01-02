import { mountShell } from './layout';

import type { ExampleMeta, SectionKey } from './types';

/**
 * 目录页：两节共用。
 *
 * 只放链接，不跑示例。分节顺序 = 注册表里第一次出现的顺序，
 * 卡片序号按全局连续编号（01、02…），和用例页的上一/下一对得上。
 */
export interface CatalogOptions {
  section: SectionKey;
  sectionName: string;
  /** 标题上方那行小字 */
  eyebrow: string;
  title: string;
  summary: string;
  entries: readonly ExampleMeta[];
  /** 用例页文件名；与目录页同目录，所以是 './example.html' */
  pageHref: string;
}

export function mountCatalog(options: CatalogOptions): void {
  const main = mountShell(options.section);

  const groups = new Map<string, ExampleMeta[]>();
  for (const entry of options.entries) {
    const list = groups.get(entry.group);
    if (list) list.push(entry);
    else groups.set(entry.group, [entry]);
  }

  let serial = 0;
  const sections = [...groups]
    .map(([name, items]) => {
      const cards = items
        .map((entry) => {
          serial += 1;
          const kicker = entry.subtitle ? `${String(serial).padStart(2, '0')} · ${entry.subtitle}` : String(serial).padStart(2, '0');
          return `
            <a class="card" href="${options.pageHref}?id=${entry.id}">
              <span class="card-kicker">${kicker}</span>
              <span class="card-title">${entry.title}</span>
              <span class="card-summary">${entry.summary}</span>
              <span class="card-go">打开 →</span>
            </a>`;
        })
        .join('');
      return `
        <section class="group" id="${name}">
          <h2 class="group-head"><span class="group-name">${name}</span><span class="group-count">${items.length}</span></h2>
          <div class="cards">${cards}</div>
        </section>`;
    })
    .join('');

  main.innerHTML = `
    <div class="page">
      <header class="intro">
        <p class="eyebrow">${options.eyebrow}</p>
        <h1>${options.title}</h1>
        <p class="summary">${options.summary}</p>
        <p class="intro-count">${options.entries.length} 个例子 · 每个一页</p>
      </header>
      ${sections}
    </div>
  `;
}
