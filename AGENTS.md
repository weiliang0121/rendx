# Rendx 仓库维护指南

Rendx 以场景图组织 2D 绘制、动画和交互，支持 Canvas 2D 和 SVG。先读目标包的 `AGENTS.md`，再从 `src/main.ts` 核对公开导出、实现和测试。产品用法见 [README](./README.md#阅读路线)，阶段进度见[路线图](./maintenance/roadmap.md)。Node.js 下限和 pnpm 版本以根 `package.json` 为准。

## 从改动定位代码

| 任务                               | 实现与回归入口                                                                                                                                                                                                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 节点、图层、坐标、帧和插件生命周期 | [engine](./packages/engine/AGENTS.md) 的 `core/`、`scene/`、`events/`、`transforms/` 和 `app.ts`                                                                                                                                                                         |
| 图形、几何与绘制                   | [core](./packages/core/AGENTS.md) 定义共享契约，[shape](./packages/shape/AGENTS.md) 生成路径，[path](./packages/path/AGENTS.md) 与 [bounding](./packages/bounding/AGENTS.md) 计算边界，[canvas](./packages/canvas/AGENTS.md) 与 [svg](./packages/svg/AGENTS.md) 执行绘制 |
| 图编辑器                           | [graph-plugin](./packages/graph-plugin/AGENTS.md) 管理元素与依赖，手势和历史由相应插件实现。集成示例在 [Playground](./docs/graph-editor.md)                                                                                                                              |
| 图表与 Agent 请求                  | [chart-plugin](./packages/chart-plugin/AGENTS.md) 的 `spec/`、`guide/`、`mark/`、`interaction/` 和 `static/`                                                                                                                                                             |
| 多图状态、回放、视图与计算         | [runtime](./packages/runtime/AGENTS.md) 在浏览器和 Node.js 中维护图号、焦点和版本。`createSeriesDataset()` 绑定宿主提供的版本化结果表，`calculateSeries()` 只处理宿主选定的数据。`playground/agent/src/replay.ts` 映射会话事件，`views.ts` 演示多视图联动和销毁。        |
| Agent 对话、流式演示与离线报告     | [Agent 维护指南](./playground/agent/AGENTS.md) 涵盖绘图、读表、会话与流式续传。`examples/capix/` 使用独立锁文件，按[离线报告](./maintenance/playground.md#用-capix-生成离线报告)安装依赖后运行 `node --test examples/capix/*.test.mjs`                                   |
| 表格小图与 Mermaid 配图            | [mini-chart](./packages/mini-chart/AGENTS.md) 直接使用 SVG 后端，[diagram](./packages/diagram/AGENTS.md) 从 Mermaid 构建场景                                                                                                                                             |
| 行为、像素和性能                   | `packages/*/tests/` 验证包契约，`pixel/` 在 Chromium、Firefox 和 WebKit 中验证绘制与交互，`bench/` 比较空后端和真实后端                                                                                                                                                  |
| 文档、示例与交付                   | `docs/`、`playground/`、`scripts/quality/` 和 `scripts/release/`。分支与 PR 见[贡献说明](./CONTRIBUTING.md)，正式发布见 [npm 发布](./maintenance/guide/publishing.md)                                                                                                    |

## 保持模块边界

- 跨包依赖使用 `@weiliang0121/rendx-<name>`，在消费方的 `package.json` 声明 `workspace:^`。按清单核对依赖方向，保持依赖无环。
- 包入口使用命名导出和 `import type`。公开选项优先用 `interface`。TypeScript 开启 strict，tsup 以 ES2020 为目标，仓内包外部化，产出 ESM、CJS 和对应声明。
- 类用 PascalCase，函数用 camelCase，工厂以 `create` 开头，常量用 UPPER_SNAKE_CASE。私有字段用 `#`。逐节点逐帧访问的热字段可用 TypeScript `private _x`，避免 ES2020 产物中的 WeakMap 查找。
- 矩阵和向量运算复用 gl-matrix。引入 DOM、`OffscreenCanvas`、`Path2D` 或 rAF 时检查运行环境。图表 SVG 字符串导出和 Mermaid 场景构建须保留 Node.js 路径。

## 改动时核对的行为

### 引擎与渲染器

- 几何变化通过 `shape.from()` 或 `shape.options()` 更新，样式走 `attrs`。核对 `dirty`、`needUpdate`、世界矩阵传播、路径缓存、包围盒和拾取范围。
- `Scene.add(child)` 追加到默认层。指定插入位置用 `Layer.add(child, index)` 或 `Group.add(child, index)`。`App.render()` 同步绘制脏层，`App.advance(time)` 推进帧。动画测试直接提供时间戳。
- `lazyLayers`、空间索引、Canvas 局部重绘和系列采样均按需启用。检查默认路径和优化路径。统计已创建的渲染器用 `layer.hasRenderer`，读取 `renderer` 会触发创建。

### 插件与交互

- 用 `InteractionManager` 协调 `pointer-exclusive`。优先级从高到低为 chart 刷选 25、connect 15、drag 10、selection 5、zoom 平移 0。用 `isSecondaryTouch()` 过滤次触点，`matchesPointer()` 匹配移动事件，`bindPointerEnd()` 监听松手、取消、失焦与抢占。结束或释放时清理预览、订阅和锁。
- 能力通过 `queryTraits()` 查询，保留选择插件对声明状态的兼容读取。可选插件通过 `app.getPlugin()` 探测。`Plugin.state` 声明状态键，读未声明键返回 `undefined`，写未声明键抛错。
- `app.use()` 获取插件声明层。`app.clear()` 后由插件管理自己的节点引用。恢复前用 `beforeRestore()` 结束旧手势，恢复后用 `afterRestore()` 按稳定 ID 重新绑定跨插件引用。
- 每张图表声明五个逻辑层，实际层级受已有索引影响。具名实例用 `chart.layerNames` 查找层。修改请求字段时同步核对 JSON Schema、解析、编译、交互预览和静态导出。

## 选择验证范围

| 修改范围                    | 验证入口                                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 源码与契约                  | `pnpm lint`、`pnpm typecheck`、`pnpm test`                                                                                       |
| 后端、包围盒、命中或可见性  | 再运行 `pnpm test:pixel`。跨浏览器用 `RENDX_BROWSER=all pnpm test:pixel`，安装命令见[合并前检查](./maintenance/guide/quality.md) |
| 文档、可运行示例或包 README | `pnpm build`、`pnpm docs:check`、`pnpm format:check`。只改站点时可用 `pnpm --filter rendx-docs build`                            |
| Playground 消费方           | 构建后运行 `pnpm --filter rendx-playground typecheck`                                                                            |
| 文档主题或 Playground 加载  | `pnpm site:check` 检查[首屏体积、示例编辑、配图和搜索](./maintenance/guide/quality.md#站点首屏体积)                              |
| 公开 API、包体积或性能      | `pnpm quality:check --ref origin/main`。修改检查脚本后运行 `pnpm quality:test`                                                   |
| 发布包与流程                | `pnpm release:check` 验证打包、隔离安装和两种模块入口。发布脚本用 `node --test scripts/release/*.test.mjs`                       |

单元测试、像素测试和根类型检查解析到源码。Playground 的独立类型检查与文档示例检查读取 `dist` 声明。开发命令见[本地开发](./maintenance/guide/development.md)。

### Agent 服务与评测

改动 `playground/agent/`、`bench/agent-visualization/`、Agent 的 Skill 或相关测试时，先读 [Agent 维护指南](./playground/agent/AGENTS.md)，按入口选择协议、回放与浏览器回归。

首次启动服务或单独运行评测前执行 `pnpm build:agent`。修改 Runtime、chart-plugin 或其依赖后重新构建，服务端工具改动后重启本地开发服务。`pnpm agent:check` 包含构建和离线评测，另用 `pnpm eval:browser` 在本地站复核交互。真实调用先用 `--live --plan` 预览上限。原始回放与读者记录只放在 `.local/`。

## 同步文档

- `docs/` 仅发布用户教程、参考和可操作示例。开发流程、阶段计划、技术调研、实验与评测写入 [maintenance/](./maintenance/README.md)。在 `docs/.vitepress/navigation.ts` 为每篇公开文档指定一个章节，在 `playground/entries.ts` 登记可发布的示例。仅供开发使用的 HTML 保持本地可访问，勿加入公开入口。用 `pnpm docs:check` 和 `pnpm site:check` 核对发布范围。
- 首页使用固定对话和真实的 Rendx 绘制，保持演示与复制给 Agent 的参数一致。站点从公开侧栏生成 `llms.txt` 和 `markdown/`，修改 `docs/.vitepress/agent.ts` 后运行 `pnpm quality:test` 与 `pnpm site:check`。
- 根 README 提供安装、最小示例与阅读入口。包 README 和 LICENSE 由 `scripts/package-readmes.mjs` 生成。编辑模板后运行 `pnpm build && pnpm readmes`，再用 `pnpm docs:check` 核对。
- `docs/guide/` 按学习顺序组织，`docs/chart/` 说明图表配置与宿主接入，`docs/api/` 和 `docs/packages/` 用于查阅。包级 `AGENTS.md` 记录实现入口、维护约束和验证点。公开示例使用完整包名。
- 更新行为时同时修正源码注释、对应指南和测试。公开接口、运行行为或发布产物变化写入 changeset，版本 PR 生成 CHANGELOG。待验证的问题放进路线图。

## 子 agent 的模型与推理强度

每次使用子 agent，按任务的复杂度、不确定性、影响范围和验证难度分别选择 6.2 或更高的模型与推理强度。根据环境实际提供的模型能力和可用参数配置，留出适度余量，并在任务超出预期或结果不可靠时重新评估。

通过工具支持的参数落实配置。若环境无法单独配置，按实际限制执行。主 agent 负责提供上下文、整合结果并完成必要验证。
