import {charts} from './registry';
import {mountShell} from './shell';

const main = mountShell(null);

const cards = charts
  .map(
    demo => `
      <a class="card" href="./${demo.id}.html">
        <span class="card-title">${demo.title}</span>
        <span class="card-summary">${demo.summary}</span>
      </a>`,
  )
  .join('');

main.innerHTML = `
  <header class="page-head">
    <p class="eyebrow">图表示例</p>
    <h2>一页一张图</h2>
    <p class="summary">
      每张图单独一页：数据、通道、坐标都写在那一个模块里，页面只负责把它画出来。
      下面的说明写的是「为什么这么画」，不是「画了什么」。
    </p>
  </header>
  <div class="cards">${cards}</div>
`;
