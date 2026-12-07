# Rendx - 2D 可视化渲染引擎

## 项目概述

Rendx 是一个基于 TypeScript 的 2D 可视化渲染引擎，采用 pnpm monorepo 架构。它提供从底层数学运算、形状生成到完整场景图管理的全栈 2D 渲染能力，同时支持 Canvas2D 和 SVG 两种渲染后端。

## 技术栈

- **语言**: TypeScript 6.0+（strict 模式）
- **运行环境**: Node ≥ 22.18（tsup 9 / vitest 5 / changesets 3 共同的下限）
- **构建**: tsup 9（ESM + CJS 双格式输出 + DTS 生成）
- **编排**: Turborepo 2（并行构建、缓存）
- **包管理**: pnpm 10 workspace（`packageManager` 锁定 10.34）
- **测试/基准**: Vitest 5（happy-dom 环境）
- **代码质量**: ESLint 10（flat config）、Prettier 3.10
- **提交规范**: commitlint + husky + Conventional Commits
- **版本管理**: Changesets
- **关键依赖**: gl-matrix（矩阵/向量运算）、eventemitter3（事件系统）

## 包架构（依赖层级）

```
Layer 0 (零依赖)
├── rendx-core         基础类型定义 + 工具函数集合
├── rendx-bounding     包围盒计算
├── rendx-path         SVG 路径构建器
└── rendx-ease         缓动函数

Layer 1 (仅依赖 Layer 0)
├── rendx-dom          DOM/SVG 元素操作
├── rendx-curve        曲线插值算法

Layer 2 (依赖 Layer 0-1)
├── rendx-interpolate  插值器（数值、颜色、向量、矩阵）
├── rendx-shape        形状生成器
└── rendx-gradient     渐变解析与生成

Layer 3 (依赖 Layer 0-2)
├── rendx-canvas       Canvas2D 渲染器实现
└── rendx-svg          SVG 渲染器实现

Layer 4 (顶层)
└── rendx-engine       场景图引擎（整合所有包）

插件
├── rendx-connect-plugin    连线交互插件
├── rendx-drag-plugin       拖拽交互插件
├── rendx-graph-plugin      图元素生命周期管理插件
├── rendx-grid-plugin       网格插件
├── rendx-history-plugin    历史记录插件
├── rendx-minimap-plugin    小地图插件
├── rendx-selection-plugin  选框交互插件
└── rendx-zoom-plugin       画布缩放平移插件

图表（依赖 engine）
└── rendx-chart-plugin      数据 → 标度 → 坐标系 → mark：8 种内置 mark、4 种 guide、直角/极坐标、过渡与分面
```

共 21 个包。图表层里 scale / coord / mark 是三个契约；插件只负责数据域、标度与每帧编排，
渲染仍然走 engine 的层与节点。图表的五个层是插件自己声明的（`grid / marks / labels / guides / overlay`，
实际 index 1–5，0 被 `default` 占着），engine 本身只有 `default` 与 `__event__` 两层。

## 快速上手

```typescript
import {App, Node} from '@weiliang0121/rendx-engine';

// 1. 创建引擎
const app = new App({width: 800, height: 600});
app.mount(document.getElementById('container')!);

// 2. 创建图形节点（形状的几何一律走 from()：它会自己标脏，包围盒也随之重算）
const circle = Node.create('circle', {fill: '#ff0000', stroke: '#333'});
circle.shape.from(400, 300, 50); // cx, cy, r

const rect = Node.create('rect', {fill: '#0066ff', opacity: 0.8});
rect.shape.from(100, 100, 200, 150); // x, y, width, height

// 3. 添加到场景。`Scene.add()` 只接一个参数：节点一律落到 default 层，插不了位置
app.scene.add(rect);
app.scene.add(circle); // 追加到 default 层末尾，画在 rect 之上
// 要控制同一层里的绘制顺序，得拿层或分组来 add(child, index)（Layer 继承自 Graphics）
app.getLayer('default')!.add(circle, 0); // 把 circle 挪到 rect 之前（先画，压在下层）

// 4. 渲染
app.render(); // 静态渲染一帧

// 5. 逐帧：advance(time) 推进时钟，返回「是否还需要下一帧」
//    任一脏层、onFrame 回调返回 true、或这一帧里又有人 requestRender()，三者都算。
//    onFrame 的回调拿到的是毫秒时间戳（不是对象）；返回 true 表示「还有事没做完」，
//    这一帧结束后 rAF 链会继续——哪怕没有任何层变脏
const stop = app.onFrame(time => {
  const frame = Math.floor(time / 16);
  return frame % 60 !== 0; // 需要时就继续
});
app.advance(16);
stop(); // 注销钩子

// 6. 裁剪与导出。clip() 收的是一张路径（`ClipPath = {id, path}`），不是矩形对象
rect.attrs.clip({id: 'clip-a', path: 'M0 0 H400 V300 H0 Z'});
rect.attrs.unclip(); // 取消裁剪
const png = app.toCanvas(); // 按源位图尺寸合成（含 devicePixelRatio）；SVG 后端会报错
const json = app.toJSON(); // 快照：不含插件自己声明的层
app.restoreFromJSON(json); // 恢复；有反序列化能力的插件会接管
```

## 核心设计模式

### 1. 路径即核心 (Path-Centric)

所有几何形状（circle、rect、sector、area 等）最终都通过 `Path` 类生成 SVG 路径字符串。渲染器通过 `path(d: string)` 方法统一消费路径数据。

### 2. 接口驱动的渲染器 (Interface-Driven Renderer)

`IGraphicsRenderer` 接口定义了标准渲染 API：save/restore、translate/rotate/scale/setTransform、setAttributes、rect/line/circle/text/path/image 六种绘制方法，以及 clipPath / gradient；Canvas 和 SVG 各自实现该接口。

### 3. 场景图模式 (Scene Graph)

`Graphics → Group/Layer → Scene → Node` 层级结构，支持树形遍历、脏标记更新、世界矩阵传播、多 Canvas 分层渲染。

### 4. Transform 动画系统

`GraphicsTransform`（几何变换动画）、`AttributeTransform`（属性动画）、`ClipBoxTransform`（裁剪动画）通过 fluent API 配置 `duration/delay/easing`，在每帧 `tick()` 时进行插值。

### 5. 事件委托系统

模拟 DOM 事件流的三阶段模型（capture → target → bubble），包含 enter/leave/over/out 的模拟事件合成。

## 每个包的详细 API 文档

各包目录下的 `AGENTS.md` 文件包含完整的 API 参考和架构细节：

| 包                     | 文档位置                              |
| ---------------------- | ------------------------------------- |
| rendx-engine           | `packages/engine/AGENTS.md`           |
| rendx-core             | `packages/core/AGENTS.md`             |
| rendx-bounding         | `packages/bounding/AGENTS.md`         |
| rendx-path             | `packages/path/AGENTS.md`             |
| rendx-shape            | `packages/shape/AGENTS.md`            |
| rendx-ease             | `packages/ease/AGENTS.md`             |
| rendx-curve            | `packages/curve/AGENTS.md`            |
| rendx-interpolate      | `packages/interpolate/AGENTS.md`      |
| rendx-canvas           | `packages/canvas/AGENTS.md`           |
| rendx-svg              | `packages/svg/AGENTS.md`              |
| rendx-gradient         | `packages/gradient/AGENTS.md`         |
| rendx-dom              | `packages/dom/AGENTS.md`              |
| rendx-connect-plugin   | `packages/connect-plugin/AGENTS.md`   |
| rendx-drag-plugin      | `packages/drag-plugin/AGENTS.md`      |
| rendx-graph-plugin     | `packages/graph-plugin/AGENTS.md`     |
| rendx-grid-plugin      | `packages/grid-plugin/AGENTS.md`      |
| rendx-history-plugin   | `packages/history-plugin/AGENTS.md`   |
| rendx-minimap-plugin   | `packages/minimap-plugin/AGENTS.md`   |
| rendx-selection-plugin | `packages/selection-plugin/AGENTS.md` |
| rendx-zoom-plugin      | `packages/zoom-plugin/AGENTS.md`      |
| rendx-chart-plugin     | `packages/chart-plugin/AGENTS.md`     |

图表层还有自己的文档区（与 API 文档分开）：`docs/chart/architecture.md`（架构与取舍）、
`boundaries.md`（已知边界）、`custom.md`（自定义 mark / guide）、`palette.md`（色卡）。

## 跨插件互斥（Cross-Plugin Mutual Exclusion）

交互类插件（selection、drag、connect）共享同一套 pointer 事件流，存在操作冲突。通过 **InteractionManager** 提供的通道锁机制进行协调，并保留 **State 软感知** 作为向后兼容 fallback。

### InteractionManager（推荐）

`app.interaction` 提供结构化的插件协调机制：

- **通道锁**：`pointer-exclusive` 通道，同一时刻只有一个插件可持有锁
- **优先级抢占**：按注册优先级决定谁可以获取锁（chart=25（仅在配了刷选时注册）> connect=15 > drag=10 > selection=5）
- **Trait 提供者**：通过 `registerTraitProvider` 回调查询 Graphics 的能力特征（`draggable`、`selectable`、`connectable`）

#### 通道锁协议

```typescript
// install 时注册
app.interaction.register('drag', {channels: ['pointer-exclusive'], priority: 10});

// 事件入口检查
if (app.interaction.isLockedByOther('pointer-exclusive', 'drag')) return;

// 操作开始时获取锁
app.interaction.acquire('pointer-exclusive', 'drag');

// 操作结束时释放锁
app.interaction.release('pointer-exclusive', 'drag');

// dispose 时注销
app.interaction.unregister('drag');
```

#### Element Traits 协议

`graph-plugin` 注册 `TraitProvider`，根据元素定义中的 `traits` 字段返回能力特征。其他插件通过 `app.interaction.queryTraits(target)` 查询，避免硬编码 filter。

**内置 Trait**:

| Trait             | Node 默认 | Edge 默认 | 说明                   |
| ----------------- | --------- | --------- | ---------------------- |
| `draggable`       | `true`    | `false`   | 是否可拖拽             |
| `selectable`      | `true`    | `true`    | 是否可选中             |
| `connectable`     | `true`    | `false`   | 是否可作为连线端点     |
| `deletable`       | `true`    | `true`    | 是否可删除             |
| `positionDerived` | `false`   | `true`    | 位置是否由其他元素决定 |

用户在定义元素时可覆盖默认值：

```typescript
createNode({
  render: g => {
    /* ... */
  },
  traits: {draggable: false, connectable: false},
});
```

### State 软感知（兼容 fallback）

- 每个交互插件仍在 `state[]` 中声明自己的忙碌状态（如 `drag:dragging`、`connect:connecting`）
- `selection-plugin` 在 InteractionManager 检查之后，额外 fallback 读取 state key
- 对应插件未安装时 key 并未声明，`getState()` 返回 `undefined`（读取不抛错），`=== true` 判定后自然视为 false；未声明的 key 只在 `setState()` 写入时抛错

### 感知关系图

```
connect-plugin ──acquire('pointer-exclusive')──→ selection-plugin（通道锁屏蔽 click/hover/marquee）
drag-plugin    ──acquire('pointer-exclusive')──→ selection-plugin（通道锁屏蔽 click/hover/marquee）
drag-plugin    ──acquire('pointer-exclusive')──→ connect-plugin  （通道锁屏蔽连线触发）
drag-plugin    ──读取 selection:selected      ──→ selection-plugin （多选联动拖拽）
drag-plugin    ──调用 refreshOverlay()        ──→ selection-plugin （拖拽后刷新选框）
graph-plugin   ──registerTraitProvider()      ──→ drag/selection/connect（元素 trait 查询）
```

### 设计约束

1. **通道锁优先**：插件间互斥优先通过 `InteractionManager` 通道锁协调
2. **fallback 兼容**：selection-plugin 保留旧版 state 软感知，兼容未适配的第三方插件
3. **无硬依赖**：跨插件读取都留了缺失兜底——state 读取包在 try/catch 里，插件实例用 `getPlugin()` 探测，缺了就静默降级
4. **入口守卫**：互斥检查统一放在事件回调的第一行，不散布在逻辑中间
5. **Trait 声明式**：元素能力通过 `traits` 字段声明，不在 filter 函数中硬编码

各插件 `AGENTS.md` 的「跨插件互斥」章节有具体实现细节。详见 `packages/engine/AGENTS.md` 中 `interaction.ts` 章节。

## 编码规范

### 命名

- 包名：`@weiliang0121/rendx-<name>`，全小写（npm 上都在 `@weiliang0121` scope 下；文档正文里简称 `rendx-<name>`，import 与安装命令必须写全名）；核心与渲染包不带连字符（`rendx-engine`、`rendx-canvas`），插件包统一加 `-plugin` 后缀（`rendx-drag-plugin`、`rendx-chart-plugin`）
- 类名：PascalCase（`BoundingBox`、`CircleShape`）
- 函数名：camelCase（`createCircle`、`interpolateColor`）
- 工厂函数：`create` 前缀（`createShape`、`createLine`）
- 私有字段：ES2022 `#` 语法（`#translate`、`#path`）。例外：每节点每帧都要读的热字段用 TS `private _x`——构建目标是 ES2020，`#x` 会被降级成 WeakMap 查找
- 常量：UPPER_SNAKE_CASE（`POINTERENTER`、`DEFAULT_SIZE`）

### 模块组织

- 每个包入口为 `src/main.ts`，通过 `export * from './xxx'` 聚合导出
- 依赖用完整包名 `@weiliang0121/rendx-<name>` 引用同仓库包（`workspace:^`）
- 外部类型导入使用 `import type` 语法
- 不使用 default export

### TypeScript

- 严格模式（strict: true）
- 目标: ES2020
- 模块解析: bundler
- 接口优先于 type alias（对外 API）
- 使用 `interface` 定义选项（`CircleOptions`、`RendererConfig`）

### 构建输出

- 入口: `src/main.ts`
- 输出: `dist/main.js`（ESM）、`dist/main.cjs`（CJS）、`dist/main.d.ts`（类型）
- 外部依赖: 所有 `@weiliang0121/rendx-*` 包在 tsup 中标记为 external

## 常用命令

```bash
pnpm install              # 安装依赖
pnpm build                # 构建所有包（Turborepo 并行）
pnpm typecheck            # 根 tsc：packages 源码 + 每个包的 tests + bench + playground 配置
pnpm lint                 # ESLint 检查
pnpm format               # Prettier 格式化
pnpm format:check         # 格式检查（CI 也跑）
pnpm test                 # 运行测试（happy-dom，渲染器 mock）
pnpm test:pixel           # 像素测试（真实 Chromium：Canvas 与 SVG 两个后端）
pnpm bench:real           # 真实后端基准（Chromium：整帧 / 命中）
pnpm test:coverage        # 覆盖率（所有包的源码，不只 engine）
pnpm coverage:packages    # 上一步之后：按包列覆盖率，最薄弱的排最前
pnpm changeset            # 创建变更集
pnpm changeset version    # 更新版本号
pnpm release:check        # 发布前检查：打 tarball，在仓库外装一遍、ESM / CJS 各引一遍
```

**测试、基准与类型检查都读源码**：`vitest.config.ts` / `vitest.bench.config.ts` / `tsconfig.typecheck.json`
把 `rendx-*` 解析到 `packages/<name>/src/main.ts`，改完直接跑，不需要先 build。
只有 `pnpm --filter rendx-playground typecheck` 和发布看的是 `dist`。
CI 的顺序是 build → lint → typecheck → format:check → test → test:pixel → coverage。

**两层测试**：`pnpm test` 跑在 happy-dom 里，渲染器是 mock 的，测的是「调没调、什么时候调」；
`pnpm test:pixel` 跑在真实 Chromium 里（`pixel/*.pixel.test.ts`），断言位图上某个点的颜色，测的是「画得对不对」。
改渲染后端、包围盒、命中、可见性这类东西，两层都要过。首次运行先 `pnpm exec playwright install chromium --only-shell`。

## 关键类型

```typescript
type GF = (...args: any[]) => any; // 通用函数类型
type AO = {[key: string]: any}; // 通用对象类型
type Point = [number, number]; // 2D 坐标点
type Vec2 = [number, number]; // 2D 向量
type Mat2d = [number, number, number, number, number, number]; // 2D 仿射矩阵
type Size = {width: number; height: number}; // 尺寸
type RGBA = [number, number, number, number]; // 颜色
```

## 开发注意事项

1. **依赖层级**：添加包间依赖时严格遵循层级关系，不可产生循环依赖
2. **外部化**：tsup 配置中所有 `rendx-*` 包均为 external，不会被 bundle 进输出
3. **gl-matrix**：矩阵/向量运算统一使用 gl-matrix，不要引入其他数学库
4. **浏览器 API**：`OffscreenCanvas`、`Path2D`、`requestAnimationFrame` 等 API 不可在 Node.js 环境使用，需注意 SSR 兼容
5. **渲染器无状态**：`IGraphicsRenderer` 实现应保持渲染调用的无副作用性（除 DOM 操作外）
6. **脏标记**：场景图通过 `dirty`/`needUpdate`/`worldMatrixNeedUpdate` 三级脏标记控制更新粒度
