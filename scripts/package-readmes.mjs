#!/usr/bin/env node
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import prettier from 'prettier';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const DOCS_BASE = 'https://weiliang0121.github.io/rendx';
const REPO = 'https://github.com/weiliang0121/rendx';

const LICENSE = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');

// 修改此处后运行 pnpm build && pnpm readmes。常用入口由构建产物校验。
const PACKAGES = {
  '@weiliang0121/rendx-core': {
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
    summary: '构建、扩展和变换轴对齐包围盒，并查询点或区域。',
    api: 'BoundingBox',
    example: `import {BoundingBox} from '@weiliang0121/rendx-bounding';

const box = new BoundingBox();
box.set(10, 20, 100, 50);
box.expandPoint(200, 100); // 扩展包围盒以包含该点
box.toArray(); // [x, y, width, height]`,
    docs: 'packages/bounding',
  },
  '@weiliang0121/rendx-path': {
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
    summary: '使用具名函数或缓动名称，将归一化时间映射到动画进度。',
    api: 'ease easeMap bounceOut',
    example: `import {bounceOut, easeMap} from '@weiliang0121/rendx-ease';

easeMap.inQuad(0.5);
bounceOut(0.5);`,
    docs: 'packages/ease',
  },
  '@weiliang0121/rendx-curve': {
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
    summary: '对数值、颜色、向量与仿射矩阵插值。',
    api: 'lerp interpolateColor interpolateMat2d',
    example: `import {interpolateColor, lerp} from '@weiliang0121/rendx-interpolate';

lerp(0, 100)(0.25); // 25
interpolateColor('#000000', '#ffffff')(0.5); // 中间灰`,
    docs: 'packages/interpolate',
  },
  '@weiliang0121/rendx-dom': {
    summary: '创建和设置 DOM/SVG 元素，并估算、截断或测量文本。',
    api: 'createSvgEl setAttrs setStyles',
    example: `import {createSvgEl, setAttrs, setStyles} from '@weiliang0121/rendx-dom';

const circle = createSvgEl('circle');
setAttrs(circle, {cx: 50, cy: 50, r: 20, fill: '#0a0a0a'});
setStyles(circle, {'pointer-events': 'none'});`,
    docs: 'packages/dom',
  },
  '@weiliang0121/rendx-gradient': {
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
    summary: '实现 Rendx 的 SVG 渲染后端，跨帧复用 SVG 元素。',
    api: 'SvgRenderer',
    example: `import {SvgRenderer} from '@weiliang0121/rendx-svg';

const renderer = new SvgRenderer({width: 800, height: 600});
renderer.setAttributes({fill: '#171717'});
renderer.circle(50, 60, 25);
renderer.flush();
document.body.appendChild(renderer.el);`,
    docs: 'packages/svg',
  },
  '@weiliang0121/rendx-shape': {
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
    summary: '组织 2D 场景图、Canvas 2D 与 SVG 渲染、指针事件、动画及插件。',
    api: 'App Node Group Layer Scene',
    example: `import {App, Node} from '@weiliang0121/rendx-engine';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const rect = Node.create('rect', {fill: '#0066ff'});
rect.shape.from(100, 100, 200, 150);
app.scene.add(rect);

app.render();`,
    docs: 'guide/getting-started',
  },
  '@weiliang0121/rendx-zoom-plugin': {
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
  '@weiliang0121/rendx-mini-chart': {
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
    summary: '用数据和字段声明图表，支持数据集引用、自动布局、主题、分面与多图交互。可在 Node.js 导出 SVG，在浏览器导出 SVG 或 PNG。',
    api: 'chartFromSpec compileChartSpec chartPlugin parseChartRequest safeParseChartRequest chartRequestSchema prepareChartDataset fitChartSpec parseChartSpec safeParseChartSpec chartSpecSchema resolveChartTheme renderChartSVG renderChartCanvas renderChartPNG',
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
  },
};

const dirOf = (name) => name.slice('@weiliang0121/rendx-'.length);

const formatOptions = await prettier.resolveConfig(path.join(ROOT, 'README.md'));
const readmes = await Promise.all(
  Object.entries(PACKAGES).map(async ([name, meta]) => {
    const relativeDir = `packages/${dirOf(name)}`;
    const dir = path.join(ROOT, relativeDir);
    const entry = path.join(dir, 'dist', 'main.cjs');
    if (!fs.existsSync(entry)) throw new Error(`${name} 缺少构建产物。请先运行 pnpm build。`);

    const exports = require(entry);
    const api = meta.api.split(' ');
    const missing = api.filter((key) => !Object.hasOwn(exports, key));
    if (missing.length) throw new Error(`${name} 未导出：${missing.join('、')}`);

    const dependencies = (meta.dependencies ?? []).map((dep) => `@weiliang0121/rendx-${dep}`);
    const install = ['npm install', name, ...dependencies].join(' ');
    const sections = [`# ${name}`, '', meta.summary, '', '## 安装', '', '```bash', install, '```', ''];
    sections.push('## 用法', '');
    if (meta.example.includes('app.mount(')) sections.push('在浏览器页面中添加 `<div id="container"></div>`。', '');
    sections.push('```ts', meta.example, '```', '');

    sections.push('## 参考', '', `常用入口为 ${api.map((key) => '`' + key + '`').join('、')}。`, '', `- [使用文档](${DOCS_BASE}/${meta.docs}.html)`, `- [源码与维护指南](${REPO}/tree/main/${relativeDir})`, `- [版本记录](${REPO}/blob/main/${relativeDir}/CHANGELOG.md)`, '', '## 许可证', '', '[MIT](./LICENSE)', '');
    const markdown = await prettier.format(sections.join('\n'), { ...formatOptions, parser: 'markdown' });
    return { dir, markdown };
  }),
);

for (const { dir, markdown } of readmes) {
  fs.writeFileSync(path.join(dir, 'README.md'), markdown, 'utf8');
  fs.writeFileSync(path.join(dir, 'LICENSE'), LICENSE, 'utf8');
}

console.log(`已生成 ${readmes.length} 个包的 README.md 和 LICENSE。`);
