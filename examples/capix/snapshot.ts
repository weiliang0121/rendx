import { Buffer } from 'node:buffer';

import { createDiagram } from '@weiliang0121/rendx-diagram';
import { App } from '@weiliang0121/rendx-engine';

import { ChartSvgLayer, svgDocument } from '../../packages/chart-plugin/src/static/svg';
import { chartColors, renderAgentChartSVG } from '../../playground/agent/src/chart';
import { diagramData, diagramNames, diagramTable } from '../../playground/agent/src/diagram-spec';
import { dispatchData, orderTotal, relatedChart } from '../../playground/agent/src/protocol';

import type { ChartData, DiagramSpec, View } from '../../playground/agent/src/protocol';
import type { ReplayFrame } from '../../playground/agent/src/replay';

export { projectSession } from '../../playground/agent/src/replay';

// 只在文本节点插入会话字段。SVG 作为独立图像，避免多张图的定义和样式互相影响。
function text(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// 图示只有默认绘制层。复用图表的静态后端，在生成端完成布局和文本转义。
function diagramSVG(spec: DiagramSpec) {
  const { source, options } = diagramData(spec);
  const { width, height, scene } = createDiagram(source, { ...options, theme: 'light' });
  const layers: ChartSvgLayer[] = [];
  const app = new App({
    width,
    height,
    renderer(size) {
      const layer = new ChartSvgLayer(size);
      layers.push(layer);
      return layer;
    },
  });
  try {
    app.scene.add(scene);
    app.render();
    return svgDocument(layers, { width, height }, spec.title);
  } finally {
    app.dispose();
  }
}

function diagram(spec: DiagramSpec, open: boolean, steps: number[]) {
  const name = diagramNames[spec.kind];
  const data = diagramTable(spec);
  const headers = data.headers.map((label) => `<th scope="col">${text(label)}</th>`).join('');
  const rows = data.rows.map((row) => `<tr>${row.map((cell) => `<td>${text(cell)}</td>`).join('')}</tr>`);
  return `<article class="visual" data-steps="${steps.join(' ')}">
    <p class="scope">${name}</p>
    <section class="snapshot"><h2>${text(spec.title)}</h2>
    <div class="diagram"><img alt="${name}，完整关系见下方数据表" src="data:image/svg+xml;base64,${Buffer.from(diagramSVG(spec)).toString('base64')}"></div>
    <details${open ? ' open' : ''}><summary>查看数据</summary>
    <div class="rows"><table><thead><tr>${headers}</tr></thead><tbody>${rows.join('')}</tbody></table></div></details>
    </section></article>`;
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

interface Snapshot {
  frame: ReplayFrame;
  steps: number[];
}

function snapshot({ frame, steps }: Snapshot) {
  const { view, table, relatedTable } = frame;
  if (view.source === 'diagram') return diagram(view.diagram, table, steps);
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

export function renderReport(frames: ReplayFrame[], interactive: boolean) {
  // 每张图保留各自的最终状态，即使最后一次操作回到了较早的一张图。
  const latest = new Map<number, Snapshot>();
  const diagrams = new Map<string, Snapshot>();
  for (const frame of frames) {
    const card: Snapshot = { frame, steps: [] };
    // 切换表格不重复嵌入 SVG。仅交互报告需要保留被后续回答替换的旧图示。
    if (interactive && frame.view.source === 'diagram') {
      const key = JSON.stringify([frame.figure, frame.view.diagram]);
      card.steps = diagrams.get(key)?.steps ?? [];
      card.steps.push(frame.step);
      diagrams.set(key, card);
    }
    latest.set(frame.figure, card);
  }
  const title = frames.every(({ view }) => view.source === 'daily' || view.source === 'channel') ? '订单分析' : '图表报告';
  const cards = [...latest.values()].map(snapshot).join('');
  const history = [...diagrams.values()]
    .filter((card) => latest.get(card.frame.figure) !== card)
    .map(snapshot)
    .join('');
  return `<header><div class="brand"><i aria-hidden="true"></i>Rendx <span>/</span> CAPiX</div><button id="mode" hidden>静态阅读</button></header>
    <main>
      <h1>${title}</h1>
      <p id="meta">${latest.size} 张主图 · ${frames.length} 步操作</p>
      <section id="static" aria-label="各图最终状态">${cards}</section>
      ${history ? `<template id="history">${history}</template>` : ''}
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
