#!/usr/bin/env node
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import prettier from 'prettier';

import { publicPackages } from './release/packages.mjs';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const DOCS_BASE = 'https://weiliang0121.github.io/rendx';
const REPO = 'https://github.com/weiliang0121/rendx';

const LICENSE = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');

// 修改此处后运行 pnpm build && pnpm readmes。常用入口由构建产物校验。
const PACKAGES = {
  '@weiliang0121/rendx-core': {
    usage: '`extent()` 返回最小值和最大值，`count()` 默认统计除 `null` 和 `undefined` 外的元素。坐标和渲染契约可通过 `import type` 引入。',
    summary: '供 Rendx 各包使用的基础类型，以及数组、分类、刻度和对象工具。',
    api: 'extent count ticks nice isNil',
    example: `import {ascending, extent, count, isNil} from '@weiliang0121/rendx-core';

extent([3, 1, 5]); // [1, 5]
[3, 1, 5].sort(ascending); // [1, 3, 5]
count([1, 2, null, 3]); // 3
isNil(undefined); // true`,
    docs: 'packages/core',
  },
  '@weiliang0121/rendx-bounding': {
    usage: '`set()` 改写当前实例。`expandPoint()`、`union()` 和 `intersection()` 返回新实例。判断交集是否有面积时读取 `empty`。',
    summary: '构建、扩展和变换轴对齐包围盒，并查询点或区域。',
    api: 'BoundingBox',
    example: `import {BoundingBox} from '@weiliang0121/rendx-bounding';

const box = new BoundingBox();
box.set(10, 20, 100, 50);
const expanded = box.expandPoint(200, 100);
expanded.toArray(); // [10, 20, 190, 80]`,
    docs: 'packages/bounding',
  },
  '@weiliang0121/rendx-path': {
    usage: '`Path` 依次追加绘图命令。开始一条独立路径前调用 `clear()`。`pathBBox()` 返回包含控制点的保守范围，结果为 `[minX, minY, maxX, maxY]` 或 `null`。',
    summary: '构建 SVG 路径，并从路径字符串计算包围盒。',
    api: 'Path pathBBox',
    example: `import {Path, pathBBox} from '@weiliang0121/rendx-path';

const path = new Path();
path.M(0, 0).L(100, 0).L(100, 100).Z();

const d = path.toString();
pathBBox(d); // 计算路径的包围盒`,
    docs: 'packages/path',
  },
  '@weiliang0121/rendx-ease': {
    usage: '按名称查找使用 `ease("inQuad")`，直接导入使用 `quadIn`。未注册的名称会回退到 `linear`。',
    summary: '使用具名函数或缓动名称，将归一化时间映射到动画进度。',
    api: 'ease easeMap bounceOut',
    example: `import {bounceOut, easeMap} from '@weiliang0121/rendx-ease';

easeMap.inQuad(0.5);
bounceOut(0.5);`,
    docs: 'packages/ease',
  },
  '@weiliang0121/rendx-curve': {
    usage: '默认从第一个点开始新路径。如果路径已到达首点，传入第三个参数 `false` 可以接续上一段。',
    summary: '使用直线、阶梯、样条或单调插值将点集写入路径。',
    api: 'curveMap linear cardinal catmullRom',
    dependencies: ['path'],
    example: `import {natural} from '@weiliang0121/rendx-curve';
import {Path} from '@weiliang0121/rendx-path';

const path = new Path();
natural(path, [[0, 0], [24, 40], [48, 16]]);
path.toString();`,
    docs: 'packages/curve',
  },
  '@weiliang0121/rendx-interpolate': {
    usage: '`lerp()` 允许外推。向量与矩阵插值器会复用结果，保存中间帧时请复制对应的值。',
    summary: '对数值、颜色、向量与仿射矩阵插值。',
    api: 'lerp interpolateColor interpolateMat2d',
    example: `import {interpolateColor, lerp} from '@weiliang0121/rendx-interpolate';

lerp(0, 100)(0.25); // 25
interpolateColor('#000000', '#ffffff')(0.5); // 中间灰`,
    docs: 'packages/interpolate',
  },
  '@weiliang0121/rendx-dom': {
    usage: '创建元素需要浏览器 DOM。`getTextBoundingBox()` 依赖 OffscreenCanvas，无法测量时返回 `null`。',
    summary: '创建和设置 DOM/SVG 元素，并估算、截断或测量文本。',
    api: 'createSvgEl setAttrs setStyles',
    example: `import {createSvgEl, setAttrs, setStyles} from '@weiliang0121/rendx-dom';

const circle = createSvgEl('circle');
setAttrs(circle, {cx: 50, cy: 50, r: 20, fill: '#0a0a0a'});
setStyles(circle, {'pointer-events': 'none'});`,
    docs: 'packages/dom',
  },
  '@weiliang0121/rendx-gradient': {
    usage: '跨后端复用归一化坐标时，传入 `region: [x, y, width, height]`。省略区域时，Canvas 使用当前坐标系，SVG 使用对象包围盒。',
    summary: '将渐变配置转换为 CanvasGradient 或 SVG 渐变元素。',
    api: 'createCanvasGradient createSVGGradient',
    dependencies: ['core'],
    example: `import {createSVGGradient} from '@weiliang0121/rendx-gradient';
import type {GradientOptions} from '@weiliang0121/rendx-core';

const options: GradientOptions = {
  id: 'neutral',
  type: 'linear',
  direction: [0, 0, 1, 0],
  stops: [[0, '#f5f5f5'], [1, '#171717']],
};
const gradient = createSVGGradient(options);`,
    docs: 'packages/gradient',
  },
  '@weiliang0121/rendx-canvas': {
    usage: '绘制尺寸使用 CSS 像素。需要管理节点、动画和命中时，用引擎创建 `App`，默认选择 Canvas 2D。',
    summary: '实现 Rendx 的 Canvas 2D 渲染后端。',
    api: 'CanvasRenderer',
    example: `import {CanvasRenderer} from '@weiliang0121/rendx-canvas';

const renderer = new CanvasRenderer({width: 800, height: 600});
renderer.setAttributes({fill: '#2563eb', stroke: '#111827', strokeWidth: 2});
renderer.rect(10, 20, 100, 50);
document.body.appendChild(renderer.el);`,
    docs: 'packages/canvas',
  },
  '@weiliang0121/rendx-svg': {
    usage: '连续绘制时，每帧先调用 `clear()`，再设置属性、绘制并调用 `flush()`。空帧也要收尾，才能移除前一帧的元素。',
    summary: '实现 Rendx 的 SVG 渲染后端，跨帧复用 SVG 元素。',
    api: 'SvgRenderer',
    example: `import {SvgRenderer} from '@weiliang0121/rendx-svg';

const renderer = new SvgRenderer({width: 800, height: 600});
renderer.clear();
renderer.setAttributes({fill: '#171717'});
renderer.circle(50, 60, 25);
renderer.flush();
document.body.appendChild(renderer.el);`,
    docs: 'packages/svg',
  },
  '@weiliang0121/rendx-shape': {
    usage: '几何函数向传入的 `Path` 追加命令。需要独立的路径字符串时可重新创建路径，或在下一次绘制前调用 `clear()`。',
    summary: '将基础形状、曲线、极坐标几何和符号写入 SVG 路径。',
    api: 'createShape createCircle createRect createSector',
    dependencies: ['path'],
    example: `import {Path} from '@weiliang0121/rendx-path';
import {createCircle, createRect} from '@weiliang0121/rendx-shape';

const path = new Path();
createCircle(path, {cx: 100, cy: 100, r: 40});
createRect(path, {x: 0, y: 0, width: 50, height: 30});`,
    docs: 'packages/shape',
  },
  '@weiliang0121/rendx-engine': {
    usage: '构造时传入 `renderer: "svg"` 可切换到 SVG。修改几何或样式后调用 `app.render()`，页面卸载时调用 `app.dispose()`。多图场景可按需启用 `lazyLayers`。',
    summary: '组织 2D 场景图、Canvas 2D 与 SVG 渲染、指针事件、动画及插件。',
    api: 'App Node Group Layer Scene TextShape',
    example: `import {App, Node} from '@weiliang0121/rendx-engine';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const rect = Node.create('rect', {fill: '#0066ff'});
rect.shape.from(100, 100, 200, 150);
app.scene.add(rect);

app.render();`,
    docs: 'guide/getting-started',
    related: [
      ['场景图、坐标与帧', 'guide/concepts'],
      ['App 参考', 'api/engine'],
    ],
  },
  '@weiliang0121/rendx-zoom-plugin': {
    usage: '滚轮缩放以指针位置为中心。平移与拖拽、框选共用指针锁，平移优先级最低。',
    summary: '通过滚轮和拖拽缩放、平移 Rendx 场景。',
    api: 'zoomPlugin',
    dependencies: ['engine'],
    example: `import {App, Node} from '@weiliang0121/rendx-engine';
import {zoomPlugin} from '@weiliang0121/rendx-zoom-plugin';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const node = Node.create('rect', {fill: '#2563eb'});
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();
app.use(zoomPlugin({minZoom: 0.25, maxZoom: 4}));`,
    docs: 'guide/plugins/zoom',
  },
  '@weiliang0121/rendx-drag-plugin': {
    usage: '示例只允许水平移动。需要直接拖动触屏上的画布内容时，在创建 App 时配置 `touchAction`，并处理手势取消。',
    summary: '为 Rendx 节点添加拖拽，并支持位置约束与多选联动。',
    api: 'dragPlugin applyConstraint snapToGrid',
    dependencies: ['engine'],
    example: `import {App, Node} from '@weiliang0121/rendx-engine';
import {dragPlugin} from '@weiliang0121/rendx-drag-plugin';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const node = Node.create('rect', {fill: '#2563eb'});
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

app.use(dragPlugin({constraint: {axis: 'x'}, threshold: 3}));`,
    docs: 'guide/plugins/drag',
  },
  '@weiliang0121/rendx-selection-plugin': {
    usage: '点击节点查看选框。接入图编辑器时，使用图元素的选择能力和目标解析器，把内部文字与背景映射到同一个选择目标。',
    summary: '为 Rendx 场景添加点选、多选、框选和悬停。',
    api: 'selectionPlugin getWorldBBox',
    dependencies: ['engine'],
    example: `import {App, Node} from '@weiliang0121/rendx-engine';
import {selectionPlugin} from '@weiliang0121/rendx-selection-plugin';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const node = Node.create('rect', {fill: '#2563eb'});
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

app.use(selectionPlugin({enableHover: true}));`,
    docs: 'guide/plugins/selection',
  },
  '@weiliang0121/rendx-connect-plugin': {
    usage: '从一个圆拖到另一个圆进行连线。要把连接保存为图元素，先注册边类型，再将类型名传入 `edgeType`。',
    summary: '为 Rendx 图元素添加连线，支持端口吸附、预览和图元素建边。',
    api: 'connectPlugin',
    dependencies: ['engine', 'graph-plugin'],
    example: `import {App, Node} from '@weiliang0121/rendx-engine';
import {connectPlugin} from '@weiliang0121/rendx-connect-plugin';
import {createNode, graphPlugin} from '@weiliang0121/rendx-graph-plugin';

const app = new App({width: 320, height: 180});
app.mount(document.getElementById('container')!);

const graph = graphPlugin();
app.use(graph);
graph.register('dot', createNode(({group}) => {
  const dot = Node.create('circle', {fill: '#2563eb'});
  dot.shape.from(0, 0, 16);
  group.add(dot);
}));
graph.add('dot', {id: 'a', x: 80, y: 90});
graph.add('dot', {id: 'b', x: 240, y: 90});

app.use(connectPlugin({snapRadius: 24}));
app.render();`,
    docs: 'guide/plugins/connect',
  },
  '@weiliang0121/rendx-graph-plugin': {
    usage: '为图元素分配稳定的 `id`。恢复快照前先注册用到的节点和边类型，恢复后按 ID 重新查询图元素。',
    summary: '注册节点与边的类型，管理图元素、依赖更新与序列化。',
    api: 'graphPlugin createNode createEdge',
    dependencies: ['engine'],
    example: `import {App, Node} from '@weiliang0121/rendx-engine';
import {createNode, graphPlugin} from '@weiliang0121/rendx-graph-plugin';
import type {NodeBase} from '@weiliang0121/rendx-graph-plugin';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

interface CardData extends NodeBase {
  title: string;
}

const card = createNode<CardData>((ctx, data) => {
  const text = Node.create('text', {fill: '#172554', fontSize: 16});
  text.shape.from(data.title, 0, 16);
  ctx.group.add(text);
});

const graph = graphPlugin();
app.use(graph);
graph.register('card', card);
graph.add('card', {id: 'c1', x: 24, y: 32, title: 'A'});
app.render();`,
    docs: 'packages/graph-plugin',
  },
  '@weiliang0121/rendx-grid-plugin': {
    usage: '点阵由独立的背景层绘制。它提供视觉参照，需要让节点吸附到格点时，在拖拽插件中配置约束。',
    summary: '在 Rendx 场景下绘制独立的点阵背景。',
    api: 'gridPlugin',
    dependencies: ['engine'],
    example: `import {App} from '@weiliang0121/rendx-engine';
import {gridPlugin} from '@weiliang0121/rendx-grid-plugin';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

app.use(gridPlugin());`,
    docs: 'packages/grid-plugin',
  },
  '@weiliang0121/rendx-history-plugin': {
    usage: '快照在操作前保存。频繁移动节点时可以只记录节点 ID 和起止位置。恢复快照后请重新查找节点。',
    summary: '用场景快照和可逆操作实现撤销与重做，支持按节点记录位移。',
    api: 'historyPlugin',
    dependencies: ['engine'],
    example: `import {App, Node} from '@weiliang0121/rendx-engine';
import {historyPlugin} from '@weiliang0121/rendx-history-plugin';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const node = Node.create('rect', {fill: '#2563eb'});
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

const history = historyPlugin({maxSteps: 50});
app.use(history);

history.push(); // 在修改场景之前保存快照
node.translate(160, 0);
app.render();
history.undo();`,
    docs: 'packages/history-plugin',
  },
  '@weiliang0121/rendx-minimap-plugin': {
    usage: '先挂载主画布，再安装缩略图插件。缩略图展示场景概览，主画布负责绘制实际节点。',
    summary: '绘制场景缩略图与当前视口。',
    api: 'minimapPlugin',
    dependencies: ['engine'],
    example: `import {App, Node} from '@weiliang0121/rendx-engine';
import {minimapPlugin} from '@weiliang0121/rendx-minimap-plugin';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const node = Node.create('rect', {fill: '#2563eb'});
node.shape.from(80, 80, 140, 72);
app.scene.add(node);
app.render();

app.use(minimapPlugin({width: 160, height: 110}));`,
    docs: 'packages/minimap-plugin',
  },
  '@weiliang0121/rendx-runtime': {
    summary: '为对话和报表管理多张图的版本、焦点与回放。支持把宿主结果表绑定为系列，按分类计算或变换数据，更新视图、导出 SVG 和释放资源。无运行时依赖。',
    api: 'createFigureRuntime replayFigures calculateSeries transformSeries createSeriesReferences createSeriesDataset readDatasetSchema mountView',
    example: `import { createFigureRuntime } from '@weiliang0121/rendx-runtime';

const figures = createFigureRuntime<{ mark: 'bar' | 'line'; days: string[] }>();
const first = figures.apply({ type: 'append', state: { mark: 'bar', days: ['周三', '周四'] } });
if (!first.ok) throw new Error(first.reason);

// 发问时记住目标，回复到达后用当时的版本提交。
const { target, state } = first.snapshot;
const result = figures.apply({ type: 'update', target, requireActive: true, state: { ...state, mark: 'line' } });
if (result.ok) console.log(result.snapshot.state);
else console.warn(result.reason);`,
    usage: '每个会话创建一个实例。用 `preview()` 预检，`apply()` 提交。旧版本会返回 `stale`，当前图保持不变。宿主保存成功事件，调用 `replayFigures()` 可重建状态。用 `calculateSeries()` 对指定范围内的数据求和、计算差值和占比或排名。用 `transformSeries()` 筛选、分组聚合、计算同比和环比、排序或截取，原数据保持不变。已有结果表用 `createSeriesDataset(schema, rows)` 建立快照，只把 `schema` 提供给模型。调用 `bind()` 校验版本和字段，保留宿主提供的所有行及原顺序。已有系列用 `createSeriesReferences()` 生成数据集、分类和系列 ID，在执行前核对引用。用 `mountView()` 挂载宿主提供的适配器，调用 `update()` 传入数据、尺寸或主题。移除视图时调用 `dispose()`。',
    docs: 'packages/runtime',
    related: [
      ['Agent 接入与导出', 'chart/agent-harness'],
      ['Playground 示例', 'playground'],
    ],
  },
  '@weiliang0121/rendx-mini-chart': {
    usage: '`update()` 接收完整配置并复用 SVG，`resize()` 调整尺寸。回收单元格时调用 `dispose()`。绘制二维码需要宿主提供编码后的模块矩阵。',
    summary: '为表格和指标卡片绘制无轴折线、柱状图、面积图、进度条、分段条、箱线图和二维码。更新时复用同一张 SVG。',
    api: 'createMiniChart',
    example: `import {createMiniChart} from '@weiliang0121/rendx-mini-chart';

const chart = createMiniChart(
  {width: 120, height: 24},
  {type: 'line', values: [4, 7, null, 6, 11, 13], domain: [0, 16], label: '最近六期订单数'},
);
document.body.append(chart.el);
chart.update({type: 'line', values: [7, null, 6, 11, 13, 15], domain: [0, 16], label: '最近六期订单数'});`,
    docs: 'packages/mini-chart',
  },
  '@weiliang0121/rendx-diagram': {
    usage: '流程图和架构图使用 `flowchart` 或 `graph`，时序图使用 `sequenceDiagram`。浏览器用 `renderDiagram()` 获取 SVG，在 Node.js 中可用 `createDiagram()` 构建场景。',
    summary: '将 Mermaid 架构图、流程图和时序图排版为可配置主题的 Rendx 配图。',
    api: 'createDiagram renderDiagram resolveDiagramTheme',
    example: `import {renderDiagram} from '@weiliang0121/rendx-diagram';

const svg = renderDiagram('flowchart LR\\nApp --> Scene --> Layer', {
  theme: {preset: 'light', colors: {primary: '#256d61'}},
});
document.body.append(svg);`,
    docs: 'packages/diagram',
  },
  '@weiliang0121/rendx-chart-plugin': {
    usage: '在宿主中接收 JSON 绘图请求时，用 `safeParseChartRequest()` 校验数据集、字段和尺寸。同一请求需要多种尺寸时，用 `prepareChartRequest()` 处理一次数据，再调用 `layout(size)` 分别排版。结果可交给 `chartFromSpec()` 或 `renderChartSVG()`。要在同一张图上改数据、图形或主题，用 `createChartSession()` 创建会话，调用 `session.safeUpdate()` 校验并应用更改。用 `createChartStream()` 接收分块到达的 NDJSON，按行创建和更新图表。',
    summary: '从表格数据绘制柱形、折线、热力图等。用分组柱图并排比较类别，用瀑布图跟踪收支与余额。支持数据变换、自动布局、分面和多图交互，可在 Node.js 导出 SVG，在浏览器导出 SVG 或 PNG。',
    api: 'chartFromSpec chartPlugin safeParseChartRequest prepareChartDataset prepareChartRequest createChartSession chartPatchSchema createChartStream chartStreamEventSchema applyChartTransforms renderChartSVG renderChartPNG',
    dependencies: ['engine'],
    example: `import {App} from '@weiliang0121/rendx-engine';
import {chartFromSpec} from '@weiliang0121/rendx-chart-plugin';

const app = new App({width: 480, height: 280});
app.mount(document.getElementById('container')!);

const chart = chartFromSpec({
  data: [{month: '一月', sales: 12}, {month: '二月', sales: 18}, {month: '三月', sales: 15}],
  plot: {x: 52, y: 20, width: 400, height: 220},
  key: 'month',
  mark: 'bar',
  channels: {x: 'month', y: 'sales'},
  guides: [{type: 'axis', axis: 'x'}, {type: 'axis', axis: 'y'}],
});

app.use(chart);
app.render();`,
    docs: 'chart/getting-started',
    related: [
      ['配置与组合', 'chart/configuration'],
      ['数据变换', 'chart/transforms'],
      ['Agent 接入与导出', 'chart/agent-harness'],
    ],
  },
};

const dirOf = (name) => name.slice('@weiliang0121/rendx-'.length);

const check = process.argv.includes('--check');
const published = publicPackages(ROOT).map(({ manifest }) => manifest.name);
if (published.length !== Object.keys(PACKAGES).length || published.some((name) => !Object.hasOwn(PACKAGES, name))) throw new Error('公开包清单与 README 模板不一致。');

const formatOptions = await prettier.resolveConfig(path.join(ROOT, 'README.md'));
const readmes = await Promise.all(
  Object.entries(PACKAGES).map(async ([name, meta]) => {
    const relativeDir = `packages/${dirOf(name)}`;
    const dir = path.join(ROOT, relativeDir);
    const entry = path.join(dir, 'dist', 'main.cjs');
    if (!fs.existsSync(entry)) throw new Error(`${name} 缺少构建产物。请先运行 pnpm build。`);

    for (const url of [meta.docs, ...(meta.related ?? []).map(([, url]) => url)]) {
      if (!fs.existsSync(path.join(ROOT, 'docs', url + '.md'))) throw new Error(`${name} 缺少文档 ${url}`);
    }
    const exports = require(entry);
    const api = meta.api.split(' ');
    const missing = api.filter((key) => !Object.hasOwn(exports, key));
    if (missing.length) throw new Error(`${name} 未导出：${missing.join('、')}`);

    const dependencies = (meta.dependencies ?? []).map((dep) => `@weiliang0121/rendx-${dep}`);
    const install = ['npm install', name, ...dependencies].join(' ');
    const sections = [`# ${name}`, '', meta.summary, '', '## 安装', '', '```bash', install, '```', ''];
    sections.push('## 用法', '');
    if (meta.example.includes('app.mount(')) sections.push('在浏览器页面中添加 `<div id="container"></div>`。', '');
    sections.push('```ts', meta.example, '```', '', meta.usage, '');

    sections.push('## 参考', '', `${api.map((key) => '`' + key + '`').join('、')}`, '', `- [使用文档](${DOCS_BASE}/${meta.docs}.html)`, ...(meta.related ?? []).map(([title, url]) => `- [${title}](${DOCS_BASE}/${url}.html)`), `- [源码](${REPO}/tree/main/${relativeDir}/src) · [维护指南](${REPO}/blob/main/${relativeDir}/AGENTS.md)`, `- [版本记录](${REPO}/blob/main/${relativeDir}/CHANGELOG.md)`, '', '## 许可证', '', '[MIT](./LICENSE)', '');
    const markdown = await prettier.format(sections.join('\n'), { ...formatOptions, parser: 'markdown' });
    return { dir, markdown };
  }),
);

for (const { dir, markdown } of readmes) {
  for (const [file, content] of [
    ['README.md', markdown],
    ['LICENSE', LICENSE],
  ]) {
    const target = path.join(dir, file);
    if (!check) fs.writeFileSync(target, content, 'utf8');
    else if (!fs.existsSync(target) || fs.readFileSync(target, 'utf8') !== content) throw new Error(`${target} 和模板不一致，请运行 pnpm readmes。`);
  }
}

console.log(`已${check ? '核对' : '生成'} ${readmes.length} 个包的 README.md 和 LICENSE。`);
