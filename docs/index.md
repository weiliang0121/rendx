---
layout: home
markdownStyles: false
hero:
  name: Rendx
  text: 2D 场景图引擎
  tagline: 用 Canvas 2D 或 SVG 绘制图形，让节点响应交互、播放动画，组合成编辑器和数据图表。
  actions:
    - theme: brand
      text: 绘制第一个场景
      link: /guide/getting-started
    - theme: alt
      text: 选择绘制入口
      link: /guide/why-rendx
    - theme: alt
      text: Playground
      link: /playground
---

<script setup>
import { withBase } from 'vitepress'
</script>

<div class="home-content">
  <nav class="home-learning" aria-label="学习路线">
    <a :href="withBase('/guide/getting-started.html')">
      <h2>自定义图形</h2>
      <p>从一个可点击的圆开始，学习创建节点、修改样式和更新画面。</p>
      <span class="home-learning-link">引擎快速开始 →</span>
    </a>
    <a :href="withBase('/guide/interactive-editor.html')">
      <h2>图编辑器</h2>
      <p>把两张卡片接入选择和拖拽，再为它们添加端口、连线和撤销操作。</p>
      <span class="home-learning-link">编辑器教程 →</span>
    </a>
    <a :href="withBase('/chart/getting-started.html')">
      <h2>交互图表</h2>
      <p>用三行销量数据绘制柱状图，逐步加入坐标轴、图例、分面和刷选。</p>
      <span class="home-learning-link">图表快速开始 →</span>
    </a>
    <a :href="withBase('/chart/agent-harness.html')">
      <h2>Agent 绘图</h2>
      <p>在线编辑 JSON 请求，尝试复用数据集、自动排版和导出 SVG 或 PNG。</p>
      <span class="home-learning-link">试用绘图请求 →</span>
    </a>
    <a :href="withBase('/packages/mini-chart.html')">
      <h2>表格小图</h2>
      <p>在单元格中比较趋势、进度和分布。更新数据时复用同一个 SVG 元素。</p>
      <span class="home-learning-link">查看行内示例 →</span>
    </a>
    <a :href="withBase('/guide/mermaid.html')">
      <h2>Mermaid 配图</h2>
      <p>把流程、架构和调用时序画进技术文档，让配图跟随页面主题。</p>
      <span class="home-learning-link">查看配图指南 →</span>
    </a>
  </nav>
  <section class="home-section" aria-labelledby="reference">
    <h2 id="reference">参考与维护</h2>
    <p><a :href="withBase('/reference.html')">API 与包参考</a> · <a :href="withBase('/guide/plugins/')">插件指南</a> · <a :href="withBase('/guide/development.html')">本地开发</a> · <a :href="withBase('/guide/quality.html')">合并前检查</a> · <a :href="withBase('/benchmarks.html')">性能基准</a></p>
  </section>
</div>
