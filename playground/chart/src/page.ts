import {findChart} from './registry';
import {mountShell} from './shell';

const demo = findChart(document.body.dataset.chart);

if (!demo) {
  const root = document.getElementById('app');
  if (root) root.textContent = `没有这个示例：${document.body.dataset.chart ?? '(未指定 data-chart)'}`;
} else {
  const main = mountShell(demo.id);
  main.innerHTML = `
    <header class="page-head">
      <p class="eyebrow">图表示例 · ${demo.group}</p>
      <h2>${demo.title}</h2>
      <p class="summary">${demo.summary}</p>
    </header>
    <figure class="chart-figure">
      <div class="canvas-box" style="width:${demo.width}px;height:${demo.height}px"></div>
      <figcaption>
        ${demo.width} × ${demo.height} CSS px · canvas 2D 后端 · 一次
        <code>new App({width, height}).mount(el)</code> + <code>app.use(chartPlugin(...))</code>
      </figcaption>
    </figure>
    <ul class="notes">${demo.notes.map(note => `<li>${note}</li>`).join('')}</ul>
  `;

  const box = main.querySelector('.canvas-box');
  if (!box) throw new Error('画布容器没建起来');
  demo.draw(box as HTMLElement);
}
