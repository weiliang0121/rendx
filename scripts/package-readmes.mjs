#!/usr/bin/env node
/**
 * 为每个包生成 README.md 与 LICENSE 副本。
 *
 * 为什么要生成而不是手写：21 个包的 README 只差「一句话 + 一个例子 + API 名单」，
 * 手写会写成 21 份会各自漂移的副本（这个仓库已经吃过一次亏：README 把图表层写成
 * 「骨架/重写中」，而它当时已经有 27 个示例）。这里把易漂移的部分交给脚本：
 *
 * - **API 名单从 `dist/main.cjs` 的导出里读**，所以它只可能等于真实导出，不可能手抄错；
 * - LICENSE 从根目录复制，版本与年份只有一处；
 * - 说明文字与示例放在下面的数据表里，仍然是人工写的，但要改就改一处。
 *
 * 用法：`pnpm build && node scripts/package-readmes.mjs`
 * 只写不检查：跑完之后 `git diff` 就是「README 与真实导出的差异」。
 */
import {createRequire} from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const DOCS_BASE = 'https://weiliang0121.github.io/rendx';
const REPO = 'https://github.com/weiliang0121/rendx';

const LICENSE = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');

/**
 * 每个包：一句话 + 用法示例 + 文档路径。
 *
 * 示例只用该包真实导出、且在本仓库里有调用点的 API。写不出来的就留空——
 * README 少一个例子不影响使用，编一个不存在的 API 会直接把人卡住。
 */
const PACKAGES = {
  '@weiliang0121/rendx-core': {
    summary: '基础类型与工具函数：数组、数学、判断、格式化、防抖节流。零依赖，其他所有包建在它上面。',
    example: `import {ascending, extent, count, isNil} from '@weiliang0121/rendx-core';

extent([3, 1, 5]); // [1, 5]
[3, 1, 5].sort(ascending); // [1, 3, 5]
count([1, 2, null, 3]); // 3：跳过 null / undefined
isNil(undefined); // true`,
    docs: 'packages/core',
  },
  '@weiliang0121/rendx-bounding': {
    summary: '包围盒：从矩形、点集构造，扩展、合并、命中，以及局部坐标与世界坐标互转。',
    example: `import {BoundingBox} from '@weiliang0121/rendx-bounding';

const box = new BoundingBox();
box.set(10, 20, 100, 50);
box.expandPoint(200, 100); // 把它自己撑到包含该点
box.toArray(); // [x, y, width, height]`,
    docs: 'packages/bounding',
  },
  '@weiliang0121/rendx-path': {
    summary: 'SVG 路径构建器与包围盒：链式拼路径，输出可直接交给渲染器或 `<path d>`。',
    example: `import {Path, pathBBox} from '@weiliang0121/rendx-path';

const path = new Path();
path.M(0, 0).L(100, 0).L(100, 100).Z();

const d = path.toString(); // "M0 0 L100 0 L100 100 Z "（实现里每条命令末尾带空格，不额外 trim）
pathBBox(d); // 解析回来算包围盒`,
    docs: 'packages/path',
  },
  '@weiliang0121/rendx-ease': {
    summary: '缓动曲线：10 个族各 3 个方向加 `linear`，共 31 条（`easeMap`）；也都能单独 import。',
    example: `import {bounceOut, easeMap} from '@weiliang0121/rendx-ease';

easeMap.quadIn(0.5); // 按名字取
bounceOut(0.5); // 直接 import；注意它不单调——回弹就是靠末尾那几下凹陷`,
    docs: 'packages/ease',
  },
  '@weiliang0121/rendx-curve': {
    summary: '折线转曲线的插值算法：linear / natural / basis / cardinal / monotone / step / bump，以及对应的 `curveMap` 查表。',
    docs: 'packages/curve',
  },
  '@weiliang0121/rendx-interpolate': {
    summary: '插值器：数值、颜色、向量、矩阵，以及旋转与角度归一的辅助函数。',
    example: `import {interpolateColor, lerp} from '@weiliang0121/rendx-interpolate';

lerp(0, 100, 0.25); // 25
interpolateColor('#000000', '#ffffff')(0.5); // 中间灰`,
    docs: 'packages/interpolate',
  },
  '@weiliang0121/rendx-dom': {
    summary: 'DOM / SVG 元素操作，以及不需要真实字体的文本尺寸估算。渲染器背后那一层。',
    example: `import {createSvgEl, setAttrs, setStyles} from '@weiliang0121/rendx-dom';

const circle = createSvgEl('circle');
setAttrs(circle, {cx: 50, cy: 50, r: 20, fill: '#0a0a0a'});
setStyles(circle, {'pointer-events': 'none'});`,
    docs: 'packages/dom',
  },
  '@weiliang0121/rendx-gradient': {
    summary: '渐变解析与生成：一份渐变描述同时产出 Canvas 的 `CanvasGradient` 和 SVG 的 `<linearGradient>`。',
    example: `import {createCanvasGradient, createSVGGradient} from '@weiliang0121/rendx-gradient';

const options = {
  type: 'linear',
  direction: [0, 0, 1, 0], // 左 → 右
  stops: [
    {offset: 0, color: '#f5f5f5'},
    {offset: 1, color: '#171717'},
  ],
};

createCanvasGradient(ctx, options);
createSVGGradient(options);`,
    docs: 'packages/gradient',
  },
  '@weiliang0121/rendx-canvas': {
    summary: 'Canvas2D 渲染器：实现 `IGraphicsRenderer`。属性名到 Canvas 状态的映射就在这一层。',
    example: `import {CanvasRenderer} from '@weiliang0121/rendx-canvas';

const renderer = new CanvasRenderer({width: 800, height: 600});
renderer.setAttributes({fill: '#171717', lineWidth: 2});
renderer.rect(10, 20, 100, 50); // 几何走参数，不走属性`,
    docs: 'packages/canvas',
  },
  '@weiliang0121/rendx-svg': {
    summary: 'SVG 渲染器：实现同一套 `IGraphicsRenderer`，输出真实 DOM，便于导出与调试。',
    example: `import {SvgRenderer} from '@weiliang0121/rendx-svg';

const renderer = new SvgRenderer({width: 800, height: 600});
renderer.setAttributes({fill: '#171717'});
renderer.circle(50, 60, 25);`,
    docs: 'packages/svg',
  },
  '@weiliang0121/rendx-shape': {
    summary: '形状生成器：圆、矩形、线、弧、扇形、面积、多边形与一组符号。多数几何最终都是路径。',
    example: `import {Path} from '@weiliang0121/rendx-path';
import {createCircle, createRect} from '@weiliang0121/rendx-shape';

const path = new Path();
createCircle(path, {cx: 100, cy: 100, r: 40});
createRect(path, {x: 0, y: 0, width: 50, height: 30});`,
    docs: 'packages/shape',
  },
  '@weiliang0121/rendx-engine': {
    summary: '场景图引擎：Scene / Layer / Group / Node、脏标记、世界矩阵、事件流、动画、插件协议。',
    example: `import {App, Node} from '@weiliang0121/rendx-engine';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const rect = Node.create('rect', {fill: '#0066ff'});
rect.shape.from(100, 100, 200, 150);
app.scene.add(rect);

app.render(); // 静态一帧
app.advance(16); // 推进时钟，返回这一帧有没有变`,
    docs: 'api/engine',
  },
  '@weiliang0121/rendx-zoom-plugin': {
    summary: '缩放与平移：滚轮 / 触控板 pinch / 空格拖拽，带焦点缩放与上下限。',
    example: `import {App} from '@weiliang0121/rendx-engine';
import {zoomPlugin} from '@weiliang0121/rendx-zoom-plugin';

const app = new App({width: 800, height: 600});
app.use(zoomPlugin({minZoom: 0.25, maxZoom: 4}));`,
    docs: 'plugins/zoom',
  },
  '@weiliang0121/rendx-drag-plugin': {
    summary: '节点拖拽：命中判定、约束与吸附，拖完把位移交回持有者。',
    example: `import {dragPlugin} from '@weiliang0121/rendx-drag-plugin';

// constraint 是 {axis: 'x' | 'y'} 这类声明；坐标吸附用 applyConstraint / snapToGrid 在
// 自己的 applyPosition 里算（它们是纯函数，收的是增量）
app.use(dragPlugin({constraint: {axis: 'x'}, threshold: 3}));`,
    docs: 'plugins/drag',
  },
  '@weiliang0121/rendx-selection-plugin': {
    summary: '选择与高亮：点选、Shift 多选、框选、悬停，overlay 可替换。',
    example: `import {selectionPlugin} from '@weiliang0121/rendx-selection-plugin';

app.use(selectionPlugin({enableHover: true}));`,
    docs: 'plugins/selection',
  },
  '@weiliang0121/rendx-connect-plugin': {
    summary: '连线交互：从端口拖出边，独占指针通道；可与 graph-plugin 协作生成边元素。',
    example: `import {connectPlugin} from '@weiliang0121/rendx-connect-plugin';

app.use(connectPlugin({edgeType: 'arrow', snapRadius: 24}));`,
    docs: 'plugins/connect',
  },
  '@weiliang0121/rendx-graph-plugin': {
    summary: '图元素管理：节点/边 CRUD、类型注册、依赖追踪、按名字查元素、序列化。',
    example: `import {createNode, graphPlugin} from '@weiliang0121/rendx-graph-plugin';

// createNode 收的是 render 函数（第二参数是这一行的数据，第三是图查询）
const Card = createNode<{title: string}>((ctx, data) => {
  // 把节点放进 ctx.group；返回的 Group 由 graph-plugin 负责挂载/回收
});

const graph = graphPlugin();
app.use(graph);
graph.register('card', Card); // 任意数据类型的定义都能注册，不必 as never
graph.add('card', {id: 'c1', x: 0, y: 0, title: 'A'});`,
    docs: 'packages/graph-plugin',
  },
  '@weiliang0121/rendx-grid-plugin': {
    summary: '网格背景：随缩放变化间距，画在内容下面。',
    example: `import {gridPlugin} from '@weiliang0121/rendx-grid-plugin';

app.use(gridPlugin());`,
    docs: 'packages/grid-plugin',
  },
  '@weiliang0121/rendx-history-plugin': {
    summary: '撤销 / 重做：接管 `toJSON` / `restoreFromJSON`，按操作记录快照栈。',
    example: `import {historyPlugin} from '@weiliang0121/rendx-history-plugin';

const history = historyPlugin({maxSteps: 50});
app.use(history);

history.push(); // 记一条快照（通常在改动之前调）
history.undo(); // 有东西可退时返回 true
history.redo();`,
    docs: 'packages/history-plugin',
  },
  '@weiliang0121/rendx-minimap-plugin': {
    summary: '小地图：缩略视口 + 当前可见区域框，点一下就能跳过去。',
    example: `import {minimapPlugin} from '@weiliang0121/rendx-minimap-plugin';

app.use(minimapPlugin());`,
    docs: 'packages/minimap-plugin',
  },
  '@weiliang0121/rendx-chart-plugin': {
    summary: '图表层：数据 → 标度 → 坐标系 → mark。8 种内置 mark、4 种 guide，直角与极坐标，过渡、分面、窗口、逻辑命中。',
    example: `import {App} from '@weiliang0121/rendx-engine';
import {barMark, bandScale, cartesian, chartPlugin, linearScale} from '@weiliang0121/rendx-chart-plugin';

const app = new App({width: 480, height: 320});
app.mount(document.getElementById('container')!);

const chart = chartPlugin({
  data: [{month: '一月', value: 12}],
  encoding: {x: 'month', y: 'value'},
  scales: {
    x: bandScale({domain: ['一月'], range: [0, 300]}),
    y: linearScale({domain: [0, 20], range: [100, 0]}),
  },
  coord: cartesian({x: 20, y: 10, width: 300, height: 100}),
  marks: [barMark], // barMark 已经是可用的 mark 实例；要改样式用 createBarMark({...})
});

app.use(chart);`,
    docs: 'chart/architecture',
  },
};

/** 包名 `@weiliang0121/rendx-<dir>` → `packages/<dir>` 的目录名 */
const dirOf = name => name.slice(name.indexOf('rendx-') + 'rendx-'.length);

/** 从构建产物里读真实导出名 —— 手写名单一定会和代码漂开 */
function exportsOf(name) {
  const entry = path.join(ROOT, 'packages', dirOf(name), 'dist', 'main.cjs');
  if (!fs.existsSync(entry)) return null;
  const mod = require(entry);
  return Object.keys(mod).sort();
}

/** 折成长行：README 不需要 200 行 API 清单，但也不该假装没有 */
function inlineList(names, limit = 60) {
  if (names.length <= limit) return names.join('、');
  return `${names.slice(0, limit).join('、')} 等 ${names.length} 个`;
}

const written = [];
for (const [name, meta] of Object.entries(PACKAGES)) {
  const dir = path.join(ROOT, 'packages', dirOf(name));
  if (!fs.existsSync(dir)) {
    console.error(`跳过 ${name}：没有对应目录`);
    continue;
  }

  const exported = exportsOf(name);
  const sections = [`# ${name}`, '', meta.summary, '', '## 安装', '', '```bash', `npm install ${name}`, '```', ''];

  if (meta.example) {
    sections.push('## 用法', '', '```typescript', meta.example, '```', '');
  }

  if (exported) {
    sections.push('## 导出', '', inlineList(exported), '');
  }

  sections.push(
    '## 文档',
    '',
    `- 在线文档：<${DOCS_BASE}/${meta.docs}.html>`,
    `- 包级 API 与架构说明：[\`packages/${dirOf(name)}/AGENTS.md\`](${REPO}/blob/main/packages/${dirOf(name)}/AGENTS.md)`,
    `- 源码：<${REPO}/tree/main/packages/${dirOf(name)}>`,
    '',
    '## License',
    '',
    'MIT © wei.liang',
    '',
  );

  fs.writeFileSync(path.join(dir, 'README.md'), sections.join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, 'LICENSE'), LICENSE, 'utf8');
  written.push(name);
}

console.log(`写入 ${written.length} 个包的 README.md + LICENSE`);
console.log(written.join(' '));

const missing = Object.keys(PACKAGES).filter(name => exportsOf(name) === null);
if (missing.length > 0) {
  console.error(`\n这些包没有 dist 产物，README 里因此没有导出名单：${missing.join('、')}`);
  console.error('先跑 pnpm build 再重新生成。');
  process.exit(1);
}
