import {charts} from './registry';
import {mountShell} from './shell';

const main = mountShell(null);

/**
 * 索引页只放链接，不画图。
 * 卡片序号用等宽数字（01、02…），和侧栏顺序一致——两边都是从注册表来的，不会对不上。
 */
const cards = charts
  .map(
    (demo, index) => `
      <a class="card" href="./${demo.id}.html">
        <span class="card-kicker">${String(index + 1).padStart(2, '0')} · ${demo.group}</span>
        <span class="card-title">${demo.title}</span>
        <span class="card-summary">${demo.summary}</span>
        <span class="card-go">打开 →</span>
      </a>`,
  )
  .join('');

main.innerHTML = `
  <div class="page">
    <header class="page-head">
      <p class="eyebrow">图表示例</p>
      <h1>一页一张图</h1>
      <p class="summary">
        每张图单独一页：左边是源码，右边是画布，改完按 Run 重画。
        底部的说明写的是「为什么这么画」，不是「画了什么」。
      </p>
    </header>
    <div class="cards">${cards}</div>
  </div>
`;
