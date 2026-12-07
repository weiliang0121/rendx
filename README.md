# Rendx

<p align="center">
  <strong>轻量、高效的 2D 可视化渲染引擎</strong>
</p>

<p align="center">
  基于 TypeScript 构建，支持 Canvas2D 和 SVG 双渲染后端
</p>

<p align="center">
  <a href="https://github.com/weiliang0121/rendx/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License"></a>
  <a href="https://github.com/weiliang0121/rendx"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg" alt="PRs Welcome"></a>
</p>

---

## 特性

- 🎨 **双渲染后端** — Canvas2D + SVG，统一接口无缝切换
- 🌳 **场景图引擎** — Scene → Layer → Group → Node 层级结构，脏标记按需重绘
- ⚡ **高性能** — 多 Canvas 分层渲染、视口裁剪、Z 排序缓存
- 🎬 **动画系统** — 几何变换 / 属性 / 裁剪 / 弧线 / 扇形 5 种动画，31 种缓动曲线（`easeMap`）
- 🖱️ **事件系统** — 完整 W3C 三阶段事件流（capture → target → bubble）
- 📦 **Monorepo** — 21 个包分层架构，按需引用，Tree-shakable
- 🔌 **插件化** — Graph / Selection / Drag / Connect / Grid / History / Minimap / Zoom 八大内置插件
- 🖱️ **选框交互** — 点击选中、Shift 多选、框选、悬停高亮、命中委托、自定义 overlay
- 📊 **图数据管理** — Node/Edge 生命周期、类型注册、依赖追踪、序列化/反序列化
- 💾 **序列化** — toJSON / fromJSON 场景持久化
- 📈 **图表层** — `rendx-chart-plugin`：`scale` / `coord` / `mark` 三个契约，8 种内置 mark、4 种 guide、直角与极坐标、过渡与分面

## 快速开始

```bash
npm install @weiliang0121/rendx-engine
```

所有包都发布在 `@weiliang0121` scope 下，包名是 `@weiliang0121/rendx-<name>`；下文为了好读简称 `rendx-<name>`。
早期版本曾以不带 scope 的 `rendx-*` 发布，那些包不再更新，升级时把 import 与依赖里的包名换成带 scope 的即可。

```typescript
import {App, Node} from '@weiliang0121/rendx-engine';

const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

const circle = Node.create('circle', {fill: '#ff0000', stroke: '#333'});
circle.shape.from(400, 300, 50);
app.scene.add(circle);

const rect = Node.create('rect', {fill: '#0066ff', opacity: 0.8});
rect.shape.from(100, 100, 200, 150);
app.scene.add(rect);

app.render();
```

## 包架构

```
Layer 0 (零依赖)
├── rendx-core         基础类型 + 工具函数
├── rendx-bounding     包围盒计算
├── rendx-path         SVG 路径构建器
└── rendx-ease         缓动函数

Layer 1
├── rendx-dom          DOM/SVG 元素操作
└── rendx-curve        曲线插值算法

Layer 2
├── rendx-interpolate  插值器（数值、颜色、向量、矩阵）
├── rendx-shape        形状生成器
└── rendx-gradient     渐变解析与生成

Layer 3
├── rendx-canvas       Canvas2D 渲染器
└── rendx-svg          SVG 渲染器

Layer 4
└── rendx-engine       场景图引擎

插件
├── rendx-graph-plugin      图元素生命周期管理
├── rendx-selection-plugin  选框交互
├── rendx-drag-plugin       节点拖拽
├── rendx-connect-plugin    端口连线
├── rendx-grid-plugin       网格背景
├── rendx-history-plugin    撤销/重做
├── rendx-minimap-plugin    小地图导航
└── rendx-zoom-plugin       缩放/平移视口

图表
└── rendx-chart-plugin      标度 / 坐标系 / mark / guide / 交互（依赖 engine）
```

## 文档

- 📖 [在线文档](https://weiliang0121.github.io/rendx/)
- 🎮 [Playground](https://weiliang0121.github.io/rendx/playground/)

## 开发

需要 Node.js ≥ 22.18 与 pnpm ≥ 10（`packageManager` 已锁定 pnpm 10.34）。

```bash
pnpm install            # 安装依赖
pnpm build              # 构建所有包
pnpm typecheck          # 根 tsc：源码 + 每个包的 tests + bench + playground 配置
pnpm test               # 运行测试（happy-dom）
pnpm test:pixel         # 像素测试（真实 Chromium，Canvas 与 SVG）
pnpm test:coverage      # 覆盖率（所有包的源码，不只 engine）
pnpm coverage:packages  # 上一步之后：按包列覆盖率，最薄弱的排最前
pnpm bench              # 运行基准（空后端）
pnpm bench:real         # 真实后端基准（Chromium）
pnpm lint               # 代码检查
pnpm format             # 格式化
pnpm format:check       # 格式检查（CI 也跑；`--write` 之前先用它看差异）
```

## 技术栈

- **语言**: TypeScript 6.0 (strict 模式)
- **构建**: tsup 9 (ESM + CJS + DTS)
- **编排**: Turborepo 2
- **包管理**: pnpm 10 workspace
- **测试/基准**: Vitest 5
- **代码质量**: ESLint 10 + Prettier 3
- **版本管理**: Changesets
- **提交规范**: commitlint + husky + Conventional Commits

## License

[MIT](./LICENSE) © wei.liang
