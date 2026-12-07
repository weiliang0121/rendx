---
layout: home
markdownStyles: false
hero:
  name: Rendx
  text: 把画布拆成<br>可以组合的部分。
  tagline: 场景图、双渲染后端与一组插件。用同一套 API 组织节点、绘制与交互，让编辑器的每一块都留在你能改的位置。
  actions:
    - theme: brand
      text: 从一次拖拽开始 →
      link: /guide/getting-started
    - theme: alt
      text: 为什么是 Rendx
      link: /guide/why-rendx
    - theme: alt
      text: 图编辑器
      link: /graph-editor
    - theme: alt
      text: 性能基准
      link: /benchmarks
---

<div class="home-content">
  <nav class="home-learning" aria-label="文档学习路径">
    <a href="./guide/getting-started">
      <span class="principle-index">01 / 教程</span>
      <h2>先运行，再拆开</h2>
      <p>搭一个能选中、拖拽、连线的画布，看清每一步由谁完成。</p>
      <span class="home-learning-link">从一次拖拽开始 →</span>
    </a>
    <a href="./guide/concepts">
      <span class="principle-index">02 / 概念</span>
      <h2>理解一次操作</h2>
      <p>从指针落下到画出下一帧，中间经过哪些结构、改动了什么。</p>
      <span class="home-learning-link">阅读核心概念 →</span>
    </a>
    <a href="./api/engine">
      <span class="principle-index">03 / 参考</span>
      <h2>按需查阅契约</h2>
      <p>签名、默认值、失败条件，以及每个包明确不做什么。</p>
      <span class="home-learning-link">打开 API 参考 →</span>
    </a>
  </nav>

  <div class="home-intro">
    <p class="home-eyebrow">BUILT FROM PRIMITIVES</p>
    <h2>图形、事件与插件，共用一张场景图。</h2>
    <p>引擎只有五个概念：<code>App</code> 管理层与插件，<code>Scene</code> 持有层，<code>Layer</code> 对应一张画布，<code>Group</code> 传播变换，<code>Node</code> 负责一次绘制。插件不引入第六个概念，它们用同样的 <code>Node.create</code> 和 <code>group.add</code> 写出来，所以任何一处都能被替换。</p>
  </div>

  <div class="home-principles">
    <section>
      <span class="principle-index">01 / COMPOSE</span>
      <h3>结构决定谁管什么</h3>
      <p>层决定叠放顺序与重绘单位，组决定变换的作用范围。节点不属于任何层也能被渲染，但只有挂进层，才会被裁剪、排序和命中。</p>
      <a href="./guide/concepts">看场景图与层 <span aria-hidden="true">↗</span></a>
    </section>
    <section>
      <span class="principle-index">02 / RENDER</span>
      <h3>只画需要画的部分</h3>
      <p>每一层自己判断脏不脏，脏了才重排队列、剔除视口外节点、套上世界矩阵，再按 <code>shape.command</code> 派发。Canvas 与 SVG 实现同一个 <code>IGraphicsRenderer</code>。</p>
      <a href="./api/scene">看渲染与队列 <span aria-hidden="true">↗</span></a>
    </section>
    <section>
      <span class="principle-index">03 / INTERACT</span>
      <h3>一条指针流，多个插件</h3>
      <p>指针事件只落在最上层的透明事件层，再换算成场景坐标做命中。通道锁让拖拽、连线、框选轮流独占，谁在操作，其余插件让路。</p>
      <a href="./api/interaction">看交互协调 <span aria-hidden="true">↗</span></a>
    </section>
  </div>

  <div class="home-next">
    <div>
      <p class="home-eyebrow">WHY RENDX</p>
      <h2>这些边界，从具体的问题中来。</h2>
      <p>为什么不做 WebGL 与富文本，为什么插件之间没有硬依赖，什么情况下它并不合适。</p>
    </div>
    <a class="home-next-link" href="./guide/why-rendx">为什么是 Rendx <span aria-hidden="true">→</span></a>
  </div>

  <section class="home-section" aria-labelledby="editor">
    <h2 id="editor">编辑器是八个插件的一次组合</h2>
    <p>仓库里的图编辑器把图层、拖拽、连线、撤销放进同一个 <code>App</code>，是全部插件同时在场、被完整跑通的例子。源码在 <code>playground/basic/src/editor</code>，文档逐段说明它为什么这样接线。</p>
    <p><a href="./graph-editor">读图编辑器的实现 <span aria-hidden="true">↗</span></a> · <a href="https://weiliang0121.github.io/rendx/playground/basic/editor.html">在线打开编辑器 <span aria-hidden="true">↗</span></a> · <a href="./playground">查看 Playground <span aria-hidden="true">↗</span></a></p>
  </section>

  <section class="home-section" aria-labelledby="scope">
    <p class="home-eyebrow">SCOPE</p>
    <h2 id="scope">它不覆盖的部分</h2>
    <p>Rendx 只做 2D 绘制，后端有 Canvas 与 SVG 两种。超过万级节点、需要 WebGL 或滤镜时，换引擎比在这层硬优化更合适。引擎本体不是图表框架：没有声明式 spec，也不内置坐标系；图表能力在独立的 <code>rendx-chart-plugin</code> 里（标度、坐标系、mark 与 guide 都由它提供），引擎只负责把节点画出来。</p>
    <p>八个插件是可改的模板，不是产品功能：端口模型、边路由、对齐线这些约定由你决定，代价是首次接线需要自己完成。</p>
    <p><a href="./guide/why-rendx#什么情况下值得">读适用范围与代价 <span aria-hidden="true">↗</span></a></p>
  </section>
</div>
