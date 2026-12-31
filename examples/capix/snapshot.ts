import { Buffer } from 'node:buffer';

import { chartColors, renderAgentChartSVG } from '../../playground/agent/src/chart';
import { dispatchData, orderTotal, relatedChart } from '../../playground/agent/src/protocol';

import type { ChartData, View } from '../../playground/agent/src/protocol';
import type { ReplayFrame } from '../../playground/agent/src/replay';

export { projectSession } from '../../playground/agent/src/replay';

// 只在文本节点插入会话字段。SVG 作为独立图像，避免多张图的定义和样式互相影响。
function text(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function plot(chart: ChartData, selection: string[], open: boolean) {
  const svg = renderAgentChartSVG(chart, selection);
  const colors = chartColors(false);
  const legend = chart.series.map(({ name }, i) => `<span style="--swatch:${colors[i]}">${text(name)}</span>`).join('');
  const headers = chart.series.map(({ name }) => `<th scope="col">${text(name)}</th>`).join('');
  const rows = chart.labels.map((label, i) => {
    const cells = chart.series.map(({ values }) => `<td>${values[i]}</td>`).join('');
    return `<tr${selection.includes(label) ? ' class="selected"' : ''}><td>${text(label)}</td>${cells}</tr>`;
  });
  return `<section class="snapshot">
    <h2>${text(chart.title)}${chart.unit ? '（' + text(chart.unit) + '）' : ''}</h2>
    <img alt="图表，完整数值见下方数据表" src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}">
    <div class="legend">${legend}</div>
    <details${open ? ' open' : ''}><summary>查看数据</summary>
    <div class="rows"><table><thead><tr><th scope="col">分类</th>${headers}</tr></thead><tbody>${rows.join('')}</tbody></table></div></details>
  </section>`;
}

function summary(view: View) {
  const scope = view.selection.length ? '已选 ' + view.selection.map(text).join('、') : '全部分类';
  if (view.source === 'custom') return scope;
  return (view.selection.length ? scope : '全部日期') + ' · ' + orderTotal(view) + ' 单';
}

function snapshot({ view, table, relatedTable }: ReplayFrame) {
  const { chart, selection, detail } = view;
  let secondary = '';
  if (detail?.type === 'linked') secondary = plot(relatedChart(view), selection, relatedTable);
  if (detail?.type === 'dispatch') {
    const { first, second, percent } = dispatchData(view, detail.percent);
    secondary = `<section class="snapshot"><h2>订单分流模拟</h2>
      <div class="split"><span>一号仓 ${percent}% · ${first} 单</span><span>二号仓 ${100 - percent}% · ${second} 单</span></div>
      <div class="bar"><div style="width:${percent}%"></div></div></section>`;
  }
  return `<article class="visual"><p class="scope">${summary(view)}</p>${plot(chart, selection, table)}${secondary}</article>`;
}

export function renderReport(frames: ReplayFrame[]) {
  // 每张图保留各自的最终状态，即使最后一次操作回到了较早的一张图。
  const latest = new Map(frames.map((frame) => [frame.figure, frame]));
  const title = frames.every(({ view }) => view.source !== 'custom') ? '订单分析' : '图表报告';
  const cards = [...latest.values()].map(snapshot).join('');
  return `<header><div class="brand"><i aria-hidden="true"></i>Rendx <span>/</span> CAPiX</div><button id="mode" hidden>静态阅读</button></header>
    <main>
      <h1>${title}</h1>
      <p id="meta">${latest.size} 张主图 · ${frames.length} 步操作</p>
      <section id="static" aria-label="各图最终状态">${cards}</section>
      <div id="interactive" hidden>
        <nav aria-label="回放步骤">
          <div class="nav-head"><strong>操作记录</strong><span id="position"></span></div>
          <div id="steps"></div>
          <div class="controls"><button id="previous">上一步</button><button id="next">下一步</button></div>
        </nav>
        <section id="stage" aria-label="当前图表">
          <div id="figure"></div>
          <div class="status"><span id="description" role="status"></span><button id="reset" hidden>还原这一步</button></div>
        </section>
      </div>
    </main>`;
}
